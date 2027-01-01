/**
 * React hook that drives the workout engine and triggers audio/haptic cues.
 *
 * This is the bridge between the pure functional engine and the React UI.
 * It runs a high-frequency requestAnimationFrame loop while the workout is
 * active and fires cues at the right moments.
 *
 * On iOS, it also manages a Live Activity on the Lock Screen / Dynamic Island.
 */

import { useRef, useState, useCallback, useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import * as Location from 'expo-location';
import {
  EngineState,
  FlatInterval,
  WorkoutDefinition,
  AppSettings,
  CompletedWorkout,
  IntervalSplit,
  RoutePoint,
  generateId,
  IntervalType,
  flattenWorkout,
  isDistanceInterval,
  isUntimedInterval,
  hasDistanceFeature,
  QuickStartType,
  DISTANCE_INTERVAL_MAX_MS,
  estimatedPlannedSeconds,
  totalWorkoutDistanceMeters,
  formatTime,
} from '../workout/workoutTypes';
import {
  createEngineState,
  startWorkout,
  pauseWorkout,
  resumeWorkout,
  skipInterval,
  advanceInterval,
  stopWorkout,
  finishWorkout,
  currentInterval,
  remainingSeconds,
  remainingMs,
  intervalProgress,
  isIntervalExpired,
  totalRemainingSeconds,
  nextInterval,
  continueAsFreeRun,
  isInFreeRunContinuation,
  plannedIntervalCount,
} from '../workout/workoutEngine';
import {
  playCue,
  playHrAlertCue,
  configureAudio,
  speak,
  speakCuePhrases,
  startBackgroundLoop,
  stopBackgroundLoop,
  setVoiceIdentifier,
  setPremiumVoice,
  setAudioInterruptionMode,
} from '../audio/audioManager';
import {
  buildCueContext,
  intervalProgressCue,
  distanceProgressPhrase,
  distanceSplitCue,
  timeSplitCue,
  paceCue,
  missingPaceAnnouncement,
  heartRateCue,
  hrAboveTargetCue,
  hrStillAboveTargetCue,
  hrBackInTargetCue,
  GPS_OFF_CUE_TEXT,
  WORKOUT_COMPLETE_CONTINUE_TEXT,
  RIDE_COMPLETE_CONTINUE_TEXT,
  type CueContext,
  type CuePhrase,
} from '../audio/cuePhrases';
import { cueDistanceMeters, nextCueMark, distanceProgressCuesNeedGps } from '../audio/cueSchedule';
import { usePaceTracker, type PaceTrackerResult } from './usePaceTracker';
import {
  createHrAlertState,
  evaluateHrAlert,
  resolveHrCeiling,
  suspendHrAlertState,
  resumeHrAlertState,
  type HrAlertState,
} from '../heartRate/heartRateAlertEngine';
import { resolveSegmentAudio } from '../audio/segmentAudioResolver';
import {
  AudioMuteOverride,
  DEFAULT_AUDIO_MUTE,
  type MuteDuration,
} from '../workout/workoutTypes';
import {
  extendCurrentSegment as engineExtendSegment,
  updateSegmentTargets as engineUpdateTargets,
  updateMatchingUpcomingTargets,
  deleteUpcomingSegment,
  reorderUpcomingSegment,
  duplicateSegment as engineDuplicateSegment,
  appendSegment as engineAppendSegment,
  replaceUpcomingSegments,
  createMuteOverride,
  clearMuteOverride,
  toggleCategoryMute as engineToggleCategoryMute,
  checkMuteExpiry,
  clearSegmentMute,
  isAudioSuppressed,
  type SegmentTargetUpdate,
} from '../workout/midWorkoutEdits';
import { useHeartRate } from './useHeartRate';
import {
  downsampleHeartRate,
  heartRateCoverage,
  recoveryDrop,
  sliceHeartRate,
  summarizeHeartRate,
} from '../heartRate/hrStats';
import type { HrConnection, WorkoutHeartRate } from '../heartRate/hrTypes';
import { createOdometer, type GpsSample, type PaceState } from '../pace/paceTypes';
import type { DistanceAlgorithm } from '../workout/workoutTypes';
import { advanceOdometer } from '../pace/paceTracker';
import {
  createDistanceEngine,
  advanceDistance,
} from '../pace/distanceEngine';
import {
  hapticIntervalChange,
  hapticWarning,
  hapticCountdown,
  hapticWorkoutComplete,
} from '../audio/haptics';
import { saveCompletedWorkout } from '../workout/workoutStorage';
import { saveHeartRateSamples } from '../heartRate/hrSampleStore';
import { getHrCloudConsent } from '../heartRate/hrConsent';
import { getHrConnection } from '../heartRate/hrMonitor';
import { trackHr } from '../analytics/hrEvents';
import { attachRunWeather } from '../weather/weatherService';
import { notifyWorkoutComplete } from '../notifications/workoutComplete';
import {
  saveActiveSession,
  clearActiveSession,
  restoreSession,
  type ActiveSessionSnapshot,
} from '../workout/activeSession';
import { onlyCooldownRemains } from '../review/reviewSchedule';
import { track } from '../analytics/track';
import { getPowerSnapshot } from '../analytics/deviceInfo';
import { journeyProps } from '../analytics/sessionJourney';
import { gpsQuality, gpsInitialQuality, gpsGapCount5s } from '../analytics/runContext';
import {
  buildWorkoutContext,
  buildWorkoutStartedProps,
  createWorkoutSessionId,
  getRunHistoryContext,
  markFirstRunTracked,
  classifySessionEnd,
  resolveExecutionSessionId,
  type RunHistoryContext,
  type EndMethod,
} from '../analytics/workoutContext';
import { rememberFalseStart, takeRestartContext } from '../analytics/falseStarts';
import { buildEngagementProps } from '../analytics/engagementTracking';
import { myWorkoutsStartProps } from '../analytics/myWorkoutsTracking';
import type { WorkoutSource, TempWorkoutMeta } from '../workout/tempWorkoutCache';
import {
  getActivityCapabilities,
  type ActivityType,
  type WorkoutClassification,
} from '../workout/activityType';
import {
  activityForInterval,
  capabilitiesForInterval,
  allowsActivityContinuation,
  classifyExecutedActivities,
  classifyWorkout,
} from '../workout/segmentActivity';
import {
  activityDurationsFromSplits,
  distanceForActivity,
} from '../workout/activityAccounting';
import {
  distanceInEpochWindow,
  fallbackIntervalDistance,
} from '../workout/intervalDistanceAccounting';
import {
  startLiveActivity,
  updateLiveActivity,
  endLiveActivity,
} from './useLiveActivity';
import { startWorkoutSession, stopWorkoutSession } from '../../modules/workout-session';

/** How long the Android workout session outlives the workout, so the completion cue can play. */
const SESSION_END_GRACE_MS = 10_000;

/** How often the in-progress workout is saved while running, for resume after the app is closed. */
const SESSION_SAVE_INTERVAL_MS = 15_000;
/** Saved 1 Hz samples needed before a recording counts toward the website's "Confirmed working" list. */
const MIN_CONFIRMED_HR_SAMPLES = 60;

/** Build a verbose CueContext from the engine state for rich voice announcements. */
function buildVerboseCueContext(
  state: EngineState,
  cueType: 'intervalStart' | 'warning',
  settings?: AppSettings,
): CueContext {
  const ci = currentInterval(state);
  if (!ci) return {};
  return {
    ...buildCueContext(ci, nextInterval(state), settings?.paceUnit),
    warningSeconds:
      cueType === 'warning' ? remainingSeconds(state) : undefined,
  };
}

/**
 * Convert raw GPS track segments into compact RoutePoints with cumulative distance.
 * Distance is not counted across segment boundaries (pauses).
 */
function samplesToRoute(
  segments: GpsSample[][],
  algorithm: DistanceAlgorithm = 'speed',
): RoutePoint[] {
  let cumDist = 0;
  const route: RoutePoint[] = [];
  // Use 'speed' or 'positional' for the route — in shadow mode the route
  // records the authoritative (speed) distances so it matches totalDistanceMeters.
  const routeAlgorithm: DistanceAlgorithm =
    algorithm === 'shadow' ? 'speed' : algorithm;
  let engine = createDistanceEngine(routeAlgorithm);
  let leg = 0;
  for (const samples of segments) {
    // Reset odometer state between segments (pause/resume and activity gaps).
    engine = {
      ...createDistanceEngine(routeAlgorithm),
      totalMeters: engine.totalMeters,
    };
    for (const sample of samples) {
      const step = advanceDistance(engine, sample);
      engine = step.engine;
      cumDist += step.meters;
      route.push({
        lat: sample.latitude,
        lng: sample.longitude,
        alt: sample.altitude,
        ts: sample.timestamp,
        dist: cumDist,
        spd: sample.speed,
        acc: sample.accuracy,
        leg,
        ...(sample.activityType ? { activityType: sample.activityType } : {}),
      });
    }
    if (samples.length > 0) leg += 1;
  }
  return route;
}

/**
 * Wrap the engine's continueAsFreeRun to relabel the continuation interval
 * for the current activity type. Running uses "Free Run"; cycling uses "Open ride".
 */
/** Activity-appropriate completion-continue cue text. */
function completionContinueText(activity: ActivityType | WorkoutClassification): string {
  return activity === 'indoor_cycling' ? RIDE_COMPLETE_CONTINUE_TEXT : WORKOUT_COMPLETE_CONTINUE_TEXT;
}

function continueActivity(state: EngineState, activity: ActivityType | WorkoutClassification): EngineState {
  const continued = continueAsFreeRun(state);
  const continuedActivity: ActivityType =
    activity === 'indoor_cycling' ? 'indoor_cycling' : 'running';
  const idx = continued.currentIndex;
  const intervals = [...continued.intervals];
  const preceding = state.intervals[state.intervals.length - 1];
  intervals[idx] = {
    ...intervals[idx],
    activityType: continuedActivity,
    purpose: 'work',
    capabilities: getActivityCapabilities(continuedActivity),
    ...(activity === 'indoor_cycling'
      ? {
          label: 'Open ride',
          blockSegments: [{ label: 'Open ride', durationSeconds: 0 }],
          ...(preceding?.targetHeartRate != null ? { targetHeartRate: preceding.targetHeartRate } : {}),
          ...(preceding?.hrTargetMode != null ? { hrTargetMode: preceding.hrTargetMode } : {}),
          ...(preceding?.hrTargetMax != null ? { hrTargetMax: preceding.hrTargetMax } : {}),
          ...(preceding?.audioOverrides != null ? { audioOverrides: preceding.audioOverrides } : {}),
        }
      : {}),
  };
  return { ...continued, intervals };
}

export interface WorkoutRunnerControls {
  state: EngineState;
  remaining: number; // seconds
  remainingMillis: number;
  progress: number; // 0..1
  totalRemaining: number; // seconds
  /** Time since Start, excluding pauses (seconds). */
  elapsedSeconds: number;
  currentLabel: string;
  currentType: string;
  nextLabel: string | null;
  intervalNumber: string; // e.g. "3 / 12"
  /** ID of the saved CompletedWorkout (available after finish). */
  completedEntryId: string | null;
  /** Execution-session ID for this attempt, used to group analytics events. */
  workoutSessionId: string;
  /** Wait for the post-finish history write, including a still-pending save. */
  waitForHistorySave: () => Promise<boolean>;
  /** GPS route saved with the completed workout (available after finish). */
  completedRoute: RoutePoint[] | null;
  /** Interval splits captured during the workout (available after finish). */
  completedSplits: IntervalSplit[] | null;
  /** Heart rate saved with the completed workout (available after finish, when recorded). */
  completedHeartRate: WorkoutHeartRate | null;
  /** Whether the run reached the end, or was stopped with only the cooldown left. */
  runCompleted: boolean;
  /** Whether the runner is in the post-workout free-run continuation. */
  isInFreeRun: boolean;
  /** Number of planned (non-continuation) intervals. */
  plannedCount: number;

  // Pace tracking
  paceState: PaceState;
  isPaceTracking: boolean;

  /** Heart rate from the paired monitor; null when no monitor is paired. */
  heartRate: { bpm: number | null; connection: HrConnection } | null;

  // Distance tracking
  isDistanceInterval: boolean; // whether the current interval is distance-based
  intervalDistanceRemaining: number | null; // meters remaining for current distance interval
  intervalDistanceProgress: number; // 0..1 for distance intervals
  workoutDistanceTarget: number | null; // workout-level target distance (meters)
  workoutDistanceRemaining: number | null; // meters remaining for workout target

  /** Whether the current interval has no time or distance limit. */
  isOpenEnded: boolean;
  /** Time in the current interval, excluding pauses (seconds). */
  intervalElapsedSeconds: number;

  /** Current segment activity, or the workout classification when the segment is neutral. */
  activityType: import('../workout/activityType').ActivityType;
  /** Overall planned workout classification. */
  workoutClassification: import('../workout/activityType').WorkoutClassification;
  /** Capabilities for the current segment. */
  capabilities: import('../workout/activityType').ActivityCapabilities;
  /** Upcoming segment activity, when known. */
  nextActivityType: import('../workout/activityType').ActivityType | null;
  /** Round label for repeated circuits, e.g. "Round 2 of 3". */
  roundLabel: string | null;
  /** Upcoming segment display name and length, when known. */
  upNextLabel: string | null;

  start: () => void;
  pause: () => void;
  resume: () => void;
  skip: () => void;
  stop: () => void;
  /** End the run without saving it and return to the pre-run screen. */
  discard: () => void;
  /** Record that the run settings sheet was opened mid-run. */
  noteSettingsOpened: () => void;

  // ── Mid-workout editing controls ──

  /** Audio mute state for suppressing alerts/announcements during the run. */
  audioMute: import('../workout/workoutTypes').AudioMuteOverride;
  /** Set a timed or segment/remainder mute. */
  setAudioMute: (duration: import('../workout/workoutTypes').MuteDuration) => void;
  /** Clear any active audio mute. */
  clearAudioMute: () => void;
  /** Toggle a single audio category mute independently. */
  toggleCategoryMute: (category: keyof import('../workout/workoutTypes').AudioMuteOverride['categoryMutes'], muted: boolean) => void;

  /** Add or subtract seconds from the current segment. */
  extendCurrentSegment: (deltaSeconds: number) => boolean;
  /** Update targets on a specific interval. */
  updateSegmentTargets: (intervalIndex: number, update: import('../workout/midWorkoutEdits').SegmentTargetUpdate) => boolean;
  /** Update all remaining intervals of a given segment type. */
  updateMatchingUpcoming: (segmentType: string, update: import('../workout/midWorkoutEdits').SegmentTargetUpdate) => void;
  /** Delete an upcoming segment. */
  deleteUpcoming: (intervalIndex: number) => boolean;
  /** Reorder an upcoming segment. */
  reorderUpcoming: (fromIndex: number, toIndex: number) => boolean;
  /** Duplicate a segment (current or upcoming). */
  duplicateSegment: (intervalIndex: number) => boolean;
  /** Append a new segment at the end. */
  appendSegment: (interval: Omit<import('../workout/workoutTypes').FlatInterval, 'index'>) => void;
  /** Replace all upcoming segments at once (requires paused state). */
  replaceUpcoming: (intervals: import('../workout/workoutTypes').FlatInterval[]) => boolean;
  /** Whether the workout structure has been modified mid-run. */
  hasBeenEdited: boolean;
}

/** Session metadata passed through from the temp cache to the history entry. */
export interface SessionMeta {
  source?: WorkoutSource;
  templateId?: string;
  planWorkoutId?: string;
  quickStartType?: QuickStartType;
  activityType?: import('../workout/activityType').ActivityType;

  // ── Engagement tracking (carried from TempWorkoutMeta) ──
  templateCreatedAt?: number;
  originalRunCompletedAt?: number;
  plannedDate?: string;
  /**
   * Pre-workout exploration ID. Created before execution starts and
   * carried onto the eventual `workout_started` event.
   */
  preparationId?: string;
}

export function useWorkoutRunner(
  workout: WorkoutDefinition,
  settings: AppSettings,
  sessionMeta?: SessionMeta,
  /** A workout left unfinished when the app was closed; the runner starts paused where it left off. */
  resumeFrom?: ActiveSessionSnapshot,
): WorkoutRunnerControls {
  const [restored] = useState(() => (resumeFrom ? restoreSession(resumeFrom) : null));
  const [engine, setEngine] = useState<EngineState>(() =>
    restored ? restored.engine : createEngineState(workout)
  );

  // Pace tracking
  const paceTracker = usePaceTracker(
    settings.paceMode !== 'off',
    settings.paceWindow,
    settings.distanceAlgorithm,
  );
  const paceTrackerRef = useRef(paceTracker);
  paceTrackerRef.current = paceTracker;

  // Refs for the animation loop so we have access to latest state
  const engineRef = useRef(engine);
  engineRef.current = engine;
  const settingsRef = useRef(settings);
  /** Settings changed while the run was in progress, for analytics. */
  const midRunSettingsChangedRef = useRef(new Set<string>());
  if (settingsRef.current !== settings) {
    const phase = engineRef.current.phase;
    if (phase === 'running' || phase === 'paused') {
      for (const key of Object.keys(settings) as (keyof AppSettings)[]) {
        if (JSON.stringify(settingsRef.current[key]) !== JSON.stringify(settings[key])) {
          midRunSettingsChangedRef.current.add(key);
        }
      }
    }
  }
  settingsRef.current = settings;
  /** Whether GPS tracking was started for this workout. */
  const plannedClassification = classifyWorkout(workout);
  const usesGpsRef = useRef(
    (resumeFrom?.usesGps ?? false) &&
    capabilitiesForInterval(
      (resumeFrom?.engine.intervals[resumeFrom.engine.currentIndex] ?? flattenWorkout(workout)[0]) as FlatInterval,
      workout,
    ).supportsGps,
  );
  /** Time spent paused, for the workout clock. */
  const pausedMsRef = useRef(restored?.pausedMs ?? 0);
  const pausedAtRef = useRef<number | null>(restored?.pausedAt ?? null);

  /** Workout time at `epoch`, excluding pauses (ms). */
  const workoutElapsedAt = useCallback((epoch: number) => {
    const startedAt = engineRef.current.startedAt;
    if (startedAt <= 0) return 0;
    const capped = pausedAtRef.current != null ? Math.min(epoch, pausedAtRef.current) : epoch;
    return Math.max(0, capped - startedAt - pausedMsRef.current);
  }, []);

  const heartRate = useHeartRate(() => workoutElapsedAt(Date.now()));
  const heartRateRef = useRef(heartRate);
  heartRateRef.current = heartRate;

  /** Stop GPS and heart rate recording; what was recorded stays available for the history entry. */
  const stopSensors = useCallback(() => {
    paceTrackerRef.current.stop();
    heartRateRef.current.stop();
  }, []);

  // Track which warnings we've already fired to avoid duplicates
  const firedWarnings = useRef(new Set<number>());
  const firedCountdowns = useRef(new Set<number>());
  /** Whether the one-time GPS-off voice cue has been spoken this run. */
  const gpsOffCueFired = useRef(false);
  /** Whether the one-time "Acquiring GPS" pace cue has been spoken this run. */
  const acquiringGpsCueFired = useRef(false);
  /** Whether "Pace unavailable" has been spoken since pace was last available. */
  const paceUnavailableCueFired = useRef(false);
  /** Last announced step for interval progress (time or distance). */
  const lastProgressMark = useRef(0);
  /** Last announced step for pace cues (time or distance). */
  const lastPaceMark = useRef(0);
  /** Last announced step for heart-rate cues (workout-level elapsed seconds). */
  const lastHrAnnounceMark = useRef(0);
  /** Last announced step for total-distance callouts (meters). */
  const lastDistanceCalloutMark = useRef(0);
  /** Last announced step for total-time callouts (seconds). */
  const lastTimeCalloutMark = useRef(0);
  /** Heart rate alert engine state. */
  const hrAlertStateRef = useRef<HrAlertState>(createHrAlertState());
  /** Running time in the current interval, excluding pauses. Used when the interval has no duration. */
  const intervalElapsedMsRef = useRef(resumeFrom?.intervalElapsedMs ?? 0);
  const lastRunningTickAtRef = useRef(0);
  const lastIndex = useRef(restored ? restored.engine.currentIndex : -1);

  const cueScheduleKey = [
    settings.progressCueBasis,
    settings.progressCueDistance,
    settings.timeRemainingInterval,
    settings.paceCueBasis,
    settings.paceCueDistance,
    settings.paceCueFrequency,
    settings.paceUnit,
    settings.hrRecordEnabled,
    settings.hrAnnounceEnabled,
    settings.hrAnnouncementFrequency,
    settings.distanceCalloutEnabled,
    settings.distanceCalloutStep,
    settings.timeCalloutEnabled,
    settings.timeCalloutStep,
  ].join(':');
  const cueScheduleKeyRef = useRef(cueScheduleKey);
  if (cueScheduleKeyRef.current !== cueScheduleKey) {
    cueScheduleKeyRef.current = cueScheduleKey;
    lastProgressMark.current = 0;
    lastPaceMark.current = 0;
    lastHrAnnounceMark.current = 0;
  }

  // Force re-render while running so the timer updates smoothly
  const [, setTick] = useState(0);
  const intervalId = useRef<ReturnType<typeof setInterval> | null>(null);

  // Prevent saving history more than once per workout
  const historySaved = useRef(false);
  const historySavePromise = useRef<Promise<boolean>>(Promise.resolve(false));
  /** Whether the structured workout completed and free-run continuation is active. */
  const structuredWorkoutDone = useRef(
    restored ? restored.engine.intervals.some((i) => i.freeRunContinuation) : false,
  );
  const [completedEntryId, setCompletedEntryId] = useState<string | null>(null);
  const [completedRoute, setCompletedRoute] = useState<RoutePoint[] | null>(null);
  const [completedSplits, setCompletedSplits] = useState<IntervalSplit[] | null>(null);
  const [completedHeartRate, setCompletedHeartRate] = useState<WorkoutHeartRate | null>(null);
  const [runCompleted, setRunCompleted] = useState(false);

  // ── Run context for analytics ─────────────────────────────────────
  const batteryAtStartRef = useRef<number | null>(null);
  const backgroundCountRef = useRef(0);
  const backgroundMsRef = useRef(0);
  const backgroundedAtRef = useRef<number | null>(null);
  const pauseCountRef = useRef(0);
  const skipCountRef = useRef(0);
  const settingsOpenedCountRef = useRef(0);
  const workoutRef = useRef(workout);
  workoutRef.current = workout;
  const sessionMetaRef = useRef(sessionMeta);
  sessionMetaRef.current = sessionMeta;
  /** Runs saved before this one, read before the run is saved to history. */
  const runHistoryRef = useRef<Promise<RunHistoryContext> | null>(null);
  if (!runHistoryRef.current) runHistoryRef.current = getRunHistoryContext();
  /** Unique session ID tying start → end events for this execution. */
  const workoutSessionIdRef = useRef(resolveExecutionSessionId(resumeFrom?.workoutSessionId));
  /** Prevents duplicate start / terminal analytics from lifecycle or retries. */
  const startTracked = useRef(!!resumeFrom);
  const terminalTracked = useRef(false);
  /** Snapshot of the workout at mount, to detect configuration changes before start. */
  const initialWorkoutSnapshot = useRef(JSON.stringify({
    blocks: workout.blocks,
    targetDistanceMeters: workout.targetDistanceMeters,
  }));

  /** Track a workout end event with workout context, battery use, time backgrounded and GPS quality. */
  const trackRunEnd = useCallback(
    (eventName: string, props: Record<string, unknown>, qualifies: boolean) => {
      const backgroundMs =
        backgroundMsRef.current +
        (backgroundedAtRef.current ? Date.now() - backgroundedAtRef.current : 0);
      const workoutContext = {
        ...buildWorkoutContext(workoutRef.current, settingsRef.current, sessionMetaRef.current),
        gps_enabled: usesGpsRef.current,
        workout_session_id: workoutSessionIdRef.current,
      };
      const context = {
        background_count: backgroundCountRef.current,
        background_ms: backgroundMs,
        pause_count: pauseCountRef.current,
        skip_count: skipCountRef.current,
        mid_run_settings_opened: settingsOpenedCountRef.current,
        mid_run_settings_changed: [...midRunSettingsChangedRef.current],
        ...gpsQuality(
          paceTrackerRef.current.getFullTrack(),
          engineRef.current.totalElapsedMs,
          paceTrackerRef.current.getSampleCounts(),
        ),
        ...gpsInitialQuality(
          paceTrackerRef.current.getFullTrack(),
          engineRef.current.startedAt,
        ),
        gps_gap_count: paceTrackerRef.current.getGapCount(),
        gps_gap_count_5s: gpsGapCount5s(paceTrackerRef.current.getFullTrack()),
        run_has_hr: heartRateRef.current.getSamples().length > 0,
      };
      const batteryStart = batteryAtStartRef.current;
      Promise.all([getPowerSnapshot(), runHistoryRef.current!]).then(([power, history]) => {
        track(eventName, {
          ...props,
          ...workoutContext,
          ...history,
          qualifies,
          run_number: qualifies ? history.prior_run_count + 1 : null,
          ...context,
          battery_start: batteryStart,
          battery_end: power.batteryLevel,
          battery_used:
            batteryStart != null && power.batteryLevel != null
              ? Math.round((batteryStart - power.batteryLevel) * 100) / 100
              : null,
        });
        if (qualifies && history.is_first_run) {
          markFirstRunTracked().then((first) => {
            if (first) {
              track('first_run_completed', {
                ...props,
                ...workoutContext,
                ...context,
              });
            }
          });
        }
      });
    },
    [],
  );

  /**
   * Classify the workout outcome, compute the three independent dimensions
   * (outcome / qualifies / completion_pct), and fire the matching analytics
   * event.  Returns `{ outcome, qualifies }` so callers can gate side-effects
   * like notifications and false-start tracking.
   */
  const classifyAndTrackEnd = useCallback(
    (
      endMethod: EndMethod,
      elapsedMs: number,
      structuredComplete: boolean,
      extraProps?: Record<string, unknown>,
    ) => {
      if (terminalTracked.current) {
        return { outcome: 'interrupted' as const, qualifies: false };
      }
      terminalTracked.current = true;
      const plannedMs = estimatedPlannedSeconds(engineRef.current.intervals) * 1000;
      const classified = classifySessionEnd({
        endMethod,
        elapsedMs,
        plannedMs,
        structuredComplete,
        distanceMeters: paceTrackerRef.current.getPaceState().totalDistanceMeters,
        plannedDistanceMeters: totalWorkoutDistanceMeters(workoutRef.current),
      });
      const { outcome, qualifies, completionPct } = classified;

      trackRunEnd(
        classified.eventName,
        {
          workout_id: workout.id,
          workout_name: workout.name,
          total_duration_ms: elapsedMs,
          elapsed_ms: elapsedMs,
          planned_duration_ms: plannedMs,
          outcome,
          ended_via: endMethod,
          completion_pct: completionPct,
          prescribed_complete: classified.prescribedComplete,
          partial: classified.partial,
          preparation_id: sessionMetaRef.current?.preparationId ?? null,
          ...extraProps,
        },
        qualifies,
      );
      return { outcome, qualifies };
    },
    [workout.id, workout.name, trackRunEnd],
  );

  // ── Per-interval split tracking ──────────────────────────────────
  const splitsRef = useRef<IntervalSplit[]>(resumeFrom?.splits ?? []);
  const intervalStartedAtRef = useRef(restored?.intervalStartedAt ?? 0); // epoch ms when current interval began
  const intervalStartDistanceRef = useRef(resumeFrom?.intervalStartDistance ?? 0); // distance (m) at interval start
  /** Workout time (pauses excluded) when the current interval began; advanced by `captureSplit`. */
  const intervalStartElapsedRef = useRef(resumeFrom?.intervalStartElapsedMs ?? 0);

  const lastSessionSaveAtRef = useRef(0);
  /** Save the in-progress workout so it can be resumed if the app is closed. */
  const persistSession = useCallback(() => {
    const s = engineRef.current;
    if (s.phase !== 'running' && s.phase !== 'paused') return;
    const tracker = paceTrackerRef.current;
    lastSessionSaveAtRef.current = Date.now();
    saveActiveSession({
      workout,
      sessionMeta,
      engine: s,
      pausedMs: pausedMsRef.current,
      pausedAt: pausedAtRef.current,
      splits: splitsRef.current,
      intervalStartedAt: intervalStartedAtRef.current,
      intervalStartDistance: intervalStartDistanceRef.current,
      intervalElapsedMs: intervalElapsedMsRef.current,
      usesGps: usesGpsRef.current,
      totalDistanceMeters: tracker.getPaceState().totalDistanceMeters,
      trackSegments: tracker.getTrackSegments(),
      intervalStartElapsedMs: intervalStartElapsedRef.current,
      hrSamples: heartRateRef.current.getSamples(),
      appState: AppState.currentState,
      activityType: plannedClassification !== 'running' ? plannedClassification : undefined,
      audioMute: audioMuteRef.current.allMuted || Object.keys(audioMuteRef.current.categoryMutes).length > 0
        ? audioMuteRef.current
        : undefined,
      hasBeenEdited: hasBeenEditedRef.current || undefined,
      workoutSessionId: workoutSessionIdRef.current,
    });
  }, [workout, sessionMeta]);

  /** Snapshot the current interval's performance into a split record. */
  const captureSplit = useCallback((s: EngineState) => {
    const ci = currentInterval(s);
    if (!ci) return;
    const now = Date.now();

    // A timed interval that expired before this tick (e.g. while backgrounded) ended at its scheduled time.
    const expiredEarlier = s.phase === 'running' && !isUntimedInterval(ci) && s.intervalEndsAt < now;
    const endElapsedMs = workoutElapsedAt(expiredEarlier ? s.intervalEndsAt : now);
    const startElapsedMs = Math.min(intervalStartElapsedRef.current, endElapsedMs);
    intervalStartElapsedRef.current = endElapsedMs;

    // Use pause-aware elapsed time so split durations add up to totalDurationMs.
    const actualMs = endElapsedMs - startElapsedMs || ci.durationSeconds * 1000;

    const ps = paceTrackerRef.current.getPaceState();
    const distNow = ps.totalDistanceMeters;
    const intervalCaps = capabilitiesForInterval(ci, workout);
    const previouslyAttributed = splitsRef.current.reduce(
      (sum, split) => sum + (split.distanceMeters ?? 0),
      0,
    );
    const mixedWorkout = classifyWorkout(workout) !== 'running';
    let intervalDist = 0;
    if (intervalCaps.supportsDistance && settingsRef.current.paceTrackingEnabled) {
      const track = paceTrackerRef.current.getTrackSegments();
      const startEpoch = intervalStartedAtRef.current;
      const endEpoch = expiredEarlier ? s.intervalEndsAt : now;
      const reconstructed =
        startEpoch > 0 && track.some((segment) => segment.length > 0)
          ? distanceInEpochWindow(track, startEpoch, endEpoch, settingsRef.current.distanceAlgorithm)
          : 0;
      if ((expiredEarlier || mixedWorkout) && reconstructed > 1) {
        intervalDist = reconstructed;
      } else if (expiredEarlier || mixedWorkout) {
        intervalDist = fallbackIntervalDistance(distNow, previouslyAttributed, true);
      } else {
        intervalDist = distNow - intervalStartDistanceRef.current;
      }
    }
    intervalStartDistanceRef.current = previouslyAttributed + Math.max(0, intervalDist);
    intervalStartedAtRef.current = expiredEarlier ? s.intervalEndsAt : now;
    const hasDist = intervalCaps.supportsDistance && settingsRef.current.paceTrackingEnabled && intervalDist > 1;

    const actualSec = actualMs / 1000;
    const mps = hasDist ? intervalDist / actualSec : null;
    const METERS_PER_MILE = 1609.344;
    const METERS_PER_KM = 1000;

    const hrSlice = sliceHeartRate(heartRateRef.current.getSamples(), startElapsedMs, endElapsedMs);
    const hr = summarizeHeartRate(hrSlice);
    const isRecovery = ci.segmentType === 'recovery' || ci.segmentType === 'rest';
    const drop = hr && isRecovery ? recoveryDrop(hrSlice) : null;

    splitsRef.current.push({
      label: ci.label,
      ...(ci.customName ? { customName: ci.customName } : {}),
      type: ci.type,
      plannedDurationSec: ci.durationSeconds,
      actualDurationMs: actualMs,
      distanceMeters: hasDist ? intervalDist : null,
      avgPaceMinPerMile: mps && mps > 0.3 ? METERS_PER_MILE / mps / 60 : null,
      avgPaceMinPerKm: mps && mps > 0.3 ? METERS_PER_KM / mps / 60 : null,
      targetPace: ci.targetPace,
      targetHeartRate: ci.targetHeartRate,
      effort: ci.effort,
      segmentType: ci.segmentType,
      startElapsedMs,
      endElapsedMs,
      activityType: activityForInterval(ci, workout),
      purpose: ci.purpose,
      ...(ci.segmentId ? { segmentId: ci.segmentId } : {}),
      ...(hr ? { avgHr: hr.avg, maxHr: hr.max } : {}),
      ...(drop != null ? { hrRecoveryDrop: drop } : {}),
      ...(ci.freeRunContinuation ? { freeRunContinuation: true } : {}),
    });
  }, [workoutElapsedAt]);

  /** Mark the start of a new interval for split tracking. */
  const syncGpsForInterval = useCallback((interval: FlatInterval | null) => {
    const caps = interval ? capabilitiesForInterval(interval, workout) : getActivityCapabilities('running');
    const activity = interval ? activityForInterval(interval, workout) : 'running';
    const shouldTrack =
      caps.supportsGps &&
      settingsRef.current.paceTrackingEnabled &&
      (settingsRef.current.paceMode !== 'off' ||
        !!(interval && isDistanceInterval(interval)) ||
        distanceProgressCuesNeedGps(settingsRef.current) ||
        settingsRef.current.distanceCalloutEnabled);
    const tracker = paceTrackerRef.current;
    tracker.setSampleActivity(activity);
    if (shouldTrack) {
      if (!tracker.isTracking) {
        tracker.beginNewLeg();
        void tracker.start();
      } else if (activity) {
        tracker.setSampleActivity(activity);
      }
      usesGpsRef.current = true;
    } else {
      // Stop even when a start is still pending so a late permission
      // response cannot reactivate GPS during Strength, Bike, Rest, or Transition.
      void tracker.stop();
      if (tracker.isTracking || usesGpsRef.current) {
        tracker.beginNewLeg();
      }
      usesGpsRef.current = false;
    }
  }, [workout]);

  const markIntervalStart = useCallback(() => {
    intervalStartedAtRef.current = Date.now();
    intervalStartDistanceRef.current = paceTrackerRef.current.getPaceState().totalDistanceMeters;
    intervalElapsedMsRef.current = 0;
    lastRunningTickAtRef.current = 0;
    lastProgressMark.current = 0;
    lastPaceMark.current = 0;
    lastHrAnnounceMark.current = 0;
    hrAlertStateRef.current = createHrAlertState(Date.now());
    syncGpsForInterval(currentInterval(engineRef.current));
  }, [syncGpsForInterval]);

  /** Save a completed workout to history and expose its ID for tag editing. */
  const saveHistoryEntry = useCallback((elapsedMs: number, finished = true) => {
    if (historySaved.current) return;
    historySaved.current = true;
    const ps = paceTrackerRef.current.getPaceState();
    const trackSegments = paceTrackerRef.current.getTrackSegments();
    const allHrSamples = heartRateRef.current.getSamples();
    const hrSummary = summarizeHeartRate(allHrSamples);
    const hrSamples = downsampleHeartRate(allHrSamples);
    const entryId = generateId();
    if (hrSummary) saveHeartRateSamples(entryId, hrSamples);
    const shadow = paceTrackerRef.current.getShadowDiagnostics();
    // Filter out free-run continuation splits that are too short to be meaningful
    // (< 5 seconds). This only affects the displayed splits array; total activity
    // metrics (totalDurationMs, totalDistanceMeters, route, heartRate) are computed
    // from the full recording and are unaffected by this filter.
    const finalSplits = splitsRef.current.filter(
      (s) => !s.freeRunContinuation || s.actualDurationMs >= 5000,
    );
    const executedClassification: WorkoutClassification = classifyExecutedActivities(
      finalSplits.map((split) => split.activityType),
      plannedClassification,
    );
    const runningDistance = distanceForActivity(finalSplits, 'running');
    const walkingDistance = distanceForActivity(finalSplits, 'walking');
    const entry: CompletedWorkout = {
      id: entryId,
      workoutId: workout.id,
      workoutName: workout.name,
      completedAt: Date.now(),
      totalDurationMs: elapsedMs,
      splits: [...finalSplits],
      totalDistanceMeters: (() => {
        if (executedClassification !== 'running' && executedClassification !== 'walking') {
          const eligible = (runningDistance ?? 0) + (walkingDistance ?? 0);
          return eligible > 0 ? eligible : undefined;
        }
        return ps.totalDistanceMeters > 0 ? ps.totalDistanceMeters : undefined;
      })(),
      route: trackSegments.length > 0 ? samplesToRoute(trackSegments, settingsRef.current.distanceAlgorithm) : undefined,
      configuration: workout,
      templateId: sessionMeta?.templateId,
      planWorkoutId: sessionMeta?.planWorkoutId,
      quickStartType: sessionMeta?.quickStartType,
      heartRate: hrSummary
        ? {
            avg: hrSummary.avg,
            max: hrSummary.max,
            deviceName: heartRateRef.current.getDeviceName() ?? undefined,
            sampleCount: hrSamples.length,
          }
        : undefined,
      shadowDiagnostics: shadow,
      activityType: executedClassification !== 'running' ? executedClassification : undefined,
      activityDurationsMs: activityDurationsFromSplits(finalSplits),
      runningDistanceMeters: runningDistance > 0 ? runningDistance : undefined,
      walkingDistanceMeters: walkingDistance > 0 ? walkingDistance : undefined,
    };
    setCompletedEntryId(entryId);
    setCompletedRoute(entry.route ?? null);
    setCompletedSplits(entry.splits ?? null);
    setCompletedHeartRate(entry.heartRate ?? null);
    if (entry.heartRate && finished) {
      const coverage = heartRateCoverage(hrSamples, elapsedMs);
      getHrCloudConsent().then((consent) => {
        trackHr('hr_workout_completed', {
          coverage_pct: Math.floor(coverage.fraction * 10) * 10,
          dropout_count: coverage.dropouts,
          cloud_consent: consent,
        });
      });
    }
    if (entry.heartRate && entry.heartRate.sampleCount >= MIN_CONFIRMED_HR_SAMPLES) {
      trackHr('hr_recording_saved', {
        device_name: entry.heartRate.deviceName ?? null,
        sample_count: entry.heartRate.sampleCount,
      });
    }
    historySavePromise.current = saveCompletedWorkout(entry)
      .then(() => {
        clearActiveSession();
        // Only fetch weather for activities that support it (outdoor activities)
        if (entry.route && entry.route.length > 0) {
          attachRunWeather(entry).catch((e) => console.warn('Failed to attach run weather:', e));
        }
        return true;
      })
      .catch((e) => {
        console.warn('Failed to save workout history:', e);
        return false;
      });
    return entryId;
  }, [workout.id, workout.name, sessionMeta]);

  const waitForHistorySave = useCallback(() => historySavePromise.current, []);

  /** Fire a local notification for the completed workout (skipped when foregrounded). */
  const triggerCompletionNotification = useCallback((entryId: string, durationMs: number) => {
    if (!settingsRef.current.workoutCompleteNotification) return;
    const ps = paceTrackerRef.current.getPaceState();
    notifyWorkoutComplete({
      entryId,
      workoutName: workout.name,
      totalDurationMs: durationMs,
      totalDistanceMeters: ps.totalDistanceMeters > 0 ? ps.totalDistanceMeters : undefined,
      paceUnit: settingsRef.current.paceUnit,
    });
  }, [workout.name]);

  // Live Activity: throttle updates to ~1/sec to stay within the system budget
  const lastLAUpdate = useRef(0);
  const lastLAIndex = useRef(-1);

  /** Build Live Activity props from the current engine state. */
  const buildLAProps = useCallback(
    (s: EngineState, isPaused: boolean) => {
      const ci = currentInterval(s);
      const ni = nextInterval(s);
      const intervalNum =
        s.intervals.length > 0
          ? `${s.currentIndex + 1} / ${s.intervals.length}`
          : '';
      const untimed = !!ci && isUntimedInterval(ci);
      const durationMs = untimed ? DISTANCE_INTERVAL_MAX_MS : ci ? ci.durationSeconds * 1000 : 0;
      const startedAt = s.intervalEndsAt - durationMs;
      // The widget's timer counts up from a past date, so untimed intervals show elapsed time.
      return {
        intervalLabel: ci?.label || '',
        intervalType: (ci?.type || 'easy') as IntervalType,
        intervalEndsAt: untimed ? startedAt : s.intervalEndsAt,
        intervalStartedAt: startedAt,
        nextLabel: ni?.label || '',
        intervalNumber: intervalNum,
        workoutName: workout.name,
        isPaused,
        pausedRemainingMs: !isPaused ? 0 : untimed ? durationMs - s.pausedRemaining : s.pausedRemaining,
      };
    },
    [workout.name]
  );

  const tick = useCallback(() => {
    let s = engineRef.current;

    // Check timed mute expiry
    const muteNow = checkMuteExpiry(audioMuteRef.current);
    if (muteNow !== audioMuteRef.current) {
      audioMuteRef.current = muteNow;
      setAudioMuteState(muteNow);
    }

    /** Resolve the effective audio mode considering the global mute override. */
    const effectiveAudioMode = (): typeof settingsRef.current.audioCueMode => {
      if (audioMuteRef.current.allMuted) return 'silent';
      return settingsRef.current.audioCueMode;
    };

    if (s.phase === 'running') {
      paceTrackerRef.current.sync();

      // One-time GPS-off voice cue: spoken when GPS is needed but permission
      // was denied, so users with locked phones hear the warning.
      // Delayed so the interval-start announcement finishes first — without
      // the delay, playCue's async ducking setup and the immediate speak()
      // call race, causing both voices to play on top of each other.
      if (
        !gpsOffCueFired.current &&
        usesGpsRef.current &&
        paceTrackerRef.current.permissionStatus === 'denied' &&
        Date.now() - s.startedAt >= 5000
      ) {
        gpsOffCueFired.current = true;
        const mode = settingsRef.current.audioCueMode;
        if (mode === 'voice' || mode === 'both') {
          speak(GPS_OFF_CUE_TEXT);
        }
      }

      const nowMs = Date.now();
      if (lastRunningTickAtRef.current > 0) {
        intervalElapsedMsRef.current += nowMs - lastRunningTickAtRef.current;
      }
      lastRunningTickAtRef.current = nowMs;

      // Advance through ALL expired intervals in one pass.
      // When the app is backgrounded the JS timer can be delayed by seconds
      // (or longer), so multiple intervals may have elapsed.
      if (isIntervalExpired(s)) {
        // Capture split for the interval that just ended
        captureSplit(s);

        let next = advanceInterval(s);
        while (next.phase === 'running' && isIntervalExpired(next)) {
          // Apply the skipped interval's GPS policy before attributing its split,
          // then capture distance for that window only.
          engineRef.current = next;
          syncGpsForInterval(currentInterval(next));
          captureSplit(next);
          next = advanceInterval(next);
        }
        // Correct totalElapsedMs to exclude paused time
        if (next.phase === 'finished') {
          next = { ...next, totalElapsedMs: workoutElapsedAt(Date.now()) };
        }
        engineRef.current = next;
        setEngine(next);

        if (next.phase === 'finished') {
          if (!structuredWorkoutDone.current && allowsActivityContinuation(plannedClassification)) {
            // Structured workout complete — transition to free-run continuation
            structuredWorkoutDone.current = true;
            const continued = continueActivity(next, plannedClassification);
            engineRef.current = continued;
            setEngine(continued);
            markIntervalStart();
            playCue('workoutCompleteContinue', settingsRef.current.audioCueMode, { completionContinueText: completionContinueText(plannedClassification) });
            if (settingsRef.current.hapticEnabled) hapticWorkoutComplete();
            firedWarnings.current.clear();
            firedCountdowns.current.clear();
            updateLiveActivity(buildLAProps(continued, false));
            lastLAUpdate.current = Date.now();
            lastLAIndex.current = continued.currentIndex;
          } else {
            // Already in free run, actually finish
            playCue('workoutComplete', settingsRef.current.audioCueMode, {});
            if (settingsRef.current.hapticEnabled) hapticWorkoutComplete();
            stopBackgroundLoop();
            endLiveActivity();
            stopSensors();
            const { qualifies } = classifyAndTrackEnd('timer', next.totalElapsedMs, true);
            const eid = saveHistoryEntry(next.totalElapsedMs, qualifies);
            if (qualifies) {
              if (eid) triggerCompletionNotification(eid, next.totalElapsedMs);
              setRunCompleted(true);
            }
          }
        } else {
          // New interval started — voice cue for the current interval only
          clearSegmentMuteIfNeeded();
          markIntervalStart();
          const cueCtx = buildVerboseCueContext(next, 'intervalStart', settingsRef.current);
          if (!isAudioSuppressed(audioMuteRef.current, 'segmentAnnouncements')) {
            playCue('intervalStart', settingsRef.current.audioCueMode, cueCtx);
          }
          if (settingsRef.current.hapticEnabled) hapticIntervalChange();
          firedWarnings.current.clear();
          firedCountdowns.current.clear();

          updateLiveActivity(buildLAProps(next, false));
          lastLAUpdate.current = Date.now();
          lastLAIndex.current = next.currentIndex;
        }
      } else {
        // ── Distance-based interval completion ──
        const ci_dist = currentInterval(s);
        if (ci_dist && isDistanceInterval(ci_dist) && capabilitiesForInterval(ci_dist, workout).supportsDistance) {
          const ps = paceTrackerRef.current.getPaceState();
          const intervalDist = ps.totalDistanceMeters - intervalStartDistanceRef.current;
          if (intervalDist >= ci_dist.distanceMeters!) {
            captureSplit(s);
            let next = advanceInterval(s);
            // Correct totalElapsedMs to exclude paused time
            if (next.phase === 'finished') {
              next = { ...next, totalElapsedMs: workoutElapsedAt(Date.now()) };
            }
            if (next.phase === 'finished') {
              if (!structuredWorkoutDone.current && allowsActivityContinuation(plannedClassification)) {
                structuredWorkoutDone.current = true;
                const continued = continueActivity(next, plannedClassification);
                engineRef.current = continued;
                setEngine(continued);
                markIntervalStart();
                playCue('workoutCompleteContinue', settingsRef.current.audioCueMode, { completionContinueText: completionContinueText(plannedClassification) });
                if (settingsRef.current.hapticEnabled) hapticWorkoutComplete();
                firedWarnings.current.clear();
                firedCountdowns.current.clear();
                updateLiveActivity(buildLAProps(continued, false));
                lastLAUpdate.current = Date.now();
                lastLAIndex.current = continued.currentIndex;
              } else {
                engineRef.current = next;
                setEngine(next);
                playCue('workoutComplete', settingsRef.current.audioCueMode, {});
                if (settingsRef.current.hapticEnabled) hapticWorkoutComplete();
                stopBackgroundLoop();
                endLiveActivity();
                stopSensors();
                const { qualifies: q2 } = classifyAndTrackEnd('distance', next.totalElapsedMs, true);
                const eid2 = saveHistoryEntry(next.totalElapsedMs, q2);
                if (q2) {
                  if (eid2) triggerCompletionNotification(eid2, next.totalElapsedMs);
                  setRunCompleted(true);
                }
              }
            } else {
              engineRef.current = next;
              setEngine(next);
              markIntervalStart();
              const cueCtx = buildVerboseCueContext(next, 'intervalStart', settingsRef.current);
              playCue('intervalStart', settingsRef.current.audioCueMode, cueCtx);
              if (settingsRef.current.hapticEnabled) hapticIntervalChange();
              firedWarnings.current.clear();
              firedCountdowns.current.clear();
              updateLiveActivity(buildLAProps(next, false));
              lastLAUpdate.current = Date.now();
              lastLAIndex.current = next.currentIndex;
            }
          }
        }

        // ── Workout-level distance target ──
        if (
          workout.targetDistanceMeters &&
          paceTrackerRef.current.getPaceState().totalDistanceMeters >= workout.targetDistanceMeters &&
          s.phase === 'running' &&
          !structuredWorkoutDone.current
        ) {
          captureSplit(s);
          // Correct totalElapsedMs to exclude paused time
          const finished = { ...finishWorkout(s), totalElapsedMs: workoutElapsedAt(Date.now()) };
          structuredWorkoutDone.current = true;
          if (!allowsActivityContinuation(plannedClassification)) {
            engineRef.current = finished;
            setEngine(finished);
            playCue('workoutComplete', settingsRef.current.audioCueMode, {});
            if (settingsRef.current.hapticEnabled) hapticWorkoutComplete();
            stopBackgroundLoop();
            endLiveActivity();
            stopSensors();
            const { qualifies } = classifyAndTrackEnd('distance', finished.totalElapsedMs, true);
            const eid = saveHistoryEntry(finished.totalElapsedMs, qualifies);
            if (qualifies) {
              if (eid) triggerCompletionNotification(eid, finished.totalElapsedMs);
              setRunCompleted(true);
            }
            return;
          }
          const continued = continueActivity(finished, plannedClassification);
          engineRef.current = continued;
          setEngine(continued);
          markIntervalStart();
          playCue('workoutCompleteContinue', settingsRef.current.audioCueMode, { completionContinueText: completionContinueText(plannedClassification) });
          if (settingsRef.current.hapticEnabled) hapticWorkoutComplete();
          firedWarnings.current.clear();
          firedCountdowns.current.clear();
          updateLiveActivity(buildLAProps(continued, false));
          lastLAUpdate.current = Date.now();
          lastLAIndex.current = continued.currentIndex;
        }

        // Periodic progress and pace cues. Skip the tick that just ended an interval
        // or the workout, so a split announcement doesn't talk over the transition.
        const secs = remainingSeconds(s);
        const ci = currentInterval(s);
        const warnSecsArr = settingsRef.current.countdownWarningSeconds;
        const maxWarn = warnSecsArr.length > 0 ? Math.max(...warnSecsArr) : 0;

        if (engineRef.current === s && ci) {
          const settingsNow = settingsRef.current;
          const timeBased = !isDistanceInterval(ci) && ci.durationSeconds > 0;
          const suppressTimeCues = timeBased && secs <= maxWarn;
          // Use the absolute clock for open-ended intervals so the
          // second count is derived from the same source as the HR
          // announcement timer. Without this, the incremental
          // intervalElapsedMsRef can cross a cue boundary one tick
          // before or after workoutElapsedAt, causing two routine
          // cues to fire on adjacent ticks where the second one
          // interrupts the first mid-speech.
          const elapsedSec = timeBased
            ? Math.max(0, ci.durationSeconds - secs)
            : Math.floor((workoutElapsedAt(nowMs) - intervalStartElapsedRef.current) / 1000);
          const intervalDist =
            paceTrackerRef.current.getPaceState().totalDistanceMeters - intervalStartDistanceRef.current;
          const phrases: CuePhrase[] = [];
          const textPhrase = (text: string): CuePhrase => ({ clips: [text], text });

          const progressBasis = settingsNow.progressCueBasis;
          // Distance-based progress cues require GPS — skip for indoor activities
          if (usesGpsRef.current && progressBasis === 'auto' && isDistanceInterval(ci)) {
            const step = cueDistanceMeters(settingsNow.progressCueDistance, settingsNow.paceUnit);
            const mark = nextCueMark(intervalDist, step, lastProgressMark.current);
            if (mark != null) {
              lastProgressMark.current = mark;
              phrases.push(
                distanceSplitCue(mark * step, elapsedSec, settingsNow.paceUnit, ci.distanceMeters),
              );
            }
          } else if (usesGpsRef.current && progressBasis === 'distance') {
            const step = cueDistanceMeters(settingsNow.progressCueDistance, settingsNow.paceUnit);
            const mark = nextCueMark(intervalDist, step, lastProgressMark.current);
            if (mark != null) {
              lastProgressMark.current = mark;
              phrases.push(textPhrase(distanceProgressPhrase(mark * step, settingsNow.paceUnit)));
            }
          } else if (!suppressTimeCues && settingsNow.timeRemainingInterval > 0) {
            const step = settingsNow.timeRemainingInterval;
            const mark = nextCueMark(elapsedSec, step, lastProgressMark.current);
            if (mark != null) {
              lastProgressMark.current = mark;
              phrases.push(intervalProgressCue(mark * step));
            }
          }

          // Pace cues require an active GPS tracker — suppress for indoor cycling
          // and any other activity where GPS was never started.
          const wantPace =
            usesGpsRef.current &&
            settingsNow.paceMode === 'announce' &&
            (!settingsNow.paceCueOnlyWithTarget || ci.targetPace != null);
          const currentPaceCue = (): CuePhrase | null => {
            const tracker = paceTrackerRef.current;
            const ps = tracker.getPaceState();
            const currentPace =
              settingsNow.paceUnit === 'minPerMile'
                ? ps.currentPaceMinPerMile
                : ps.currentPaceMinPerKm;
            if (currentPace != null && isFinite(currentPace)) {
              paceUnavailableCueFired.current = false;
              return paceCue(currentPace, settingsNow.paceUnit, false);
            }
            const kind = missingPaceAnnouncement({
              hasHadPace: tracker.hasHadPace(),
              acquiringAnnounced: acquiringGpsCueFired.current,
              unavailableAnnounced: paceUnavailableCueFired.current,
            });
            if (kind == null) return null;
            if (kind === 'acquiring') acquiringGpsCueFired.current = true;
            else paceUnavailableCueFired.current = true;
            return paceCue(null, settingsNow.paceUnit, kind === 'acquiring');
          };
          const pushPaceCue = () => {
            const cue = currentPaceCue();
            if (cue) phrases.push(cue);
          };
          if (wantPace) {
            const paceBasis = settingsNow.paceCueBasis;
            if (
              paceBasis === 'distance' ||
              (paceBasis === 'auto' && isDistanceInterval(ci))
            ) {
              const step = cueDistanceMeters(settingsNow.paceCueDistance, settingsNow.paceUnit);
              const mark = nextCueMark(intervalDist, step, lastPaceMark.current);
              if (mark != null) {
                lastPaceMark.current = mark;
                pushPaceCue();
              }
            } else if (!suppressTimeCues && settingsNow.paceCueFrequency > 0) {
              const step = settingsNow.paceCueFrequency;
              const mark = nextCueMark(elapsedSec, step, lastPaceMark.current);
              if (mark != null) {
                lastPaceMark.current = mark;
                pushPaceCue();
              }
            }
          }

          // Heart-rate threshold alerts (evaluated before periodic announcements
          // so an alert suppresses the redundant periodic cue on the same tick)
          let hrAlertFired = false;
          {
            const hrBpm = heartRateRef.current.currentBpm;
            const segAudio = resolveSegmentAudio(settingsNow, ci.audioOverrides);
            const ceiling = resolveHrCeiling(ci.targetHeartRate, ci.hrTargetMode, ci.hrTargetMax);
            const { state: nextAlertState, event } = evaluateHrAlert(
              hrAlertStateRef.current,
              {
                bpm: hrBpm,
                ceilingBpm: ceiling,
                enabled: segAudio.hrAlertEnabled && settingsNow.audioCueMode !== 'silent',
                timestamp: nowMs,
              },
            );
            hrAlertStateRef.current = nextAlertState;
            if (event) {
              hrAlertFired = true;
              const isRecoveryEvent = event.type === 'back_in_target';
              const alertPhrase =
                event.type === 'above_target' ? hrAboveTargetCue(event.bpm)
                : event.type === 'still_above_target' ? hrStillAboveTargetCue(event.bpm)
                : hrBackInTargetCue(event.bpm);
              if (!isAudioSuppressed(audioMuteRef.current, 'heartRateAlerts')) {
                playHrAlertCue(alertPhrase, settingsNow.audioCueMode, isRecoveryEvent ? 'recovery' : 'above');
              }
            }
          }

          // Heart-rate announcements (workout-level elapsed time, not interval time).
          // Suppressed on the same tick as a threshold alert to avoid redundant speech.
          // Uses the authoritative Boolean instead of the derived hrMode, so
          // mid-workout toggles take effect immediately without re-normalization.
          if (!hrAlertFired && settingsNow.hrRecordEnabled && settingsNow.hrAnnounceEnabled) {
            const hrBpm = heartRateRef.current.currentBpm;
            if (hrBpm != null) {
              const workoutSec = Math.floor(workoutElapsedAt(nowMs) / 1000);
              const hrStep = settingsNow.hrAnnouncementFrequency;
              const hrMark = nextCueMark(workoutSec, hrStep, lastHrAnnounceMark.current);
              if (hrMark != null) {
                lastHrAnnounceMark.current = hrMark;
                phrases.push(heartRateCue(hrBpm, settingsNow.hrAnnouncementFormat));
              }
            }
          }

          // Total-distance callouts (workout-level, skip during distance intervals with active progress cues)
          // Requires GPS — suppressed for indoor activities.
          if (usesGpsRef.current && settingsNow.distanceCalloutEnabled) {
            const totalDist = paceTrackerRef.current.getPaceState().totalDistanceMeters;
            const calloutStep = cueDistanceMeters(settingsNow.distanceCalloutStep, settingsNow.paceUnit);
            const skipForDistInterval =
              isDistanceInterval(ci) && settingsNow.progressCueBasis !== 'time';
            if (calloutStep > 0 && !skipForDistInterval) {
              const distMark = nextCueMark(totalDist, calloutStep, lastDistanceCalloutMark.current);
              if (distMark != null) {
                lastDistanceCalloutMark.current = distMark;
                const workoutSec = Math.floor(workoutElapsedAt(nowMs) / 1000);
                phrases.push(distanceSplitCue(distMark * calloutStep, workoutSec, settingsNow.paceUnit));
              }
            }
          }

          // Total-elapsed-time callouts (workout-level, skip during timed intervals with active progress cues)
          if (settingsNow.timeCalloutEnabled) {
            const workoutSec = Math.floor(workoutElapsedAt(nowMs) / 1000);
            const timeStep = settingsNow.timeCalloutStep;
            const skipForTimedInterval =
              !isDistanceInterval(ci) && settingsNow.progressCueBasis !== 'distance';
            if (!skipForTimedInterval) {
              const timeMark = nextCueMark(workoutSec, timeStep, lastTimeCalloutMark.current);
              if (timeMark != null) {
                lastTimeCalloutMark.current = timeMark;
                phrases.push(timeSplitCue(timeMark * timeStep));
              }
            }
          }

          if (phrases.length > 0 && !isAudioSuppressed(audioMuteRef.current)) {
            speakCuePhrases(phrases, settingsNow.audioCueMode);
          }
        }

        // Fire warning cues at each selected countdown threshold
        const newlyTriggered = warnSecsArr.filter(
          (w) => secs <= w && secs > 3 && !firedWarnings.current.has(w),
        );
        if (newlyTriggered.length > 0) {
          newlyTriggered.forEach((w) => firedWarnings.current.add(w));
          if (!isAudioSuppressed(audioMuteRef.current)) {
            // Announce the most relevant (closest to now) warning
            const closest = Math.min(...newlyTriggered);
            const warnCtx = buildVerboseCueContext(s, 'warning', settingsRef.current);
            warnCtx.warningSeconds = closest;
            playCue('warning', settingsRef.current.audioCueMode, warnCtx);
          }
          if (settingsRef.current.hapticEnabled) hapticWarning();
        }

        // 3-2-1 countdown beeps
        if (secs <= 3 && secs >= 1 && !firedCountdowns.current.has(secs)) {
          firedCountdowns.current.add(secs);
          if (!isAudioSuppressed(audioMuteRef.current, 'countdowns')) {
            playCue('countdown', settingsRef.current.audioCueMode);
          }
          if (settingsRef.current.hapticEnabled) hapticCountdown();
        }

        // Periodic Live Activity refresh
        const now = Date.now();
        if (now - lastLAUpdate.current >= 10000) {
          updateLiveActivity(buildLAProps(s, false));
          lastLAUpdate.current = now;
        }

        if (now - lastSessionSaveAtRef.current >= SESSION_SAVE_INTERVAL_MS) {
          persistSession();
        }
      }

      setTick((t) => t + 1);
    }
  }, [workout.id, workout.name, buildLAProps, captureSplit, markIntervalStart, saveHistoryEntry, triggerCompletionNotification, classifyAndTrackEnd, persistSession, workoutElapsedAt]);

  // Start/stop the tick loop based on engine phase.
  // Uses setInterval instead of requestAnimationFrame so ticks continue
  // when the app is backgrounded or the screen is locked.
  useEffect(() => {
    if (engine.phase === 'running') {
      intervalId.current = setInterval(tick, 200);
    }
    return () => {
      if (intervalId.current !== null) {
        clearInterval(intervalId.current);
        intervalId.current = null;
      }
    };
  }, [engine.phase, tick]);

  // When the app returns to foreground, immediately run a tick so the
  // Live Activity and UI catch up with any intervals that elapsed while
  // the JS timer was throttled in the background.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && engineRef.current.phase === 'running') {
        tick();
      }
    });
    return () => sub.remove();
  }, [tick]);

  // Count how often and how long the app is backgrounded during a workout.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      const phase = engineRef.current.phase;
      const inWorkout = phase === 'running' || phase === 'paused';
      if (nextState === 'background' && inWorkout && backgroundedAtRef.current == null) {
        backgroundCountRef.current += 1;
        backgroundedAtRef.current = Date.now();
      } else if (nextState === 'active' && backgroundedAtRef.current != null) {
        backgroundMsRef.current += Date.now() - backgroundedAtRef.current;
        backgroundedAtRef.current = null;
      }
    });
    return () => sub.remove();
  }, []);

  // Ensure audio is configured and voice is set
  useEffect(() => {
    configureAudio();
    setAudioInterruptionMode(settings.audioInterruptionMode);
    setVoiceIdentifier(settings.voiceIdentifier);
    setPremiumVoice(settings.voiceEngine === 'premium' ? settings.premiumVoiceId : null);
  }, [settings.voiceIdentifier, settings.audioInterruptionMode, settings.voiceEngine, settings.premiumVoiceId]);

  const currentFlat = currentInterval(engine);
  const currentCaps = currentFlat
    ? capabilitiesForInterval(currentFlat, workout)
    : getActivityCapabilities('running');
  const resolvedCurrent = currentFlat ? activityForInterval(currentFlat, workout) : null;
  const activityType: ActivityType =
    resolvedCurrent ??
    (plannedClassification === 'indoor_cycling' ||
    plannedClassification === 'walking' ||
    plannedClassification === 'strength'
      ? plannedClassification
      : 'running');
  const capabilities = currentCaps;

  // Start or stop GPS when the user toggles pace tracking mid-run, or when
  // the current segment's capabilities change.
  const needsGpsNow =
    capabilities.supportsGps &&
    settings.paceTrackingEnabled &&
    (settings.paceMode !== 'off' ||
      !!(currentFlat && isDistanceInterval(currentFlat)) ||
      distanceProgressCuesNeedGps(settings) ||
      settings.distanceCalloutEnabled);
  useEffect(() => {
    const phase = engineRef.current.phase;
    if (phase !== 'running' && phase !== 'paused') return;
    syncGpsForInterval(currentInterval(engineRef.current));
  }, [needsGpsNow, engine.currentIndex, syncGpsForInterval]);

  // If location access is restored mid-workout, resume GPS. If it was revoked,
  // stop tracking so the run screen can explain the gap without inventing data.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') return;
      const phase = engineRef.current.phase;
      if (phase !== 'running' && phase !== 'paused') return;
      if (!usesGpsRef.current) return;
      Location.getForegroundPermissionsAsync()
        .then(({ status }) => {
          const tracker = paceTrackerRef.current;
          if (status !== 'granted') {
            if (tracker.isTracking) void tracker.stop();
            return;
          }
          syncGpsForInterval(currentInterval(engineRef.current));
        })
        .catch(() => {});
    });
    return () => sub.remove();
  }, []);

  // Keep the Android workout session (foreground service) up while the
  // workout is running or paused, so cues keep firing with the screen locked.
  const inWorkout = engine.phase === 'running' || engine.phase === 'paused';
  useEffect(() => {
    if (!inWorkout) return;
    startWorkoutSession({
      title: workout.name || 'Workout in progress',
      body: needsGpsNow
        ? 'Tracking your running pace and playing audio cues'
        : 'Playing your workout audio cues',
      usesLocation: needsGpsNow,
    });
    return () => stopWorkoutSession(SESSION_END_GRACE_MS);
  }, [inWorkout, workout.name, needsGpsNow]);

  // Pick a restored workout back up: GPS, background audio and the Live Activity.
  // Declared before the save effect so the restored track is in place before it's re-saved.
  useEffect(() => {
    if (!resumeFrom) return;
    const tracker = paceTrackerRef.current;
    tracker.restore(resumeFrom.totalDistanceMeters, resumeFrom.trackSegments);
    // Use the same activity-aware GPS sync as a normal segment change so
    // restoration tags samples correctly and never starts GPS for Strength,
    // indoor cycling, Rest, or Transition.
    syncGpsForInterval(currentInterval(engineRef.current));
    if (engineRef.current.phase === 'paused') {
      tracker.pause();
    }
    heartRateRef.current.restore(resumeFrom.hrSamples ?? []);
    heartRateRef.current.start();
    startBackgroundLoop();
    startLiveActivity(buildLAProps(engineRef.current, true), workout.id);
    lastLAUpdate.current = Date.now();
    lastLAIndex.current = engineRef.current.currentIndex;
    track('workout_resumed_after_close', {
      activity_type: activityType,
      workout_id: workout.id,
      workout_name: workout.name,
      workout_session_id: workoutSessionIdRef.current,
      preparation_id: sessionMeta?.preparationId ?? resumeFrom.sessionMeta?.preparationId ?? null,
      interval_index: engineRef.current.currentIndex,
      closed_ms: Math.max(0, Date.now() - resumeFrom.savedAt),
    });
    // Mount only: the snapshot is consumed once.
  }, []);

  // Save on every phase or interval change. The saved session is kept after the workout ends
  // until it's in history, so a crash while finishing can still be resumed.
  useEffect(() => {
    persistSession();
  }, [engine.phase, engine.currentIndex, persistSession]);

  // Save when backgrounded, since the OS may kill the app without warning.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background') persistSession();
    });
    return () => sub.remove();
  }, [persistSession]);

  // Clean up Live Activity and background loop on unmount
  useEffect(() => {
    return () => {
      stopBackgroundLoop();
      endLiveActivity();
    };
  }, []);

  // Controls
  const start = useCallback(() => {
    if (engineRef.current.phase !== 'idle' || startTracked.current) return;
    startTracked.current = true;
    terminalTracked.current = false;
    // Allocate the execution ID before any analytics or persistence so
    // retries and recovery reuse this attempt's identifier.
    workoutSessionIdRef.current = createWorkoutSessionId();
    const next = startWorkout(engineRef.current);
    engineRef.current = next;
    setEngine(next);
    historySaved.current = false;
    historySavePromise.current = Promise.resolve(false);
    structuredWorkoutDone.current = false;
    splitsRef.current = [];
    firedWarnings.current.clear();
    firedCountdowns.current.clear();
    lastIndex.current = 0;
    batteryAtStartRef.current = null;
    pausedMsRef.current = 0;
    pausedAtRef.current = null;
    backgroundCountRef.current = 0;
    backgroundMsRef.current = 0;
    backgroundedAtRef.current = null;
    pauseCountRef.current = 0;
    skipCountRef.current = 0;
    settingsOpenedCountRef.current = 0;
    midRunSettingsChangedRef.current = new Set();
    gpsOffCueFired.current = false;
    acquiringGpsCueFired.current = false;
    paceUnavailableCueFired.current = false;
    const startCueCtx = buildVerboseCueContext(next, 'intervalStart', settingsRef.current);
    playCue('intervalStart', settingsRef.current.audioCueMode, startCueCtx);
    if (settingsRef.current.hapticEnabled) hapticIntervalChange();

    // GPS starts only when the first segment's capabilities allow it.
    // Later segments reconfigure tracking through markIntervalStart.
    paceTrackerRef.current.reset();
    usesGpsRef.current = false;
    lastHrAnnounceMark.current = 0;
    lastDistanceCalloutMark.current = 0;
    hrAlertStateRef.current = createHrAlertState(Date.now());
    heartRateRef.current.reset();
    if (settingsRef.current.hrRecordEnabled) heartRateRef.current.start().then(() => {
      if (heartRateRef.current.getDeviceName() == null) return;
      trackHr('hr_workout_started', { connected_at_start: getHrConnection() === 'connected' });
    });

    // Mark first interval start for split tracking
    intervalStartElapsedRef.current = 0;
    markIntervalStart();

    // Start silent background loop and Live Activity
    startBackgroundLoop();
    startLiveActivity(buildLAProps(next, false), workout.id);
    lastLAUpdate.current = Date.now();
    lastLAIndex.current = 0;

    // Detect whether the user changed the workout configuration before starting
    const configurationChanged = JSON.stringify({
      blocks: workout.blocks,
      targetDistanceMeters: workout.targetDistanceMeters,
    }) !== initialWorkoutSnapshot.current;

    const workoutContext = buildWorkoutContext(workout, settingsRef.current, sessionMeta);
    const journey = journeyProps();
    const standardizedProps = buildWorkoutStartedProps(
      workout, settingsRef.current, sessionMeta,
      {
        configurationChanged,
        timeToStartMs: journey.time_to_start_ms as number ?? 0,
        workoutSessionId: workoutSessionIdRef.current,
      },
    );
    const engagement = buildEngagementProps(sessionMeta, sessionMeta as TempWorkoutMeta | undefined);
    const startProps = {
      ...standardizedProps,
      ...engagement,
      interval_count: next.intervals.length,
      total_duration_seconds: estimatedPlannedSeconds(next.intervals),
      gps_enabled: needsGpsNow,
      settings: settingsRef.current,
      template_id: sessionMeta?.templateId,
      plan_workout_id: sessionMeta?.planWorkoutId,
      preparation_id: sessionMeta?.preparationId ?? null,
    };
    Promise.all([getPowerSnapshot(), runHistoryRef.current!]).then(([power, history]) => {
      batteryAtStartRef.current = power.batteryLevel;
      track('workout_started', {
        ...startProps,
        ...history,
        ...journey,
        ...myWorkoutsStartProps(),
        battery_level: power.batteryLevel,
        charging: power.charging,
        low_power_mode: power.lowPowerMode,
      });
    });
    takeRestartContext(workout.name, workoutContext, settingsRef.current).then((restart) => {
      if (restart) {
        track('workout_restarted', {
          workout_id: workout.id,
          workout_name: workout.name,
          workout_session_id: workoutSessionIdRef.current,
          ...workoutContext,
          ...restart,
        });
      }
    });
    persistSession();
  }, [buildLAProps, markIntervalStart, persistSession, sessionMeta]);

  const pause = useCallback(() => {
    lastRunningTickAtRef.current = 0;
    const next = pauseWorkout(engineRef.current);
    engineRef.current = next;
    setEngine(next);
    if (next.phase === 'paused') {
      pausedAtRef.current = Date.now();
      pauseCountRef.current += 1;
      paceTrackerRef.current.pause();
      heartRateRef.current.pause();
      hrAlertStateRef.current = suspendHrAlertState(hrAlertStateRef.current);
    }

    // Update Live Activity to show paused state
    updateLiveActivity(buildLAProps(next, true));
  }, [buildLAProps]);

  const resume_ = useCallback(() => {
    const next = resumeWorkout(engineRef.current);
    engineRef.current = next;
    setEngine(next);
    if (pausedAtRef.current != null) {
      pausedMsRef.current += Date.now() - pausedAtRef.current;
      pausedAtRef.current = null;
    }
    paceTrackerRef.current.resume();
    heartRateRef.current.resume();
    hrAlertStateRef.current = resumeHrAlertState(hrAlertStateRef.current, Date.now());

    // Update Live Activity with new timing
    updateLiveActivity(buildLAProps(next, false));
    lastLAUpdate.current = Date.now();
  }, [buildLAProps]);

  const skip_ = useCallback(() => {
    const skippedInterval = currentInterval(engineRef.current);

    // Capture split for the interval being skipped
    captureSplit(engineRef.current);

    // If we're in the free-run continuation, skipping means finish the activity
    if (isInFreeRunContinuation(engineRef.current)) {
      const elapsed = workoutElapsedAt(Date.now());
      const next = { ...finishWorkout(engineRef.current), totalElapsedMs: elapsed };
      engineRef.current = next;
      setEngine(next);
      playCue('workoutComplete', settingsRef.current.audioCueMode, {});
      if (settingsRef.current.hapticEnabled) hapticWorkoutComplete();
      stopBackgroundLoop();
      endLiveActivity();
      stopSensors();
      const { qualifies } = classifyAndTrackEnd('skip', next.totalElapsedMs, true);
      const eid = saveHistoryEntry(next.totalElapsedMs, qualifies);
      if (qualifies) {
        if (eid) triggerCompletionNotification(eid, next.totalElapsedMs);
        setRunCompleted(true);
      }
      return;
    }

    // Open-ended intervals end only by explicit user action. Skipping one
    // is semantically "I'm done" — not "advance to the next thing" — so
    // it must never trigger continuation. Only automatic completion of a
    // timed or distance segment does.
    const skippedWasOpenEnded = !!skippedInterval?.openEnded;

    let next = skipInterval(engineRef.current);
    // Correct totalElapsedMs to exclude paused time
    if (next.phase === 'finished') {
      next = { ...next, totalElapsedMs: workoutElapsedAt(Date.now()) };
    }
    if (next.phase !== 'finished') {
      engineRef.current = next;
      setEngine(next);
      if (!skippedWasOpenEnded) skipCountRef.current += 1;
      firedWarnings.current.clear();
      firedCountdowns.current.clear();
      markIntervalStart();
      const skipCueCtx = buildVerboseCueContext(next, 'intervalStart', settingsRef.current);
      playCue('intervalStart', settingsRef.current.audioCueMode, skipCueCtx);
      if (settingsRef.current.hapticEnabled) hapticIntervalChange();

      // Update Live Activity immediately on skip
      updateLiveActivity(buildLAProps(next, false));
      lastLAUpdate.current = Date.now();
      lastLAIndex.current = next.currentIndex;
    } else if (!structuredWorkoutDone.current && !skippedWasOpenEnded && allowsActivityContinuation(plannedClassification)) {
      // Last planned timed/distance interval was skipped — continue as free run.
      // Open-ended intervals are excluded: the user explicitly finished their run.
      structuredWorkoutDone.current = true;
      const continued = continueActivity(next, plannedClassification);
      engineRef.current = continued;
      setEngine(continued);
      markIntervalStart();
      playCue('workoutCompleteContinue', settingsRef.current.audioCueMode, { completionContinueText: completionContinueText(plannedClassification) });
      if (settingsRef.current.hapticEnabled) hapticWorkoutComplete();
      firedWarnings.current.clear();
      firedCountdowns.current.clear();
      updateLiveActivity(buildLAProps(continued, false));
      lastLAUpdate.current = Date.now();
      lastLAIndex.current = continued.currentIndex;
    } else {
      // Either already past continuation, or the skipped interval was open-ended.
      // Finish the activity directly.
      engineRef.current = next;
      setEngine(next);
      playCue('workoutComplete', settingsRef.current.audioCueMode, {});
      if (settingsRef.current.hapticEnabled) hapticWorkoutComplete();
      stopBackgroundLoop();
      endLiveActivity();
      stopSensors();
      const { qualifies } = classifyAndTrackEnd('skip', next.totalElapsedMs, true);
      const eid = saveHistoryEntry(next.totalElapsedMs, qualifies);
      if (qualifies) {
        if (eid) triggerCompletionNotification(eid, next.totalElapsedMs);
        setRunCompleted(true);
      }
    }
  }, [workout.id, workout.name, buildLAProps, captureSplit, markIntervalStart, saveHistoryEntry, triggerCompletionNotification, classifyAndTrackEnd, workoutElapsedAt]);

  const stop_ = useCallback(() => {
    // Capture split for the interval in progress when stopped
    captureSplit(engineRef.current);

    const wasInFreeRun = isInFreeRunContinuation(engineRef.current) || structuredWorkoutDone.current;

    // Correct totalElapsedMs to exclude paused time
    const next = { ...stopWorkout(engineRef.current), totalElapsedMs: workoutElapsedAt(Date.now()) };
    engineRef.current = next;
    setEngine(next);
    stopBackgroundLoop();
    endLiveActivity();
    stopSensors();

    if (next.totalElapsedMs > 0) {
      const structuredComplete =
        wasInFreeRun || onlyCooldownRemains(next.intervals, next.currentIndex);
      const { qualifies } = classifyAndTrackEnd('stop', next.totalElapsedMs, structuredComplete);
      const eid = saveHistoryEntry(next.totalElapsedMs, qualifies);
      if (qualifies) {
        setRunCompleted(true);
        if (eid) triggerCompletionNotification(eid, next.totalElapsedMs);
      }
      if (!qualifies) {
        rememberFalseStart({
          stoppedAt: Date.now(),
          elapsedMs: next.totalElapsedMs,
          ended: 'stopped',
          workoutName: workout.name,
          workoutContext: buildWorkoutContext(workout, settingsRef.current, sessionMetaRef.current),
          settings: settingsRef.current,
          workoutSessionId: workoutSessionIdRef.current,
        });
      }
    } else {
      clearActiveSession();
    }
  }, [workout, captureSplit, saveHistoryEntry, triggerCompletionNotification, classifyAndTrackEnd, workoutElapsedAt]);

  const discard = useCallback(() => {
    const s = engineRef.current;
    const elapsedMs =
      s.startedAt > 0
        ? Math.max(0, (pausedAtRef.current ?? Date.now()) - s.startedAt - pausedMsRef.current)
        : 0;
    stopBackgroundLoop();
    endLiveActivity();
    stopSensors();

    classifyAndTrackEnd('discard', elapsedMs, false, {
      interval_index: s.currentIndex,
      was_paused: s.phase === 'paused',
    });
    rememberFalseStart({
      stoppedAt: Date.now(),
      elapsedMs,
      ended: 'discarded',
      workoutName: workout.name,
      workoutContext: buildWorkoutContext(workout, settingsRef.current, sessionMetaRef.current),
      settings: settingsRef.current,
      workoutSessionId: workoutSessionIdRef.current,
    });

    const fresh = createEngineState(workout);
    engineRef.current = fresh;
    setEngine(fresh);
    clearActiveSession();
  }, [workout, classifyAndTrackEnd]);

  const noteSettingsOpened = useCallback(() => {
    settingsOpenedCountRef.current += 1;
  }, []);

  // ── Mid-workout editing state ──────────────────────────────────────

  const [audioMute, setAudioMuteState] = useState<AudioMuteOverride>(DEFAULT_AUDIO_MUTE);
  const audioMuteRef = useRef(audioMute);
  audioMuteRef.current = audioMute;
  const [hasBeenEdited, setHasBeenEdited] = useState(false);
  const hasBeenEditedRef = useRef(false);

  // Check timed mute expiry in the tick loop
  const prevMuteRef = useRef(audioMute);
  if (audioMute.allMuted && audioMute.expiresAt != null) {
    const checked = checkMuteExpiry(audioMute);
    if (checked !== audioMute && prevMuteRef.current === audioMute) {
      prevMuteRef.current = checked;
      // Schedule the state update outside of render
      setTimeout(() => setAudioMuteState(checked), 0);
    }
  }

  const handleSetAudioMute = useCallback((duration: MuteDuration) => {
    const mute = createMuteOverride(duration);
    audioMuteRef.current = mute;
    setAudioMuteState(mute);
    track('mid_run_mute_set', { mute_type: duration.type, minutes: duration.type === 'minutes' ? duration.minutes : null });
  }, []);

  const handleClearAudioMute = useCallback(() => {
    const cleared = clearMuteOverride();
    audioMuteRef.current = cleared;
    setAudioMuteState(cleared);
  }, []);

  const handleToggleCategoryMute = useCallback((
    category: keyof AudioMuteOverride['categoryMutes'],
    muted: boolean,
  ) => {
    const next = engineToggleCategoryMute(audioMuteRef.current, category, muted);
    audioMuteRef.current = next;
    setAudioMuteState(next);
    track('mid_run_category_mute', { category, muted });
  }, []);

  // Clear segment mute on interval transitions (called from the tick loop)
  const clearSegmentMuteIfNeeded = useCallback(() => {
    const mute = audioMuteRef.current;
    const cleared = clearSegmentMute(mute);
    if (cleared !== mute) {
      audioMuteRef.current = cleared;
      setAudioMuteState(cleared);
    }
  }, []);

  const handleExtendCurrentSegment = useCallback((deltaSeconds: number): boolean => {
    const result = engineExtendSegment(engineRef.current, deltaSeconds);
    if (!result) return false;
    engineRef.current = result;
    setEngine(result);
    hasBeenEditedRef.current = true; setHasBeenEdited(true);
    track('mid_run_extend_segment', { delta_seconds: deltaSeconds });
    return true;
  }, []);

  const handleUpdateSegmentTargets = useCallback((intervalIndex: number, update: SegmentTargetUpdate): boolean => {
    const result = engineUpdateTargets(engineRef.current, intervalIndex, update);
    if (!result) return false;
    engineRef.current = result;
    setEngine(result);
    hasBeenEditedRef.current = true; setHasBeenEdited(true);
    track('mid_run_update_targets', { interval_index: intervalIndex });
    return true;
  }, []);

  const handleUpdateMatchingUpcoming = useCallback((segmentType: string, update: SegmentTargetUpdate) => {
    const result = updateMatchingUpcomingTargets(engineRef.current, segmentType, update);
    engineRef.current = result;
    setEngine(result);
    hasBeenEditedRef.current = true; setHasBeenEdited(true);
    track('mid_run_update_matching', { segment_type: segmentType });
  }, []);

  const handleDeleteUpcoming = useCallback((intervalIndex: number): boolean => {
    const result = deleteUpcomingSegment(engineRef.current, intervalIndex);
    if (!result) return false;
    engineRef.current = result;
    setEngine(result);
    hasBeenEditedRef.current = true; setHasBeenEdited(true);
    track('mid_run_delete_segment', { interval_index: intervalIndex });
    return true;
  }, []);

  const handleReorderUpcoming = useCallback((fromIndex: number, toIndex: number): boolean => {
    const result = reorderUpcomingSegment(engineRef.current, fromIndex, toIndex);
    if (!result) return false;
    engineRef.current = result;
    setEngine(result);
    hasBeenEditedRef.current = true; setHasBeenEdited(true);
    return true;
  }, []);

  const handleDuplicateSegment = useCallback((intervalIndex: number): boolean => {
    const result = engineDuplicateSegment(engineRef.current, intervalIndex);
    if (!result) return false;
    engineRef.current = result;
    setEngine(result);
    hasBeenEditedRef.current = true; setHasBeenEdited(true);
    track('mid_run_duplicate_segment', { interval_index: intervalIndex });
    return true;
  }, []);

  const handleAppendSegment = useCallback((interval: Omit<FlatInterval, 'index'>) => {
    const result = engineAppendSegment(engineRef.current, interval);
    engineRef.current = result;
    setEngine(result);
    hasBeenEditedRef.current = true; setHasBeenEdited(true);
    track('mid_run_append_segment', { label: interval.label });
  }, []);

  const handleReplaceUpcoming = useCallback((intervals: FlatInterval[]): boolean => {
    if (engineRef.current.phase !== 'paused') return false;
    const result = replaceUpcomingSegments(engineRef.current, intervals);
    engineRef.current = result;
    setEngine(result);
    hasBeenEditedRef.current = true; setHasBeenEdited(true);
    track('mid_run_replace_upcoming', { new_count: intervals.length });
    return true;
  }, []);

  // Derived display values
  const ci = currentInterval(engine);
  const ni = nextInterval(engine);

  // Distance tracking derivations
  const ciIsDistance = !!(ci && isDistanceInterval(ci));
  const intervalDistRemaining = ciIsDistance
    ? Math.max(0, ci!.distanceMeters! - (paceTracker.paceState.totalDistanceMeters - intervalStartDistanceRef.current))
    : null;
  const intervalDistProgress = ciIsDistance && ci!.distanceMeters! > 0
    ? Math.min(1, Math.max(0, (paceTracker.paceState.totalDistanceMeters - intervalStartDistanceRef.current) / ci!.distanceMeters!))
    : 0;
  const ciIntervalMs = ci && isUntimedInterval(ci) ? DISTANCE_INTERVAL_MAX_MS : (ci?.durationSeconds ?? 0) * 1000;
  const inProgress = engine.phase === 'running' || engine.phase === 'paused';
  const intervalElapsedMs = inProgress ? ciIntervalMs - remainingMs(engine) : 0;
  const wkTargetDist = workout.targetDistanceMeters ?? null;
  const wkDistRemaining = wkTargetDist
    ? Math.max(0, wkTargetDist - paceTracker.paceState.totalDistanceMeters)
    : null;

  return {
    state: engine,
    remaining: remainingSeconds(engine),
    remainingMillis: remainingMs(engine),
    progress: ciIsDistance ? intervalDistProgress : intervalProgress(engine),
    totalRemaining: totalRemainingSeconds(engine),
    elapsedSeconds:
      engine.startedAt > 0
        ? Math.max(
            0,
            Math.floor(
              ((pausedAtRef.current ?? Date.now()) - engine.startedAt - pausedMsRef.current) / 1000,
            ),
          )
        : 0,
    currentLabel: ci?.label || '',
    currentType: ci?.type || 'easy',
    nextLabel: ni?.label || null,
    intervalNumber: (() => {
      const planned = plannedIntervalCount(engine);
      if (planned === 0) return '';
      if (isInFreeRunContinuation(engine)) {
        return activityType === 'indoor_cycling' ? 'Open ride' : 'Free Run';
      }
      return `${engine.currentIndex + 1} / ${planned}`;
    })(),

    // Pace tracking
    paceState: paceTracker.paceState,
    isPaceTracking: paceTracker.isTracking,

    heartRate: heartRate.deviceName != null
      ? { bpm: heartRate.currentBpm, connection: heartRate.connection }
      : null,

    completedEntryId,
    workoutSessionId: workoutSessionIdRef.current,
    waitForHistorySave,
    completedRoute,
    completedSplits,
    completedHeartRate,
    runCompleted,

    // Distance tracking
    isDistanceInterval: ciIsDistance,
    intervalDistanceRemaining: intervalDistRemaining,
    intervalDistanceProgress: intervalDistProgress,
    workoutDistanceTarget: wkTargetDist,
    workoutDistanceRemaining: wkDistRemaining,

    isOpenEnded: !!ci?.openEnded,
    intervalElapsedSeconds: Math.max(0, Math.floor(intervalElapsedMs / 1000)),
    isInFreeRun: isInFreeRunContinuation(engine),
    plannedCount: plannedIntervalCount(engine),

    activityType,
    workoutClassification: plannedClassification,
    capabilities,
    nextActivityType: ni ? activityForInterval(ni, workout) : null,
    roundLabel: ci && ci.blockHasCustomNames && ci.totalSets > 1 ? `Round ${ci.setNumber} of ${ci.totalSets}` : null,
    upNextLabel: ni
      ? `${ni.label}${
          ni.openEnded
            ? ''
            : ni.durationSeconds > 0
              ? ` · ${ni.durationSeconds < 60 ? `${Math.round(ni.durationSeconds)} sec` : formatTime(ni.durationSeconds)}`
              : ''
        }`
      : null,

    start,
    pause,
    resume: resume_,
    skip: skip_,
    stop: stop_,
    discard,
    noteSettingsOpened,

    // Mid-workout editing
    audioMute,
    setAudioMute: handleSetAudioMute,
    clearAudioMute: handleClearAudioMute,
    toggleCategoryMute: handleToggleCategoryMute,
    extendCurrentSegment: handleExtendCurrentSegment,
    updateSegmentTargets: handleUpdateSegmentTargets,
    updateMatchingUpcoming: handleUpdateMatchingUpcoming,
    deleteUpcoming: handleDeleteUpcoming,
    reorderUpcoming: handleReorderUpcoming,
    duplicateSegment: handleDuplicateSegment,
    appendSegment: handleAppendSegment,
    replaceUpcoming: handleReplaceUpcoming,
    hasBeenEdited,
  };
}
