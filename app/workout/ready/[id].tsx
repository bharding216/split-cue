/**
 * Pre-workout readiness screen.
 *
 * Shows the selected workout and live sensor status. Opening this screen
 * does not start the timer, record metrics, or write history. The workout
 * begins only after the countdown completes.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  AppState,
  ActivityIndicator,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter, useSegments } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors, Spacing, FontSize, BorderRadius, MaxFontScale } from '../../../src/constants/theme';
import { hapticCountdown, hapticSuccess, hapticTap } from '../../../src/audio/haptics';
import { playCue } from '../../../src/audio/audioManager';
import { prepareWorkoutAudio } from '../../../src/audio/prepareVoice';
import { track } from '../../../src/analytics/track';
import { preWorkoutEventProps } from '../../../src/analytics/preWorkoutTracking';
import { resolvePreparationId } from '../../../src/analytics/workoutLifecycle';
import { getTempWorkout, getTempWorkoutMeta, setTempWorkout } from '../../../src/workout/tempWorkoutCache';
import { loadWorkouts, saveSettings } from '../../../src/workout/workoutStorage';
import { loadSettingsForWorkout } from '../../../src/workout/workoutSettings';
import { workoutNeedsGps } from '../../../src/workout/workoutNeedsGps';
import {
  editWorkoutDestination,
  preWorkoutOverview,
} from '../../../src/workout/preWorkoutModel';
import {
  countdownTickAt,
  createStartGate,
  type CountdownTick,
} from '../../../src/workout/workoutCountdown';
import { activeWorkoutHref } from '../../../src/workout/workoutLaunch';
import type { AppSettings, WorkoutDefinition } from '../../../src/workout/workoutTypes';
import { DEFAULT_SETTINGS } from '../../../src/workout/workoutTypes';
import type { SessionMeta } from '../../../src/hooks/useWorkoutRunner';
import { useGpsReadiness } from '../../../src/hooks/useGpsReadiness';
import { useWorkoutReadiness } from '../../../src/hooks/useWorkoutReadiness';
import { PreWorkoutCountdown } from '../../../src/components/PreWorkoutCountdown';
import { ReadinessIssueCard } from '../../../src/components/ReadinessIssueCard';
import { ReadinessStatusList } from '../../../src/components/ReadinessStatusList';
import { useUnits } from '../../../src/hooks/useUnits';
import { evaluateWorkoutReadiness, unacknowledgedIssues } from '../../../src/readiness/evaluateWorkoutReadiness';
import { resolveReadinessAction } from '../../../src/readiness/resolveReadinessAction';
import {
  resetReadinessTracking,
  trackReadinessFixTapped,
  trackReadinessIssueResolved,
  trackReadinessIssueShown,
  trackReadinessStartAnyway,
  trackReadinessStartBlocked,
} from '../../../src/readiness/readinessTracking';
import { gpsTrackingExpected, heartRateIsRelevant } from '../../../src/readiness/workoutRequirements';
import type { ReadinessIssue } from '../../../src/readiness/types';
import { settingsHref } from '../../../src/navigation/settingsRoutes';
import { resolveActivityType } from '../../../src/workout/activityType';
import { libraryWorkoutTypeLabel } from '../../../src/workout/libraryWorkoutDisplay';

export default function PreWorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const unit = useUnits();
  const [workout, setWorkout] = useState<WorkoutDefinition | null>(null);
  const [sessionMeta, setSessionMeta] = useState<SessionMeta | undefined>();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [missing, setMissing] = useState(false);
  const viewedTracked = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const apply = async (next: WorkoutDefinition, meta?: SessionMeta) => {
      if (cancelled) return;
      const preparationId = resolvePreparationId(
        meta?.preparationId ?? (id ? getTempWorkoutMeta(id)?.preparationId : undefined),
      );
      const nextMeta: SessionMeta = { ...(meta ?? {}), preparationId };
      setWorkout(next);
      setSessionMeta(nextMeta);
      setTempWorkout(next, nextMeta);
      const loaded = await loadSettingsForWorkout(next);
      if (cancelled) return;
      setSettings(loaded);
      setSettingsLoaded(true);
      prepareWorkoutAudio(next, loaded);
      if (viewedTracked.current) return;
      viewedTracked.current = true;
      track('pre_workout_viewed', preWorkoutEventProps(next, nextMeta));
    };

    const cached = id ? getTempWorkout(id) : undefined;
    if (cached) {
      apply(cached, getTempWorkoutMeta(id!) as SessionMeta | undefined);
      return () => {
        cancelled = true;
      };
    }

    loadWorkouts().then((workouts) => {
      const found = workouts.find((item) => item.id === id);
      if (!found) {
        if (!cancelled) setMissing(true);
        return;
      }
      apply(found, {
        source: 'saved_template',
        templateId: found.id,
        templateCreatedAt: found.createdAt,
      });
    });

    return () => {
      cancelled = true;
    };
  }, [id]);

  useEffect(() => {
    if (missing) router.replace('/');
  }, [missing, router]);

  if (!workout || !settingsLoaded) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={Colors.primary} size="large" />
      </View>
    );
  }

  return (
    <PreWorkoutReady
      workout={workout}
      sessionMeta={sessionMeta}
      settings={settings}
      onSettingsChange={setSettings}
      unit={unit}
      insetsTop={insets.top}
      insetsBottom={insets.bottom}
    />
  );
}

function PreWorkoutReady({
  workout,
  sessionMeta,
  settings,
  onSettingsChange,
  unit,
  insetsTop,
  insetsBottom,
}: {
  workout: WorkoutDefinition;
  sessionMeta?: SessionMeta;
  settings: AppSettings;
  onSettingsChange: (settings: AppSettings) => void;
  unit: ReturnType<typeof useUnits>;
  insetsTop: number;
  insetsBottom: number;
}) {
  const router = useRouter();
  const segments = useSegments();
  const { readiness, capabilities, refresh } = useWorkoutReadiness(workout, settings);
  const needsGps = workoutNeedsGps(workout, settings);
  const gpsGranted = capabilities.location.foreground === 'granted';
  const gps = useGpsReadiness(needsGps && gpsGranted);
  const overview = useMemo(() => preWorkoutOverview(workout, unit), [workout, unit]);
  const eventProps = useMemo(
    () => preWorkoutEventProps(workout, sessionMeta),
    [workout, sessionMeta],
  );
  const analyticsCtx = useMemo(
    () => ({
      workoutType: libraryWorkoutTypeLabel(workout),
      activityType: resolveActivityType(workout.activityType),
      entryPoint: sessionMeta?.source ?? 'pre_workout',
    }),
    [sessionMeta?.source, workout],
  );

  const [acknowledgedIds, setAcknowledgedIds] = useState<Set<string>>(new Set());
  const previousIssueIds = useRef<Set<string>>(new Set());

  const visibleIssues = useMemo(
    () => unacknowledgedIssues(readiness.issues, acknowledgedIds),
    [acknowledgedIds, readiness.issues],
  );
  const blockingIssue = visibleIssues.find((issue) => issue.severity === 'blocking') ?? null;
  const warningIssues = visibleIssues.filter((issue) => issue.severity === 'warning');
  const hasWarnings = readiness.issues.some((issue) => issue.severity === 'warning');

  const healthyItems = useMemo(() => {
    const items: { key: string; label: string }[] = [];
    const locationIssue = readiness.issues.some((issue) => issue.category === 'location');
    if (gpsTrackingExpected(workout, settings) && readiness.status !== 'checking' && !locationIssue) {
      items.push({ key: 'gps', label: 'GPS ready' });
    }
    if (
      heartRateIsRelevant(workout, settings) &&
      capabilities.heartRate.connection === 'connected' &&
      !capabilities.heartRate.noReadings
    ) {
      items.push({ key: 'hr', label: 'Heart rate connected' });
    }
    if (settings.audioCueMode !== 'silent') {
      items.push({ key: 'audio', label: 'Audio cues enabled' });
    } else {
      items.push({ key: 'audio', label: 'Silent mode' });
    }
    return items;
  }, [capabilities.heartRate.connection, capabilities.heartRate.noReadings, readiness.issues, readiness.status, settings, workout]);

  const startedRef = useRef(false);
  const dismissedRef = useRef(false);
  const gateRef = useRef(createStartGate());
  const countdownStartedAt = useRef(0);
  const countdownTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [tick, setTick] = useState<CountdownTick | null>(null);
  const focusedRef = useRef(true);
  const lastTickRef = useRef<CountdownTick | null>(null);

  useEffect(() => {
    resetReadinessTracking();
  }, [workout.id]);

  useEffect(() => {
    const current = new Set(readiness.issues.map((issue) => issue.id));
    for (const issue of readiness.issues) {
      trackReadinessIssueShown(issue, analyticsCtx);
    }
    for (const previous of previousIssueIds.current) {
      if (!current.has(previous)) {
        const resolved = readiness.issues.find((issue) => issue.id === previous);
        trackReadinessIssueResolved(previous, resolved?.severity ?? 'warning', analyticsCtx);
      }
    }
    previousIssueIds.current = current;
    setAcknowledgedIds((prev) => {
      const next = new Set([...prev].filter((id) => current.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [analyticsCtx, readiness.issues]);

  const stopCountdownTimer = useCallback(() => {
    if (countdownTimer.current) {
      clearInterval(countdownTimer.current);
      countdownTimer.current = null;
    }
  }, []);

  const cancelCountdown = useCallback((reason: 'user' | 'background' | 'navigate' | 'readiness') => {
    if (startedRef.current) return;
    if (tick == null) {
      if (gateRef.current.locked) gateRef.current.release();
      return;
    }
    stopCountdownTimer();
    setTick(null);
    lastTickRef.current = null;
    gateRef.current.release();
    track('countdown_cancelled', { ...eventProps, reason });
  }, [eventProps, stopCountdownTimer, tick]);

  const beginWorkout = useCallback(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    stopCountdownTimer();
    gps.stop();
    setTempWorkout(workout, sessionMeta ?? {});
    router.replace(activeWorkoutHref(workout.id) as any);
  }, [gps, router, sessionMeta, stopCountdownTimer, workout]);

  const onCountdownTick = useCallback((next: CountdownTick) => {
    if (next === lastTickRef.current) return;
    lastTickRef.current = next;
    if (next === 'done') {
      beginWorkout();
      return;
    }
    setTick(next);
    if (settings.hapticEnabled) {
      if (next === 'go') hapticSuccess();
      else hapticCountdown();
    }
    if (next !== 'go' && settings.audioCueMode !== 'silent') {
      playCue('countdown', settings.audioCueMode === 'voice' ? 'beeps' : settings.audioCueMode);
    }
  }, [beginWorkout, settings.audioCueMode, settings.hapticEnabled]);

  const startCountdown = useCallback(() => {
    hapticTap();
    track('countdown_started', eventProps);
    countdownStartedAt.current = Date.now();
    lastTickRef.current = null;
    onCountdownTick(3);
    stopCountdownTimer();
    countdownTimer.current = setInterval(() => {
      if (!focusedRef.current || startedRef.current) return;
      onCountdownTick(countdownTickAt(Date.now() - countdownStartedAt.current));
    }, 50);
  }, [eventProps, onCountdownTick, stopCountdownTimer]);

  const handleIssueAction = useCallback(async (issue: ReadinessIssue) => {
    if (!issue.actionType) return;
    trackReadinessFixTapped(issue, issue.actionType, analyticsCtx);
    await resolveReadinessAction(issue.actionType, {
      enableGpsTracking: async () => {
        const next = { ...settings, paceTrackingEnabled: true };
        onSettingsChange(next);
        await saveSettings(next);
      },
      editWorkout: () => {
        setTempWorkout(workout, sessionMeta ?? {});
        dismissedRef.current = true;
        router.replace(editWorkoutDestination(workout, sessionMeta?.source) as any);
      },
      openHeartRate: () => {
        router.push(settingsHref(segments, '/settings/heart-rate') as any);
      },
    });
    await refresh();
  }, [analyticsCtx, onSettingsChange, refresh, router, segments, sessionMeta, settings, workout]);

  const handleStart = useCallback(async () => {
    if (startedRef.current || !gateRef.current.tryAcquire()) return;
    const latestCaps = await refresh();
    const latest = evaluateWorkoutReadiness({
      workout,
      settings,
      capabilities: latestCaps,
    });
    track('workout_start_requested', {
      ...eventProps,
      readiness_status: latest.status,
      audio_guidance: settings.audioCueMode !== 'silent',
    });
    if (!focusedRef.current || startedRef.current) {
      gateRef.current.release();
      return;
    }
    if (latest.status === 'checking') {
      gateRef.current.release();
      return;
    }
    const blocking = latest.issues.find((issue) => issue.severity === 'blocking');
    if (blocking) {
      trackReadinessStartBlocked(blocking, analyticsCtx);
      gateRef.current.release();
      return;
    }
    const pendingWarnings = unacknowledgedIssues(latest.issues, acknowledgedIds)
      .filter((issue) => issue.severity === 'warning');
    if (pendingWarnings.length > 0) {
      const ids = pendingWarnings.map((issue) => issue.id);
      setAcknowledgedIds((prev) => new Set([...prev, ...ids]));
      trackReadinessStartAnyway(ids, analyticsCtx);
    }
    startCountdown();
  }, [acknowledgedIds, analyticsCtx, capabilities, eventProps, refresh, settings, startCountdown, workout]);

  const handleDismiss = useCallback(() => {
    if (startedRef.current) return;
    if (tick != null) {
      cancelCountdown('user');
      return;
    }
    dismissedRef.current = true;
    track('pre_workout_dismissed', eventProps);
    router.back();
  }, [cancelCountdown, eventProps, router, tick]);

  const handleEdit = useCallback(() => {
    if (gateRef.current.locked || startedRef.current) return;
    hapticTap();
    setTempWorkout(workout, sessionMeta ?? {});
    dismissedRef.current = true;
    const destination = editWorkoutDestination(workout, sessionMeta?.source);
    router.replace(destination as any);
  }, [router, sessionMeta, workout]);

  useFocusEffect(
    useCallback(() => {
      focusedRef.current = true;
      refresh().catch(() => {});
      return () => {
        focusedRef.current = false;
        if (!startedRef.current && gateRef.current.locked) {
          cancelCountdown('navigate');
        }
      };
    }, [cancelCountdown, refresh]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background' && gateRef.current.locked && !startedRef.current) {
        cancelCountdown('background');
      }
      if (next === 'active') refresh().catch(() => {});
    });
    return () => sub.remove();
  }, [cancelCountdown, refresh]);

  useEffect(() => {
    if (tick == null || startedRef.current) return;
    if (readiness.status === 'blocked') cancelCountdown('readiness');
  }, [cancelCountdown, readiness.status, tick]);

  useEffect(() => {
    return () => {
      stopCountdownTimer();
      if (!startedRef.current && !dismissedRef.current) {
        track('pre_workout_dismissed', { ...eventProps, reason: 'unmount' });
      }
    };
  }, [eventProps, stopCountdownTimer]);

  const startDisabled = readiness.status === 'checking' || !!blockingIssue;
  const startLabel = blockingIssue
    ? blockingIssue.actionLabel ?? 'Resolve before starting'
    : hasWarnings
      ? 'Start anyway'
      : 'Start workout';

  return (
    <>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: tick == null }} />
      <View style={[styles.container, { paddingTop: insetsTop + Spacing.sm, paddingBottom: insetsBottom + Spacing.md }]}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={handleDismiss}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={8}
          >
            <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.title} maxFontSizeMultiplier={MaxFontScale.display}>
            {overview.title}
          </Text>
          <View style={styles.backBtn} />
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.overview}>
            <View style={styles.iconWrap}>
              <Ionicons name={overview.icon as any} size={28} color={Colors.primary} />
            </View>
            <Text style={styles.workoutName} maxFontSizeMultiplier={MaxFontScale.display}>
              {overview.name}
            </Text>
            {overview.primaryTarget ? (
              <Text style={styles.primaryTarget}>{overview.primaryTarget}</Text>
            ) : null}
            <Text style={styles.summary}>{overview.summary}</Text>
          </View>

          {readiness.status !== 'checking' && visibleIssues.length === 0 ? (
            <ReadinessStatusList items={healthyItems} />
          ) : null}

          {visibleIssues.map((issue) => (
            <ReadinessIssueCard key={issue.id} issue={issue} onAction={handleIssueAction} />
          ))}
        </ScrollView>

        <View style={styles.footer}>
          <TouchableOpacity
            style={[styles.startBtn, startDisabled && styles.startBtnDisabled]}
            onPress={() => {
              if (blockingIssue) {
                handleIssueAction(blockingIssue).catch(() => {});
                return;
              }
              handleStart().catch(() => {});
            }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={startLabel}
            disabled={readiness.status === 'checking'}
          >
            <Text style={styles.startBtnText} maxFontSizeMultiplier={MaxFontScale.display}>
              {startLabel}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleEdit}
            style={styles.editBtn}
            accessibilityRole="button"
            accessibilityLabel="Edit workout"
          >
            <Text style={styles.editBtnText}>Edit workout</Text>
          </TouchableOpacity>
        </View>
      </View>

      {tick != null && tick !== 'done' && (
        <PreWorkoutCountdown tick={tick} onCancel={() => cancelCountdown('user')} />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
    paddingHorizontal: Spacing.lg,
  },
  loading: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.lg,
  },
  backBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    flex: 1,
    textAlign: 'center',
    color: Colors.textPrimary,
    fontSize: FontSize.lg,
    fontWeight: '700',
  },
  scroll: {
    paddingBottom: Spacing.lg,
    gap: Spacing.md,
  },
  overview: {
    alignItems: 'center',
    paddingVertical: Spacing.lg,
  },
  iconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  workoutName: {
    color: Colors.textPrimary,
    fontSize: FontSize.xl,
    fontWeight: '700',
    textAlign: 'center',
  },
  primaryTarget: {
    marginTop: Spacing.sm,
    color: Colors.primary,
    fontSize: FontSize.xxl,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  summary: {
    marginTop: Spacing.sm,
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    textAlign: 'center',
  },
  footer: {
    gap: Spacing.sm,
    paddingTop: Spacing.sm,
  },
  startBtn: {
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.lg,
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  startBtnDisabled: {
    opacity: 0.55,
  },
  startBtnText: {
    color: Colors.black,
    fontSize: FontSize.md,
    fontWeight: '800',
  },
  editBtn: {
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    minHeight: 44,
    justifyContent: 'center',
  },
  editBtnText: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
});
