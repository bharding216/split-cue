/**
 * Controlled OTA update lifecycle.
 *
 * Checks for updates when the app foregrounds, downloads in the background,
 * and defers **both the download and the reload** until the user is not in
 * an active workout.
 *
 * Why defer downloads too?  Once an update bundle is written to disk the
 * native expo-updates module will load it on the next cold start.  If iOS
 * or Android kills the app for memory during a run and relaunches it in
 * the background, the new bundle loads — effectively applying an OTA update
 * mid-workout.  By deferring downloads we eliminate that window entirely.
 */

import { useEffect, useRef, useCallback } from 'react';
import { AppState } from 'react-native';
import * as Updates from 'expo-updates';
import { sessionFileExists } from '../workout/activeSession';

/**
 * Manages the check → download → deferred-reload lifecycle.
 *
 * @param safeToReload `false` while the user is on a `/workout/run` screen.
 *   The hook will wait for this flag to become `true` before checking for,
 *   downloading, or applying an update.
 */
export function useOtaUpdate({ safeToReload }: { safeToReload: boolean }): void {
  const updateReady = useRef(false);
  const updateAvailable = useRef(false);
  const checking = useRef(false);
  /** Always reflects the latest prop value so async callbacks can read it. */
  const safeRef = useRef(safeToReload);
  safeRef.current = safeToReload;

  const checkAndFetch = useCallback(async () => {
    if (checking.current) return;

    // ── Safety gate ──────────────────────────────────────────────────
    // Don't check or download while a workout is running.  The route-
    // based `safeToReload` flag is the primary signal; the on-disk
    // session file is a backup in case navigation state is stale.
    if (!safeRef.current) return;
    if (sessionFileExists()) return;

    checking.current = true;
    try {
      const result = await Updates.checkForUpdateAsync();
      if (!safeRef.current || sessionFileExists()) return;
      if (result.isAvailable) {
        updateAvailable.current = true;
        await Updates.fetchUpdateAsync();
        // Re-check safety after the potentially long download.
        if (!safeRef.current || sessionFileExists()) return;
        updateReady.current = true;
      }
    } catch {
      // Network errors, rate limits, dev builds — silently ignore.
    } finally {
      checking.current = false;
    }
  }, []);

  // Check on mount and whenever the app foregrounds.
  useEffect(() => {
    if (!Updates.isEnabled || __DEV__) return;

    let cancelled = false;
    const run = () => {
      if (!cancelled) checkAndFetch();
    };

    run();

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') run();
    });

    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, [checkAndFetch]);

  // When a workout ends and safeToReload flips to true:
  //  • If an update was already downloaded → reload immediately.
  //  • If we knew an update existed but couldn't download → try now.
  //  • Otherwise kick off a fresh check in case one arrived while we
  //    were blocked.
  useEffect(() => {
    if (!safeToReload) return;
    if (!Updates.isEnabled || __DEV__) return;

    if (updateReady.current) {
      updateReady.current = false;
      Updates.reloadAsync().catch(() => {});
      return;
    }

    if (updateAvailable.current) {
      // We found an update earlier but skipped the download because a
      // workout was active.  Fetch it now.
      checkAndFetch();
      return;
    }

    // Catch updates published while the workout was in progress.
    checkAndFetch();
  }, [safeToReload, checkAndFetch]);
}
