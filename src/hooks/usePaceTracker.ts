/**
 * React hook that manages GPS location tracking and pace calculation.
 *
 * Uses expo-location foreground watcher while the app is active, and
 * background location updates via TaskManager when backgrounded.
 * The background task feeds samples into a module-level buffer, drained by
 * `sync()` on every workout tick and on app resume.
 *
 * On Android builds with the workout session module, fixes come from the
 * session's foreground service instead, which needs no background permission.
 */

import { useRef, useState, useCallback, useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import {
  GpsSample,
  PaceState,
  PaceWindowSize,
  MAX_ACCURACY_METERS,
  createPaceState,
  type ShadowDiagnostics,
} from '../pace/paceTypes';
import type { DistanceAlgorithm } from '../workout/workoutTypes';
import type { GpsSampleCounts } from '../analytics/runContext';
import {
  addSample,
  expireStalePace,
  pausePaceState,
  resetPaceState,
  resumePaceState,
} from '../pace/paceTracker';
import {
  createDistanceEngine,
  advanceDistance,
  pauseDistanceEngine,
  restoreDistanceEngine,
  getShadowDiagnostics,
  type DistanceEngineState,
} from '../pace/distanceEngine';
import {
  addWorkoutSessionLocationListener,
  isWorkoutSessionSupported,
} from '../../modules/workout-session';
import {
  createGpsTrackingController,
  type GpsTrackingController,
} from '../pace/gpsTrackingController';

const BACKGROUND_LOCATION_TASK = 'pace-cue-background-location';

// ── Global sample buffer for background task ─────────────────────────
// The TaskManager task runs outside React, so it pushes samples into
// this buffer. The hook drains it on each workout tick and on app resume.
let backgroundSampleBuffer: GpsSample[] = [];

/** Define the background location task at module scope (required by TaskManager). */
TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('Background location error:', error.message);
    return;
  }
  if (data) {
    const { locations } = data as { locations: Location.LocationObject[] };
    for (const loc of locations) {
      backgroundSampleBuffer.push({
        latitude: loc.coords.latitude,
        longitude: loc.coords.longitude,
        timestamp: loc.timestamp,
        accuracy: loc.coords.accuracy ?? 999,
        speed: loc.coords.speed,
        altitude: loc.coords.altitude ?? null,
        altitudeAccuracy: loc.coords.altitudeAccuracy ?? null,
      });
    }
  }
});

export interface PaceTrackerResult {
  paceState: PaceState;
  isTracking: boolean;
  permissionStatus: 'undetermined' | 'granted' | 'denied';
  /** Latest pace state, current even between renders. */
  getPaceState: () => PaceState;
  /**
   * Ingest samples buffered by the background task and clear a pace whose
   * newest sample has aged out of the window. Call on every workout tick,
   * since the background buffer is otherwise only drained on app resume.
   */
  sync: () => PaceState;
  /** Whether a pace has been computed at any point since the last reset. */
  hasHadPace: () => boolean;
  /** Full unpruned GPS track accumulated during the workout. */
  getFullTrack: () => GpsSample[];
  /** The full track split at each resume; no distance is counted between segments. */
  getTrackSegments: () => GpsSample[][];
  /** Foreground vs background sample counts for analytics. */
  getSampleCounts: () => GpsSampleCounts;
  /** Number of GPS gaps (>30 s with no sample while running) detected this session. */
  getGapCount: () => number;
  /** Ignore fixes and clear the current pace until `resume`. GPS stays on for a quick fix on resume. */
  pause: () => void;
  resume: () => void;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  reset: () => void;
  /**
   * Start a new GPS leg without clearing cumulative eligible distance.
   * The next fix must not add distance from the previous leg.
   */
  beginNewLeg: () => void;
  /** Tag subsequent GPS samples with the active activity. */
  setSampleActivity: (activity: import('../workout/activityType').ActivityType | null) => void;
  /** Pick up a workout restored after the app was closed. Starts paused; call `resume` to take fixes again. */
  restore: (totalDistanceMeters: number, segments: GpsSample[][]) => void;
  /** Shadow diagnostics from the distance engine (available when algorithm is 'shadow'). */
  getShadowDiagnostics: () => ShadowDiagnostics | undefined;
}

export function usePaceTracker(
  enabled: boolean,
  windowSeconds: PaceWindowSize,
  distanceAlgorithm: DistanceAlgorithm = 'speed',
): PaceTrackerResult {
  const [paceState, setPaceState] = useState<PaceState>(createPaceState);
  const [isTracking, setIsTracking] = useState(false);
  const [permissionStatus, setPermissionStatus] = useState<
    'undetermined' | 'granted' | 'denied'
  >('undetermined');

  const paceStateRef = useRef(paceState);
  paceStateRef.current = paceState;
  const windowRef = useRef(windowSeconds);
  windowRef.current = windowSeconds;
  const algorithmRef = useRef(distanceAlgorithm);
  algorithmRef.current = distanceAlgorithm;
  const foregroundSubRef = useRef<Location.LocationSubscription | null>(null);
  const sessionLocationSubRef = useRef<{ remove(): void } | null>(null);
  const trackingRef = useRef(false);
  const gpsControllerRef = useRef<GpsTrackingController | null>(null);
  const trackSegmentsRef = useRef<GpsSample[][]>([[]]);
  /**
   * Newest sample timestamp ingested. The foreground watcher and background task can both deliver the same fixes.
   * Raised to the resume time on resume, so fixes taken during a pause are never ingested.
   */
  const lastSampleAtRef = useRef(0);
  const sampleActivityRef = useRef<import('../workout/activityType').ActivityType | null>(null);
  const hadPaceRef = useRef(false);
  const pausedRef = useRef(false);
  const foregroundSampleCountRef = useRef(0);
  const backgroundSampleCountRef = useRef(0);
  const gpsGapCountRef = useRef(0);

  /**
   * Distance engine: runs alongside (or in place of) the production odometer
   * depending on the algorithm setting. In 'speed' mode it still runs the
   * production odometer so the value is identical. In 'positional' mode
   * it replaces production distance. In 'shadow' mode it runs both.
   */
  const distanceEngineRef = useRef<DistanceEngineState>(
    createDistanceEngine(distanceAlgorithm),
  );
  /** Cumulative distance from the distance engine — the authoritative value. */
  const engineDistanceRef = useRef(0);

  const commit = useCallback((next: PaceState) => {
    // When the algorithm isn't 'speed', the distance engine is authoritative.
    // Replace the pace tracker's internal distance with the engine's value.
    const algorithm = algorithmRef.current;
    let adjusted = next;
    if (algorithm !== 'speed') {
      adjusted = { ...next, totalDistanceMeters: engineDistanceRef.current };
    }
    if (adjusted === paceStateRef.current) return;
    if (adjusted.currentPaceMps != null) hadPaceRef.current = true;
    paceStateRef.current = adjusted;
    setPaceState(adjusted);
  }, []);

  /** Threshold in ms: a gap longer than this between accepted samples is flagged. */
  const GPS_GAP_THRESHOLD_MS = 30_000;

  /** Fold samples into the pace state, skipping any not newer than the last one ingested. */
  const ingest = useCallback(
    (samples: GpsSample[], source: 'foreground' | 'background' | 'session') => {
      if (pausedRef.current) return;
      let state = paceStateRef.current;
      for (const sample of samples) {
        if (sample.timestamp <= lastSampleAtRef.current) continue;
        const prevTs = lastSampleAtRef.current;
        lastSampleAtRef.current = sample.timestamp;
        if (sample.accuracy <= MAX_ACCURACY_METERS) {
          if (prevTs > 0 && sample.timestamp - prevTs > GPS_GAP_THRESHOLD_MS) {
            gpsGapCountRef.current += 1;
          }
          const tagged = sampleActivityRef.current
            ? { ...sample, activityType: sampleActivityRef.current }
            : sample;
          trackSegmentsRef.current[trackSegmentsRef.current.length - 1].push(tagged);
        }
        if (source === 'background') {
          backgroundSampleCountRef.current += 1;
        } else {
          foregroundSampleCountRef.current += 1;
        }
        // Advance the production pace state (always runs — provides rolling pace
        // and, in speed mode, the authoritative distance).
        state = addSample(state, sample, windowRef.current);
        // In speed mode addSample already drives the production odometer and
        // its totalDistanceMeters is authoritative, so the engine is a no-op.
        // For positional/shadow the engine is the authoritative distance source.
        if (algorithmRef.current !== 'speed') {
          const result = advanceDistance(distanceEngineRef.current, sample);
          distanceEngineRef.current = result.engine;
          engineDistanceRef.current += result.meters;
        }
      }
      commit(state);
    },
    [commit],
  );

  const processSample = useCallback(
    (sample: GpsSample) => ingest([sample], 'foreground'),
    [ingest],
  );

  const processSessionSample = useCallback(
    (sample: GpsSample) => ingest([sample], 'session'),
    [ingest],
  );

  /** Drain any samples the background task buffered. */
  const drainBackgroundBuffer = useCallback(() => {
    if (backgroundSampleBuffer.length === 0) return;
    const buffered = backgroundSampleBuffer.sort((a, b) => a.timestamp - b.timestamp);
    backgroundSampleBuffer = [];
    ingest(buffered, 'background');
  }, [ingest]);

  const sync = useCallback(() => {
    drainBackgroundBuffer();
    commit(expireStalePace(paceStateRef.current, Date.now(), windowRef.current));
    return paceStateRef.current;
  }, [drainBackgroundBuffer, commit]);

  const getPaceState = useCallback(() => paceStateRef.current, []);
  const hasHadPace = useCallback(() => hadPaceRef.current, []);
  const getSampleCounts = useCallback((): GpsSampleCounts => ({
    foreground: foregroundSampleCountRef.current,
    background: backgroundSampleCountRef.current,
  }), []);
  const getGapCount = useCallback(() => gpsGapCountRef.current, []);

  const pause = useCallback(() => {
    if (pausedRef.current) return;
    drainBackgroundBuffer();
    pausedRef.current = true;
    if (algorithmRef.current !== 'speed') {
      distanceEngineRef.current = pauseDistanceEngine(distanceEngineRef.current);
    }
    commit(pausePaceState(paceStateRef.current));
  }, [drainBackgroundBuffer, commit]);

  const resume = useCallback(() => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    backgroundSampleBuffer = [];
    lastSampleAtRef.current = Math.max(lastSampleAtRef.current, Date.now());
    const segments = trackSegmentsRef.current;
    if (segments[segments.length - 1].length > 0) segments.push([]);
    commit(resumePaceState(paceStateRef.current));
  }, [commit]);

  const releaseNativeSubscriptions = useCallback(async () => {
    if (foregroundSubRef.current) {
      foregroundSubRef.current.remove();
      foregroundSubRef.current = null;
    }
    sessionLocationSubRef.current?.remove();
    sessionLocationSubRef.current = null;

    try {
      const isRegistered = await TaskManager.isTaskRegisteredAsync(
        BACKGROUND_LOCATION_TASK,
      );
      if (isRegistered) {
        await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
      }
    } catch (e) {
      console.warn('Failed to stop background location:', e);
    }
  }, []);

  const startNativeSubscriptions = useCallback(async (generation: number) => {
    backgroundSampleBuffer = [];

    // On Android the workout session (started by useWorkoutRunner for GPS
    // workouts) delivers fixes, including with the screen locked.
    if (isWorkoutSessionSupported) {
      sessionLocationSubRef.current = addWorkoutSessionLocationListener(processSessionSample);
      return;
    }

    const { status: bgStatus } =
      await Location.getBackgroundPermissionsAsync();
    if (gpsControllerRef.current && !gpsControllerRef.current.isDesired()) return;
    // Background permission is optional — foreground still works
    if (bgStatus !== 'granted') {
      console.warn('Background location not granted — pace tracking will pause when backgrounded');
    }

    // Start foreground watcher for real-time updates
    foregroundSubRef.current = await Location.watchPositionAsync(
      {
        accuracy: Location.Accuracy.BestForNavigation,
        distanceInterval: 3,
        timeInterval: 1000,
      },
      (loc) => {
        processSample({
          latitude: loc.coords.latitude,
          longitude: loc.coords.longitude,
          timestamp: loc.timestamp,
          accuracy: loc.coords.accuracy ?? 999,
          speed: loc.coords.speed,
          altitude: loc.coords.altitude ?? null,
          altitudeAccuracy: loc.coords.altitudeAccuracy ?? null,
        });
      },
    );

    if (gpsControllerRef.current && !gpsControllerRef.current.isDesired()) {
      await releaseNativeSubscriptions();
      return;
    }

    // Start background location updates (survives backgrounding)
    if (bgStatus === 'granted') {
      try {
        await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
          accuracy: Location.Accuracy.BestForNavigation,
          distanceInterval: 5,
          timeInterval: 2000,
          activityType: Location.ActivityType.Fitness,
          showsBackgroundLocationIndicator: true,
          foregroundService: {
            notificationTitle: 'SplitCue',
            notificationBody: 'Tracking your running pace',
            notificationColor: '#4ADE80',
          },
        });
      } catch (e) {
        console.warn('Failed to start background location:', e);
      }
    }
    void generation;
  }, [processSample, processSessionSample, releaseNativeSubscriptions]);

  if (!gpsControllerRef.current) {
    gpsControllerRef.current = createGpsTrackingController({
      getForegroundPermission: async () => {
        // Never prompt here: the workout timer is already running. Permission is
        // requested from the pre-run screen and the post-run background offer.
        const { status } = await Location.getForegroundPermissionsAsync();
        return status === 'granted' ? 'granted' : status === 'denied' ? 'denied' : 'undetermined';
      },
      startSubscriptions: startNativeSubscriptions,
      stopSubscriptions: releaseNativeSubscriptions,
    });
  }

  /** Start GPS tracking. Concurrent calls share one in-flight start. */
  const start = useCallback(async () => {
    const controller = gpsControllerRef.current;
    if (!controller) return;
    await controller.start();
    const granted = controller.permissionStatus() === 'granted';
    setPermissionStatus(granted ? 'granted' : controller.permissionStatus() === 'denied' ? 'denied' : 'undetermined');
    const active = controller.isActive();
    trackingRef.current = active;
    setIsTracking(active);
  }, []);

  /** Stop GPS tracking. Safe while a start is still waiting on permission. */
  const stop = useCallback(async () => {
    const controller = gpsControllerRef.current;
    trackingRef.current = false;
    setIsTracking(false);
    if (!controller) {
      await releaseNativeSubscriptions();
      return;
    }
    await controller.stop();
    trackingRef.current = controller.isActive();
    setIsTracking(controller.isActive());
  }, [releaseNativeSubscriptions]);

  /** Reset pace state (e.g. new workout). */
  const reset = useCallback(() => {
    const fresh = resetPaceState();
    paceStateRef.current = fresh;
    setPaceState(fresh);
    backgroundSampleBuffer = [];
    trackSegmentsRef.current = [[]];
    lastSampleAtRef.current = 0;
    hadPaceRef.current = false;
    pausedRef.current = false;
    foregroundSampleCountRef.current = 0;
    backgroundSampleCountRef.current = 0;
    gpsGapCountRef.current = 0;
    distanceEngineRef.current = createDistanceEngine(algorithmRef.current);
    engineDistanceRef.current = 0;
  }, []);

  const beginNewLeg = useCallback(() => {
    backgroundSampleBuffer = [];
    lastSampleAtRef.current = 0;
    hadPaceRef.current = false;
    const segments = trackSegmentsRef.current;
    if (segments[segments.length - 1].length > 0) segments.push([]);
    const next = resumePaceState(paceStateRef.current);
    paceStateRef.current = next;
    setPaceState(next);
    distanceEngineRef.current = pauseDistanceEngine(distanceEngineRef.current);
  }, []);

  const setSampleActivity = useCallback((activity: import('../workout/activityType').ActivityType | null) => {
    sampleActivityRef.current = activity;
  }, []);

  const restore = useCallback((totalDistanceMeters: number, segments: GpsSample[][]) => {
    const restored = pausePaceState({ ...createPaceState(), totalDistanceMeters });
    paceStateRef.current = restored;
    setPaceState(restored);
    backgroundSampleBuffer = [];
    distanceEngineRef.current = restoreDistanceEngine(algorithmRef.current, totalDistanceMeters);
    engineDistanceRef.current = totalDistanceMeters;
    trackSegmentsRef.current = segments.length > 0 ? segments.map((s) => [...s]) : [[]];
    lastSampleAtRef.current = 0;
    hadPaceRef.current = false;
    pausedRef.current = true;
  }, []);

  /** Return a snapshot of the full GPS track accumulated during this workout. */
  const getFullTrack = useCallback(() => trackSegmentsRef.current.flat(), []);
  const getTrackSegments = useCallback(
    () => trackSegmentsRef.current.filter((s) => s.length > 0).map((s) => [...s]),
    [],
  );

  // Drain background buffer when app comes to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && trackingRef.current) {
        drainBackgroundBuffer();
      }
    });
    return () => sub.remove();
  }, [drainBackgroundBuffer]);

  // Clean up on unmount: cancel a pending start and release subscriptions.
  useEffect(() => {
    return () => {
      trackingRef.current = false;
      void gpsControllerRef.current?.dispose();
      if (foregroundSubRef.current) {
        foregroundSubRef.current.remove();
        foregroundSubRef.current = null;
      }
      sessionLocationSubRef.current?.remove();
      sessionLocationSubRef.current = null;
    };
  }, []);

  const getShadowDiagnosticsCallback = useCallback(
    () => getShadowDiagnostics(distanceEngineRef.current),
    [],
  );

  return {
    paceState,
    isTracking,
    permissionStatus,
    getPaceState,
    sync,
    hasHadPace,
    getFullTrack,
    getTrackSegments,
    getSampleCounts,
    getGapCount,
    pause,
    resume,
    start,
    stop,
    reset,
    beginNewLeg,
    setSampleActivity,
    restore,
    getShadowDiagnostics: getShadowDiagnosticsCallback,
  };
}
