/**
 * Pre-warms the GPS chipset on the workout setup screen before the user
 * presses Start, so the first fixes have Doppler speed sooner.
 *
 * This hook runs a separate `watchPositionAsync` subscription that is
 * independent of the pace tracker. It tracks only the latest fix quality
 * for a readiness indicator — no samples are credited to the odometer.
 *
 * Battery: uses `Accuracy.High` (not `BestForNavigation`) to warm the
 * chipset without the full 1 Hz drain. The subscription stops on unmount
 * or when `stop()` is called, whichever comes first.
 *
 * Usage:
 *   const gps = useGpsReadiness(needsGps && locationAccess === 'granted');
 *   // gps.status: 'off' | 'waiting' | 'acquiring' | 'ready'
 *   // gps.accuracy: latest fix accuracy in meters (null until first fix)
 *   // gps.hasSpeed: whether the chipset is reporting Doppler speed
 *   // gps.stop(): tear down the subscription early (called by workout start)
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Location from 'expo-location';

export type GpsReadinessStatus = 'off' | 'waiting' | 'acquiring' | 'ready';

export interface GpsReadiness {
  status: GpsReadinessStatus;
  /** Accuracy radius of the latest fix, in meters. Null before the first fix. */
  accuracy: number | null;
  /** Whether the chipset is reporting a valid Doppler speed (>= 0). */
  hasSpeed: boolean;
  /** Tear down the pre-warming subscription. Called when the workout starts. */
  stop: () => void;
  /** Milliseconds from watcher start to now (or to stop). 0 if never started. */
  acquireDurationMs: () => number;
}

/** A fix is considered "ready" when accuracy is this good and speed is available. */
const READY_ACCURACY_METERS = 20;
/** Minimum consecutive good fixes before declaring ready. */
const READY_FIX_COUNT = 2;

export function useGpsReadiness(enabled: boolean): GpsReadiness {
  const [status, setStatus] = useState<GpsReadinessStatus>('off');
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [hasSpeed, setHasSpeed] = useState(false);
  const subRef = useRef<Location.LocationSubscription | null>(null);
  const goodFixCountRef = useRef(0);
  const stoppedRef = useRef(false);

  const teardown = useCallback(() => {
    if (subRef.current) {
      subRef.current.remove();
      subRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    stoppedRef.current = true;
    teardown();
  }, [teardown]);

  /** Timestamp when the GPS watcher was first started, for acquisition duration. */
  const acquireStartRef = useRef(0);
  /** Timestamp when the first fix arrived, for first-fix latency. */
  const firstFixAtRef = useRef(0);

  useEffect(() => {
    if (!enabled) {
      setStatus('off');
      setAccuracy(null);
      setHasSpeed(false);
      goodFixCountRef.current = 0;
      acquireStartRef.current = 0;
      firstFixAtRef.current = 0;
      return;
    }

    // Reset stopped flag when re-enabled (e.g. permission granted after denied)
    stoppedRef.current = false;
    setStatus('waiting');

    let mounted = true;

    (async () => {
      if (stoppedRef.current || !mounted) return;

      setStatus('acquiring');
      acquireStartRef.current = Date.now();

      try {
        const sub = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            distanceInterval: 0,
            timeInterval: 2000,
          },
          (loc) => {
            if (!mounted || stoppedRef.current) return;
            if (firstFixAtRef.current === 0) firstFixAtRef.current = Date.now();
            const acc = loc.coords.accuracy ?? 999;
            const spd = loc.coords.speed;
            const speedValid = spd != null && spd >= 0;
            setAccuracy(acc);
            setHasSpeed(speedValid);

            if (acc <= READY_ACCURACY_METERS && speedValid) {
              goodFixCountRef.current += 1;
              if (goodFixCountRef.current >= READY_FIX_COUNT) {
                setStatus('ready');
              }
            } else {
              goodFixCountRef.current = 0;
              setStatus('acquiring');
            }
          },
        );
        if (!mounted || stoppedRef.current) {
          sub.remove();
          return;
        }
        subRef.current = sub;
      } catch {
        if (mounted) setStatus('off');
      }
    })();

    return () => {
      mounted = false;
      teardown();
    };
  }, [enabled, teardown]);

  // Pause the subscription when the app is backgrounded to save battery,
  // and resume when foregrounded.
  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active' && subRef.current) {
        subRef.current.remove();
        subRef.current = null;
      } else if (nextState === 'active' && !stoppedRef.current && !subRef.current) {
        // Re-acquire on foreground return
        goodFixCountRef.current = 0;
        setStatus('acquiring');
        Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            distanceInterval: 0,
            timeInterval: 2000,
          },
          (loc) => {
            if (stoppedRef.current) return;
            const acc = loc.coords.accuracy ?? 999;
            const spd = loc.coords.speed;
            const speedValid = spd != null && spd >= 0;
            setAccuracy(acc);
            setHasSpeed(speedValid);
            if (acc <= READY_ACCURACY_METERS && speedValid) {
              goodFixCountRef.current += 1;
              if (goodFixCountRef.current >= READY_FIX_COUNT) {
                setStatus('ready');
              }
            } else {
              goodFixCountRef.current = 0;
              setStatus('acquiring');
            }
          },
        ).then((s) => {
          if (stoppedRef.current) {
            s.remove();
          } else {
            subRef.current = s;
          }
        }).catch(() => {});
      }
    });
    return () => sub.remove();
  }, [enabled]);

  const acquireDurationMs = useCallback(() => {
    if (acquireStartRef.current === 0) return 0;
    return Date.now() - acquireStartRef.current;
  }, []);

  return { status, accuracy, hasSpeed, stop, acquireDurationMs };
}
