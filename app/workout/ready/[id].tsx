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
  Linking,
  ActivityIndicator,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors, Spacing, FontSize, BorderRadius, MaxFontScale } from '../../../src/constants/theme';
import { hapticCountdown, hapticSuccess, hapticTap } from '../../../src/audio/haptics';
import { playCue } from '../../../src/audio/audioManager';
import { prepareWorkoutAudio } from '../../../src/audio/prepareVoice';
import { track } from '../../../src/analytics/track';
import { preWorkoutEventProps } from '../../../src/analytics/preWorkoutTracking';
import { getTempWorkout, getTempWorkoutMeta, setTempWorkout } from '../../../src/workout/tempWorkoutCache';
import { loadWorkouts } from '../../../src/workout/workoutStorage';
import { loadSettingsForWorkout } from '../../../src/workout/workoutSettings';
import { workoutNeedsGps } from '../../../src/workout/workoutNeedsGps';
import {
  audioReadinessView,
  editWorkoutDestination,
  gpsReadinessView,
  heartRateReadinessView,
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
import { useLocationAccess } from '../../../src/hooks/useLocationAccess';
import { useGpsReadiness } from '../../../src/hooks/useGpsReadiness';
import { useHeartRateMonitor } from '../../../src/hooks/useHeartRateMonitor';
import { PreRunLocationCard, BackgroundLocationCard } from '../../../src/components/LocationPermissionCards';
import { PreWorkoutCountdown } from '../../../src/components/PreWorkoutCountdown';
import { useUnits } from '../../../src/hooks/useUnits';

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

  useEffect(() => {
    let cancelled = false;
    const apply = async (next: WorkoutDefinition, meta?: SessionMeta) => {
      if (cancelled) return;
      setWorkout(next);
      setSessionMeta(meta);
      setTempWorkout(next, meta ?? {});
      const loaded = await loadSettingsForWorkout(next);
      if (cancelled) return;
      setSettings(loaded);
      setSettingsLoaded(true);
      prepareWorkoutAudio(next, loaded);
      track('pre_workout_viewed', preWorkoutEventProps(next, meta));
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
  unit,
  insetsTop,
  insetsBottom,
}: {
  workout: WorkoutDefinition;
  sessionMeta?: SessionMeta;
  settings: AppSettings;
  unit: ReturnType<typeof useUnits>;
  insetsTop: number;
  insetsBottom: number;
}) {
  const router = useRouter();
  const { access: locationAccess, request: requestLocation } = useLocationAccess();
  const hr = useHeartRateMonitor(true);
  const needsGps = workoutNeedsGps(workout, settings);
  const gps = useGpsReadiness(needsGps && locationAccess === 'granted');
  const overview = useMemo(() => preWorkoutOverview(workout, unit), [workout, unit]);
  const gpsView = gpsReadinessView({
    workout,
    settings,
    locationAccess,
    gpsStatus: gps.status,
  });
  const hrView = heartRateReadinessView({
    workout,
    devicePaired: hr.device === undefined ? undefined : !!hr.device,
    connection: hr.connection,
  });
  const audioView = audioReadinessView(settings);
  const eventProps = useMemo(
    () => preWorkoutEventProps(workout, sessionMeta),
    [workout, sessionMeta],
  );

  const startedRef = useRef(false);
  const dismissedRef = useRef(false);
  const gateRef = useRef(createStartGate());
  const countdownStartedAt = useRef(0);
  const countdownTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [tick, setTick] = useState<CountdownTick | null>(null);
  const focusedRef = useRef(true);
  const lastTickRef = useRef<CountdownTick | null>(null);

  const stopCountdownTimer = useCallback(() => {
    if (countdownTimer.current) {
      clearInterval(countdownTimer.current);
      countdownTimer.current = null;
    }
  }, []);

  const cancelCountdown = useCallback((reason: 'user' | 'background' | 'navigate') => {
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

  const handleStart = useCallback(async () => {
    if (startedRef.current || !gateRef.current.tryAcquire()) return;
    track('workout_start_requested', {
      ...eventProps,
      gps_status: gpsView.status,
      heart_rate_status: hrView.status,
      audio_guidance: audioView.on,
    });
    if (needsGps && locationAccess === 'askable') {
      await requestLocation().catch(() => {});
    }
    if (!focusedRef.current || startedRef.current) {
      gateRef.current.release();
      return;
    }
    startCountdown();
  }, [audioView.on, eventProps, gpsView.status, hrView.status, locationAccess, needsGps, requestLocation, startCountdown]);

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
      return () => {
        focusedRef.current = false;
        if (!startedRef.current && gateRef.current.locked) {
          cancelCountdown('navigate');
        }
      };
    }, [cancelCountdown]),
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background' && gateRef.current.locked && !startedRef.current) {
        cancelCountdown('background');
      }
    });
    return () => sub.remove();
  }, [cancelCountdown]);

  useEffect(() => {
    return () => {
      stopCountdownTimer();
      if (!startedRef.current && !dismissedRef.current) {
        track('pre_workout_dismissed', { ...eventProps, reason: 'unmount' });
      }
    };
  }, [eventProps, stopCountdownTimer]);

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

          <View style={styles.readiness}>
            {gpsView.visible && (
              <ReadinessRow
                icon="navigate-outline"
                label="GPS"
                value={gpsView.label}
                detail={gpsView.detail}
                tone={gpsView.status === 'ready' ? 'ready' : gpsView.status === 'unavailable' ? 'warn' : 'pending'}
              />
            )}
            {hrView.visible && (
              <ReadinessRow
                icon="heart-outline"
                label="Heart rate"
                value={hrView.label}
                tone={hrView.status === 'connected' ? 'ready' : hrView.status === 'connecting' ? 'pending' : 'muted'}
              />
            )}
            <ReadinessRow
              icon={audioView.on ? 'volume-high-outline' : 'volume-mute-outline'}
              label="Audio guidance"
              value={audioView.label}
              tone={audioView.on ? 'ready' : 'muted'}
            />
          </View>

          {needsGps && locationAccess && locationAccess !== 'granted' && (
            <PreRunLocationCard
              access={locationAccess}
              onAllow={() => {
                requestLocation().catch(() => {});
              }}
            />
          )}
          {needsGps && locationAccess === 'granted' && (
            <BackgroundLocationCard placement="preRun" />
          )}
          {gpsView.recovery === 'settings' && (
            <TouchableOpacity
              onPress={() => Linking.openSettings()}
              style={styles.recovery}
              accessibilityRole="button"
            >
              <Text style={styles.recoveryText}>Open Settings</Text>
            </TouchableOpacity>
          )}
        </ScrollView>

        <View style={styles.footer}>
          <TouchableOpacity
            style={styles.startBtn}
            onPress={handleStart}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Start workout"
          >
            <Text style={styles.startBtnText} maxFontSizeMultiplier={MaxFontScale.display}>
              Start workout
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

function ReadinessRow({
  icon,
  label,
  value,
  detail,
  tone,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  value: string;
  detail?: string | null;
  tone: 'ready' | 'pending' | 'warn' | 'muted';
}) {
  const color =
    tone === 'ready' ? Colors.primary
    : tone === 'warn' ? Colors.warning
    : tone === 'pending' ? Colors.textSecondary
    : Colors.textMuted;

  return (
    <View style={styles.readyRow}>
      <Ionicons name={icon} size={18} color={color} />
      <View style={styles.readyCopy}>
        <Text style={styles.readyLabel}>{label}</Text>
        {detail ? <Text style={styles.readyDetail}>{detail}</Text> : null}
      </View>
      <Text style={[styles.readyValue, { color }]}>{value}</Text>
    </View>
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
  readiness: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    paddingHorizontal: Spacing.md,
  },
  readyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.surfaceLight,
  },
  readyCopy: {
    flex: 1,
  },
  readyLabel: {
    color: Colors.textPrimary,
    fontSize: FontSize.md,
    fontWeight: '600',
  },
  readyDetail: {
    marginTop: 2,
    color: Colors.textMuted,
    fontSize: FontSize.xs,
    lineHeight: 16,
  },
  readyValue: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  recovery: {
    alignSelf: 'center',
    paddingVertical: Spacing.sm,
  },
  recoveryText: {
    color: Colors.primary,
    fontSize: FontSize.sm,
    fontWeight: '600',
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
  startBtnText: {
    color: Colors.black,
    fontSize: FontSize.md,
    fontWeight: '800',
  },
  editBtn: {
    alignItems: 'center',
    paddingVertical: Spacing.sm,
  },
  editBtnText: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
});
