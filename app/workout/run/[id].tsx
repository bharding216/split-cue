/**
 * Active Workout screen — the heart of SplitCue.
 *
 * Full-screen countdown timer with big type, progress bar,
 * and start/pause/resume/skip controls.
 */

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Dimensions,
  Modal,
  ScrollView,
  Switch,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import {
  WorkoutDefinition,
  FlatInterval,
  formatTime,
  AppSettings,
  DEFAULT_SETTINGS,
  AudioCueMode,
  AudioInterruptionMode,
  TimeRemainingInterval,
  isDistanceInterval,
  isUntimedInterval,
  formatDistanceShort,
  hasDistanceFeature,
  WORKOUT_TAG_GROUPS,
  categorizeWorkout,
  estimatedPlannedSeconds,
  type CompletedWorkout,
  generateId,
} from '../../../src/workout/workoutTypes';
import { resolveWorkoutSource, runQualifies, getRunHistoryContext } from '../../../src/analytics/workoutContext';
import { FirstRunCheck } from '../../../src/components/FirstRunCheck';
import { buildCueContext } from '../../../src/audio/cuePhrases';
import { DISCARD_WINDOW_MS } from '../../../src/analytics/falseStarts';
import { suggestNextRun, suggestNextPlannedRun, getLastWorkoutForRepeat } from '../../../src/workout/nextRunSuggestion';
import { NextRunSuggestionCard, type SuggestionStatus } from '../../../src/components/NextRunSuggestionCard';
import { addWorkoutToCalendar } from '../../../src/ai/planService';
import { useAuth } from '../../../src/contexts/AuthContext';
import type { PaceCueFrequency, HrAnnouncementFrequency } from '../../../src/pace/paceTypes';
import { paceCuesEnabled, distanceProgressCuesNeedGps, cueDistanceLabel } from '../../../src/audio/cueSchedule';
import {
  CueBasisToggle,
  CueDistanceChips,
  PROGRESS_CUE_BASES,
  AUTO_TIME_STEP_LABEL,
  AUTO_DISTANCE_STEP_LABEL,
} from '../../../src/components/CueScheduleControls';
import { loadWorkouts, saveSettings, normalizeSettings, markWorkoutUsed } from '../../../src/workout/workoutStorage';
import { saveIndoorBikeConfig, loadIndoorBikeConfig } from '../../../src/workout/quickStartDefaults';
import { loadSettingsForWorkout } from '../../../src/workout/workoutSettings';
import { getTempWorkout, getTempWorkoutMeta, clearTempWorkout, setTempWorkout } from '../../../src/workout/tempWorkoutCache';
import { loadActiveSession, type ActiveSessionSnapshot } from '../../../src/workout/activeSession';
import { useWorkoutRunner, type SessionMeta } from '../../../src/hooks/useWorkoutRunner';
import { Timer } from '../../../src/components/Timer';
import { IntervalProgress } from '../../../src/components/IntervalProgress';
import { formatPaceDisplay, formatDistance } from '../../../src/pace/paceTracker';
import { paceToUnit, formatPace } from '../../../src/units/format';
import { currentInterval as getCurrentInterval } from '../../../src/workout/workoutEngine';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  Colors,
  Spacing,
  FontSize,
  BorderRadius,
  MaxFontScale,
  intervalColor,
} from '../../../src/constants/theme';
import { useLargeText, useScaledSize } from '../../../src/hooks/useLargeText';
import { hapticTap } from '../../../src/audio/haptics';
import { setAudioInterruptionMode, setVoiceIdentifier, playCue } from '../../../src/audio/audioManager';
import { prepareWorkoutAudio } from '../../../src/audio/prepareVoice';
import CollapsibleSection from '../../../src/components/CollapsibleSection';
import { SheetContainer } from '../../../src/components/SheetContainer';
import { MidRunAudioSheet } from '../../../src/components/MidRunAudioSheet';
import { EditWorkoutSheet } from '../../../src/components/EditWorkoutSheet';
import { HeartRateBadge } from '../../../src/components/HeartRateBadge';
import { PreRunHeartRateCard } from '../../../src/components/PreRunHeartRateCard';
import { PreRunLocationCard, BackgroundLocationCard } from '../../../src/components/LocationPermissionCards';
import { useLocationAccess } from '../../../src/hooks/useLocationAccess';
import { useGpsReadiness } from '../../../src/hooks/useGpsReadiness';
import { GpsReadinessIndicator } from '../../../src/components/GpsReadinessIndicator';

import { PrimaryAchievement } from '../../../src/components/PersonalBests';
import { StravaPushButton } from '../../../src/strava/StravaPushButton';
import { useStrava } from '../../../src/strava/useStrava';
import { pushWorkoutToStrava } from '../../../src/strava/stravaService';
import { useRunAnnotations } from '../../../src/hooks/useRunAnnotations';
import { activityVerbs, classificationVerbs, type ActivityType } from '../../../src/workout/activityType';
import { classifyExecutedActivities, classifyWorkout } from '../../../src/workout/segmentActivity';
import { canExportCompletedWorkout } from '../../../src/workout/activityExport';
import { workoutNeedsGps } from '../../../src/workout/workoutNeedsGps';
import { track } from '../../../src/analytics/track';
import { requestReviewAfterRun } from '../../../src/review/storeReview';
import { requestCalendarDate } from '../../../src/navigation/calendarFocus';
import { activityCalendarHref } from '../../../src/navigation/activityRoutes';
import { runDetailsHref } from '../../../src/navigation/runRoutes';
import { loadHistory } from '../../../src/workout/workoutStorage';
import { useTrainingPlan } from '../../../src/contexts/TrainingPlanContext';
import { showAppToast } from '../../../src/components/AppToast';
import {
  confirmDiscardFinishedWorkout,
  showDiscardFinishedWorkoutError,
} from '../../../src/workout/confirmDiscardFinishedWorkout';
import {
  DISCARD_WORKOUT_COPY,
  buildWorkoutDiscardedProps,
  discardSuccessToast,
  discardedWorkoutReturnHref,
  historyEntryWasExported,
} from '../../../src/workout/discardFinishedWorkout';
import { runDiscardFinishedWorkout } from '../../../src/workout/runDiscardFinishedWorkout';
import { getPendingStravaUpload } from '../../../src/strava/stravaService';
import {
  processPendingScheduleUnlinks,
  queueScheduleUnlink,
} from '../../../src/workout/scheduleCompletionCleanup';
import { RunReviewCard } from '../../../src/components/RunReviewCard';
import { detectNewRecords, detectNewAwards } from '../../../src/stats/personalRecords';
import type { PersonalRecord, AwardBadge } from '../../../src/stats/personalRecords';
import { useShareSheet } from '../../../src/components/ShareSheet';
import { PostRunShareCard } from '../../../src/components/PostRunShareCard';
import { SharedResultComparison } from '../../../src/components/SharedResultComparison';
import { compareResults, resultOf } from '../../../src/sharing/shareText';
import { recordShareEvent } from '../../../src/sharing/shareWorkout';
import { AchievementMomentCard } from '../../../src/components/AchievementMomentCard';
import { pickAchievementMoment } from '../../../src/stats/achievementMoment';
import { computeIntervalConsistency } from '../../../src/stats/intervalConsistency';
import type { AchievementMoment } from '../../../src/sharing/shareText';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const STRAVA_ORANGE = '#FC5200';

const FEEL_EMOJI: Record<string, string> = {
  Strong: '💪',
  Good: '😊',
  OK: '😐',
  Tough: '😫',
};

const FEEL_TAGS: readonly string[] =
  WORKOUT_TAG_GROUPS.find((g) => g.category === 'feel')?.tags ?? [];

const FEEL_OPTIONS = FEEL_TAGS.map((tag) => ({ tag, emoji: FEEL_EMOJI[tag] ?? '•' }));

const AUDIO_MODE_LABELS: Record<AudioCueMode, string> = {
  beeps: 'Beeps',
  voice: 'Voice',
  both: 'Voice + Beeps',
  silent: 'Silent',
};

function localDateKey(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function intervalLengthText(
  interval: FlatInterval,
  paceUnit: import('../../../src/pace/paceTypes').PaceUnit,
): string {
  if (interval.openEnded) return 'Open';
  return isDistanceInterval(interval)
    ? formatDistanceShort(interval.distanceMeters!, paceUnit)
    : formatTime(interval.durationSeconds);
}

function readCachedRunLaunch(id: string | undefined, resume: string | undefined): {
  workout: WorkoutDefinition | null;
  sessionMeta?: SessionMeta;
  resumeFrom?: ActiveSessionSnapshot;
} {
  if (!id) return { workout: null };
  const saved = resume === '1' ? loadActiveSession() : null;
  if (saved && saved.workout.id === id) {
    return { workout: saved.workout, sessionMeta: saved.sessionMeta, resumeFrom: saved };
  }
  const cached = getTempWorkout(id);
  if (cached) {
    const meta = getTempWorkoutMeta(id);
    return { workout: cached, sessionMeta: meta ? { ...meta } : undefined };
  }
  return { workout: null };
}

export default function ActiveWorkoutScreen() {
  const { id, resume, autoStart } = useLocalSearchParams<{ id: string; resume?: string; autoStart?: string }>();
  const router = useRouter();
  const cachedLaunch = readCachedRunLaunch(id, resume);
  const [workout, setWorkout] = useState<WorkoutDefinition | null>(cachedLaunch.workout);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [sessionMeta, setSessionMeta] = useState<SessionMeta | undefined>(cachedLaunch.sessionMeta);
  const [resumeFrom, setResumeFrom] = useState<ActiveSessionSnapshot | undefined>(cachedLaunch.resumeFrom);

  useEffect(() => {
    const saved = resume === '1' ? loadActiveSession() : null;
    if (saved && saved.workout.id === id) {
      setSessionMeta(saved.sessionMeta);
      setResumeFrom(saved);
      setWorkout(saved.workout);
      loadSettingsForWorkout(saved.workout).then((s) => {
        setSettings(s);
        setSettingsLoaded(true);
      });
      return;
    }


    const trackOpened = (w: WorkoutDefinition, meta?: SessionMeta) =>
      track('run_screen_opened', {
        workout_id: w.id,
        template_id: meta?.templateId,
        plan_workout_id: meta?.planWorkoutId,
        quick_start_type: meta?.quickStartType,
        workout_source: resolveWorkoutSource(meta),
        workout_origin: w.origin ?? 'manual',
        workout_category: categorizeWorkout(w),
        preparation_id: meta?.preparationId ?? null,
        activity_type: classifyWorkout(w),
      });

    const cached = getTempWorkout(id!);
    if (cached) {
      const meta = getTempWorkoutMeta(id!);
      clearTempWorkout(id!);
      setWorkout(cached);
      setSessionMeta(meta ? { ...meta } : undefined);
      trackOpened(cached, meta);
      loadSettingsForWorkout(cached).then((s) => {
        setSettings(s);
        setSettingsLoaded(true);
      });
    } else {
      loadWorkouts().then(async (workouts) => {
        const found = workouts.find((w) => w.id === id);
        if (!found) {
          router.replace('/');
          return;
        }
        setWorkout(found);
        const meta: SessionMeta = {
          source: 'saved_template',
          templateId: found.id,
          templateCreatedAt: found.createdAt,
        };
        setSessionMeta(meta);
        trackOpened(found, meta);
        const s = await loadSettingsForWorkout(found);
        setSettings(s);
        setSettingsLoaded(true);
      });
    }
  }, [id, resume, router]);

  // Settings start as defaults until loaded, so only prepare once both are real.
  useEffect(() => {
    if (workout && settingsLoaded) prepareWorkoutAudio(workout, settings);
  }, [workout, settings, settingsLoaded]);

  const updateSettings = useCallback(async (partial: Partial<AppSettings>) => {
    const next = normalizeSettings({ ...settings, ...partial });
    setSettings(next);

    // For indoor cycling, persist audio changes independently so they don't
    // overwrite global running preferences.
    const isCycling = workout && classifyWorkout(workout) === 'indoor_cycling';
    if (isCycling) {
      const bikeConfig = await loadIndoorBikeConfig();
      bikeConfig.audioSettings = { ...(bikeConfig.audioSettings ?? {}), ...partial };
      await saveIndoorBikeConfig(bikeConfig);
    } else {
      await saveSettings(next);
    }

    if ('audioInterruptionMode' in partial) {
      setAudioInterruptionMode(next.audioInterruptionMode);
    }
    if ('voiceIdentifier' in partial) {
      setVoiceIdentifier(next.voiceIdentifier);
    }
  }, [settings, workout]);

  if (!workout) {
    return (
      <View style={styles.loading}>
        <Text style={styles.loadingText}>Loading...</Text>
      </View>
    );
  }

  return (
    <ActiveWorkoutInner
      workout={workout}
      settings={settings}
      settingsLoaded={settingsLoaded}
      onUpdateSettings={updateSettings}
      sessionMeta={sessionMeta}
      resumeFrom={resumeFrom}
      autoStart={autoStart === '1'}
    />
  );
}

function ActiveWorkoutInner({
  workout,
  settings,
  settingsLoaded,
  onUpdateSettings,
  sessionMeta,
  resumeFrom,
  autoStart,
}: {
  workout: WorkoutDefinition;
  settings: AppSettings;
  settingsLoaded: boolean;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  sessionMeta?: SessionMeta;
  resumeFrom?: ActiveSessionSnapshot;
  autoStart?: boolean;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const large = useLargeText();
  const runner = useWorkoutRunner(workout, settings, sessionMeta, resumeFrom);
  const {
    completeWorkout: completePlanWorkout,
    startRunReview,
    dismissRunReview,
    ensurePlan,
    planWorkouts,
    refresh: refreshPlans,
  } = useTrainingPlan();
  const discardedRef = useRef(false);
  const discardBusy = useRef(false);
  const { user } = useAuth();
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [audioSheetVisible, setAudioSheetVisible] = useState(false);
  const [editSheetVisible, setEditSheetVisible] = useState(false);
  const preMuteMode = useRef<AudioCueMode>('voice');
  useEffect(() => {
    if (settings.audioCueMode !== 'silent') {
      preMuteMode.current = settings.audioCueMode;
    }
  }, [settings.audioCueMode]);
  const isMuted = settings.audioCueMode === 'silent';
  const handleToggleMute = useCallback(() => {
    hapticTap();
    if (!isMuted) {
      preMuteMode.current = settings.audioCueMode;
      onUpdateSettings({ audioCueMode: 'silent' });
    } else {
      onUpdateSettings({ audioCueMode: preMuteMode.current });
    }
  }, [isMuted, settings.audioCueMode, onUpdateSettings]);
  const [newRecords, setNewRecords] = useState<PersonalRecord[]>([]);
  const [newAwards, setNewAwards] = useState<AwardBadge[]>([]);
  const planCompletionDone = useRef(false);
  const annotations = useRunAnnotations(runner.completedEntryId);
  const strava = useStrava();
  const { access: locationAccess, request: requestLocation } = useLocationAccess();
  const locationAsked = useRef(false);

  const { state, capabilities, activityType } = runner;
  const classification = runner.workoutClassification ?? classifyWorkout(workout);
  const verbs =
    classification === 'running' || classification === 'indoor_cycling' || classification === 'walking'
      ? activityVerbs(classification)
      : classificationVerbs(classification);
  const workoutNeedsLocation = workoutNeedsGps(workout, settings);
  const needsGps =
    workoutNeedsLocation &&
    (state.phase === 'idle' || capabilities.supportsGps);

  // Pre-warm GPS while the user is on the setup screen, before pressing Start.
  // Stops automatically when the workout starts or the screen unmounts.
  const gpsReadiness = useGpsReadiness(
    needsGps && locationAccess === 'granted' && state.phase === 'idle',
  );
  /** Snapshot of GPS readiness at the moment the user pressed Start. */
  const gpsPrewarmRef = useRef<Record<string, unknown> | null>(null);

  const handleAllowLocation = useCallback(() => {
    locationAsked.current = true;
    requestLocation().catch(() => {});
  }, [requestLocation]);

  const [isFirstRun, setIsFirstRun] = useState(false);
  useEffect(() => {
    if (resumeFrom) return;
    getRunHistoryContext().then((h) => setIsFirstRun(h.is_first_run));
  }, [resumeFrom]);

  const firstRunCheckTracked = useRef(false);
  useEffect(() => {
    if (!isFirstRun || state.phase !== 'idle' || locationAccess == null || firstRunCheckTracked.current) return;
    firstRunCheckTracked.current = true;
    track('first_run_check_shown', {
      needs_gps: needsGps,
      location_access: locationAccess,
      audio_cue_mode: settings.audioCueMode,
    });
  }, [isFirstRun, state.phase, locationAccess, needsGps, settings.audioCueMode]);

  const handleTurnOnVoice = useCallback(() => {
    hapticTap();
    track('first_run_check_voice_turned_on', { previous_mode: settings.audioCueMode });
    onUpdateSettings({ audioCueMode: settings.audioCueMode === 'beeps' ? 'both' : 'voice' });
  }, [settings.audioCueMode, onUpdateSettings]);

  const handleTestCue = useCallback(() => {
    hapticTap();
    track('first_run_check_test_cue', { audio_cue_mode: settings.audioCueMode });
    const [first, second] = state.intervals;
    if (!first) return;
    playCue('intervalStart', settings.audioCueMode, buildCueContext(first, second ?? null, settings.paceUnit));
  }, [state.intervals, settings.audioCueMode, settings.paceUnit]);

  const handleStart = async () => {
    hapticTap();
    // Ask before the timer starts if the user skipped the pre-run card.
    if (needsGps && locationAccess === 'askable' && !locationAsked.current) {
      locationAsked.current = true;
      await requestLocation().catch(() => {});
    }
    // Stop the pre-warming subscription so it doesn't compete with
    // the pace tracker's high-accuracy watcher.
    if (needsGps) {
      gpsPrewarmRef.current = {
        workout_id: workout!.id,
        status: gpsReadiness.status,
        accuracy_m: gpsReadiness.accuracy != null ? Math.round(gpsReadiness.accuracy) : null,
        has_speed: gpsReadiness.hasSpeed,
        acquisition_duration_ms: gpsReadiness.acquireDurationMs(),
      };
      track('gps_prewarm_at_start', gpsPrewarmRef.current);
    }
    gpsReadiness.stop();
    const usedId = sessionMeta?.templateId ?? workout.id;
    markWorkoutUsed(usedId).catch(() => {});
    runner.start();
  };

  // Auto-start the workout immediately when navigated with autoStart flag.
  // Wait for settings to load so the correct voice and audio interruption
  // mode are applied before the first cue fires.
  // When GPS is needed but location hasn't been asked yet, delay so the
  // runner sees the in-app context card before the system permission dialog.
  const autoStarted = useRef(false);
  const autoStartPending =
    !!autoStart &&
    !resumeFrom &&
    state.phase === 'idle' &&
    !(needsGps && locationAccess === 'askable');
  useLayoutEffect(() => {
    if (autoStart && !autoStarted.current && state.phase === 'idle' && !resumeFrom && settingsLoaded) {
      if (needsGps && (locationAccess === null || locationAccess === 'askable')) return;
      autoStarted.current = true;
      handleStart();
    }
  }, [autoStart, state.phase, locationAccess, settingsLoaded]);

  // Direct visits to the run screen without resume or countdown completion
  // go through the shared pre-workout flow instead of starting immediately.
  useEffect(() => {
    if (resumeFrom || autoStart || !settingsLoaded) return;
    if (state.phase !== 'idle') return;
    setTempWorkout(workout, sessionMeta ?? {});
    router.replace(`/workout/ready/${workout.id}` as any);
  }, [resumeFrom, autoStart, settingsLoaded, state.phase, workout, sessionMeta, router]);

  // Detect new personal records when the workout finishes
  const [moment, setMoment] = useState<AchievementMoment | null>(null);
  useEffect(() => {
    if (state.phase !== 'finished' || !runner.completedEntryId) return;
    loadHistory().then(async (history) => {
      const records = detectNewRecords(history, runner.completedEntryId!, settings.paceUnit);
      const awards = detectNewAwards(history, runner.completedEntryId!);
      setNewRecords(records);
      setNewAwards(awards);
      const finished = history.find((w) => w.id === runner.completedEntryId);
      const picked = finished
        ? pickAchievementMoment({
            records,
            awards,
            run: finished,
            totals: {
              workouts: history.length,
              distanceMeters: history.reduce((s, w) => s + (w.totalDistanceMeters ?? 0), 0),
            },
            unit: settings.paceUnit,
          })
        : null;
      setMoment(picked);
      if (picked) track('achievement_moment_shown', { achievement_id: picked.id, kicker: picked.kicker });
    }).catch(() => {});
  }, [state.phase, runner.completedEntryId, settings.paceUnit]);

  // Mark the plan workout as completed when a plan run finishes.
  // The AI coach review is triggered separately after the runner selects a feel tag.
  useEffect(() => {
    if (
      state.phase !== 'finished' ||
      !runner.completedEntryId ||
      !sessionMeta?.planWorkoutId ||
      planCompletionDone.current ||
      discardedRef.current
    ) return;
    planCompletionDone.current = true;
    completePlanWorkout(sessionMeta.planWorkoutId, runner.completedEntryId).then(() => {
      if (discardedRef.current && runner.completedEntryId) {
        queueScheduleUnlink(runner.completedEntryId)
          .then(() => processPendingScheduleUnlinks(user?.id))
          .then(() => refreshPlans())
          .catch((e) => console.warn('Failed to reopen discarded scheduled workout:', e));
        return;
      }
      if (sessionMeta.planWorkoutId?.startsWith('rec:')) {
        track('recurring_workout_completed', {});
      }
    }).catch((e) =>
      console.warn('Failed to complete plan workout:', e),
    );
  }, [state.phase, runner.completedEntryId, sessionMeta?.planWorkoutId, completePlanWorkout]);

  const finishedAtRef = useRef<number | null>(null);
  useEffect(() => {
    if (state.phase === 'finished' && finishedAtRef.current == null) {
      finishedAtRef.current = Date.now();
    }
  }, [state.phase]);

  const selectedFeel = annotations.tags.find((t) => FEEL_TAGS.includes(t)) ?? null;
  const reviewTriggered = useRef(false);

  const handleFeelPress = useCallback(
    (tag: string) => {
      hapticTap();
      const others = annotations.tags.filter((t) => !FEEL_TAGS.includes(t));
      const cleared = selectedFeel === tag;
      const nextTags = cleared ? others : [...others, tag];
      annotations.setTags(nextTags);
      if (!cleared) {
        track('post_workout_feel_selected', { tag });
        // Trigger the AI coach review with the feel tag once per finished run
        if (!reviewTriggered.current && user) {
          reviewTriggered.current = true;
          const completedRun = buildCompletedEntry();
          if (completedRun) {
            if (sessionMeta?.planWorkoutId) {
              // Plan run — full review with plan changes
              const plannedWorkout = planWorkouts.find((w) => w.id === sessionMeta.planWorkoutId);
              if (plannedWorkout) {
                startRunReview(plannedWorkout, completedRun, tag);
              }
            } else {
              // Standalone run — feedback only, no plan changes
              startRunReview(null, completedRun, tag);
            }
          }
        }
      }
    },
    [annotations, selectedFeel, sessionMeta?.planWorkoutId, planWorkouts, startRunReview, user],
  );

  /** The saved history entry as it stands now, for uploading. */
  const buildCompletedEntry = (): CompletedWorkout | null => {
    if (!runner.completedEntryId) return null;
    const distance = runner.paceState.totalDistanceMeters;
    return {
      id: runner.completedEntryId,
      workoutId: workout.id,
      workoutName: workout.name,
      completedAt: finishedAtRef.current ?? Date.now(),
      totalDurationMs: state.totalElapsedMs,
      totalDistanceMeters: distance > 0 ? distance : undefined,
      route: runner.completedRoute ?? undefined,
      splits: runner.completedSplits ?? undefined,
      heartRate: runner.completedHeartRate ?? undefined,
      configuration: workout,
      tags: annotations.tags.length > 0 ? annotations.tags : undefined,
      activityType: classifyExecutedActivities(
        (runner.completedSplits ?? []).map((split) => split.activityType),
        classification,
      ),
    };
  };

  const autoUploadEnabled = settings.stravaAutoUpload && strava.isConnected;

  // Auto-upload runs once, when the runner leaves this screen, so the
  // feeling they picked is included. The ref keeps the unmount fallback
  // pointed at the latest state.
  const autoUploadStarted = useRef(false);
  const startAutoUploadRef = useRef<() => void>(() => {});
  startAutoUploadRef.current = () => {
    if (discardedRef.current || autoUploadStarted.current || !autoUploadEnabled) return;
    const entry = buildCompletedEntry();
    if (!entry || !canExportCompletedWorkout(entry)) return;
    autoUploadStarted.current = true;
    pushWorkoutToStrava(entry, 'auto').catch(() => {});
  };
  useEffect(() => () => startAutoUploadRef.current(), []);

  const leaveFinishedScreen = useCallback(() => {
    annotations.flush();
    startAutoUploadRef.current();
    router.dismissAll();
    requestReviewAfterRun({ completed: runner.runCompleted, feel: selectedFeel });
  }, [annotations, router, runner.runCompleted, selectedFeel]);

  // Keep screen awake during workout
  useEffect(() => {
    if (settings.keepScreenOn) {
      activateKeepAwakeAsync('workout');
    }
    return () => {
      deactivateKeepAwake('workout');
    };
  }, [settings.keepScreenOn]);

  const color = intervalColor(runner.currentType);
  const finishesRun = runner.isInFreeRun || (runner.isOpenEnded && state.currentIndex === state.intervals.length - 1);
  const advancesOpenEnded = runner.isOpenEnded && !finishesRun;
  const nextStartLabel =
    runner.nextActivityType === 'running' ? 'Start run'
    : runner.nextActivityType === 'indoor_cycling' ? 'Start ride'
    : runner.nextActivityType === 'strength' ? 'Start strength'
    : runner.nextActivityType === 'walking' ? 'Start walk'
    : 'Next';

  const handleStop = () => {
    const discardTitle = `${verbs.discard}?`;
    const discardBody = `${verbs.noun === 'run' ? 'Runs' : verbs.noun === 'ride' ? 'Rides' : 'Workouts'} under a minute aren't saved.`;
    if (runner.elapsedSeconds * 1000 < DISCARD_WINDOW_MS) {
      Alert.alert(discardTitle, discardBody, [
        { text: 'Keep Going', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            runner.discard();
            router.dismissAll();
          },
        },
      ]);
      return;
    }
    const doneQuestion =
      classification === 'indoor_cycling' ? 'Done riding?'
      : classification === 'running' ? 'Done running?'
      : classification === 'walking' ? 'Done walking?'
      : 'Done with this workout?';
    if (runner.isInFreeRun) {
      Alert.alert('Finish activity', doneQuestion, [
        { text: 'Keep Going', style: 'cancel' },
        { text: 'Finish', onPress: () => runner.stop() },
      ]);
      return;
    }
    if (finishesRun) {
      const finishTitle = verbs.finish;
      Alert.alert(finishTitle, doneQuestion, [
        { text: 'Keep Going', style: 'cancel' },
        { text: 'Finish', onPress: () => runner.skip() },
      ]);
      return;
    }
    Alert.alert('End workout', 'Are you sure you want to stop?', [
      { text: 'Keep Going', style: 'cancel' },
      {
        text: 'Stop',
        style: 'destructive',
        onPress: () => {
          runner.stop();
        },
      },
    ]);
  };

  const handleFinishedDone = useCallback(() => {
    if (discardBusy.current) return;
    hapticTap();
    track('post_workout_done', { selected_feel: selectedFeel });
    leaveFinishedScreen();
    requestCalendarDate(localDateKey(0), undefined, 'workout_complete', runner.completedEntryId ?? undefined);
    router.navigate(activityCalendarHref() as any);
  }, [leaveFinishedScreen, router, selectedFeel, runner.completedEntryId]);

  const executeDiscardWorkout = useCallback(async () => {
    if (discardBusy.current) return;
    discardBusy.current = true;
    discardedRef.current = true;
    autoUploadStarted.current = true;
    try {
      const result = await runDiscardFinishedWorkout(
        runner.completedEntryId,
        runner.waitForHistorySave,
        user?.id,
      );
      if (!result.ok) {
        discardedRef.current = false;
        autoUploadStarted.current = false;
        showDiscardFinishedWorkoutError(() => {
          executeDiscardWorkout().catch(() => {});
        });
        return;
      }

      track(
        'workout_discarded',
        buildWorkoutDiscardedProps({
          workoutSessionId: runner.workoutSessionId,
          workoutType: workout.category ?? categorizeWorkout(workout),
          activityType,
          durationMs: state.totalElapsedMs,
          workoutSource: resolveWorkoutSource(sessionMeta),
          prescribedComplete: runner.runCompleted,
          endedEarly: !runner.runCompleted,
          alreadyPersisted: result.alreadyPersisted,
          alreadyExported: result.alreadyExported,
        }),
      );
      dismissRunReview();
      await refreshPlans().catch(() => {});
      router.dismissAll();
      router.navigate(discardedWorkoutReturnHref() as any);
      showAppToast(discardSuccessToast(result.alreadyExported));
    } finally {
      discardBusy.current = false;
    }
  }, [
    activityType,
    dismissRunReview,
    refreshPlans,
    router,
    runner.completedEntryId,
    runner.runCompleted,
    runner.waitForHistorySave,
    runner.workoutSessionId,
    sessionMeta,
    state.totalElapsedMs,
    user?.id,
    workout,
  ]);

  const handleDiscardWorkout = useCallback(() => {
    if (discardBusy.current) return;
    hapticTap();
    const entryId = runner.completedEntryId;
    const openConfirm = (alreadyExported: boolean) => {
      confirmDiscardFinishedWorkout(alreadyExported, () => {
        executeDiscardWorkout().catch(() => {});
      });
    };
    if (!entryId) {
      openConfirm(false);
      return;
    }
    loadHistory()
      .then((history) => {
        const saved = history.find((entry) => entry.id === entryId);
        const pending = getPendingStravaUpload(entryId);
        openConfirm(historyEntryWasExported(saved) || !!pending);
      })
      .catch(() => openConfirm(!!getPendingStravaUpload(entryId)));
  }, [executeDiscardWorkout, runner.completedEntryId]);

  const handleViewDetails = useCallback(() => {
    const entryId = runner.completedEntryId;
    if (!entryId) return;
    hapticTap();
    track('post_workout_details_opened', { selected_feel: selectedFeel });
    // Perform cleanup without dismissAll — using replace instead so the
    // navigation is a single atomic action. Calling dismissAll() then push()
    // in the same tick causes React Navigation to batch the state updates;
    // the push fires against the pre-dismiss state and gets overwritten,
    // landing the user on the home screen with the details push lost.
    annotations.flush();
    startAutoUploadRef.current();
    requestReviewAfterRun({ completed: runner.runCompleted, feel: selectedFeel });
    router.replace(runDetailsHref(entryId, workout.name) as any);
  }, [annotations, router, runner.completedEntryId, runner.runCompleted, selectedFeel]);

  // ── Sharing ──
  const { openShare, shareSheet } = useShareSheet();
  const sharedFrom = workout.sharedFrom;

  const handleShareRun = (kind: 'results' | 'challenge' | 'achievement') => {
    const entry = buildCompletedEntry();
    if (!entry) return;
    openShare({
      kind,
      workout,
      workoutName: workout.name,
      run: entry,
      replyTo: kind === 'challenge' ? sharedFrom : undefined,
      achievement: kind === 'achievement' ? moment ?? undefined : undefined,
      surface:
        kind === 'achievement'
          ? 'achievement_moment'
          : sharedFrom && kind === 'challenge'
            ? 'workout_complete_reply'
            : 'workout_complete',
      records: newRecords,
      awards: newAwards,
    });
  };

  // Count a finished run of a friend's shared workout once.
  const shareCompletionTracked = useRef(false);
  useEffect(() => {
    if (state.phase !== 'finished' || !runner.completedEntryId || !sharedFrom) return;
    if (shareCompletionTracked.current) return;
    shareCompletionTracked.current = true;
    recordShareEvent(sharedFrom.code, 'complete');
    const entry = buildCompletedEntry();
    const mine = resultOf({ totalDurationMs: state.totalElapsedMs, totalDistanceMeters: runner.paceState.totalDistanceMeters });
    const consistency = computeIntervalConsistency(entry?.splits);
    if (consistency) mine.consistency = consistency.score;
    const comparison =
      sharedFrom.result && !sharedFrom.modified
        ? compareResults(mine, sharedFrom.result, settings.paceUnit, sharedFrom.challengeType)
        : null;
    track('shared_workout_completed', {
      workout_id: workout.id,
      share_code: sharedFrom.code ?? null,
      has_sender_result: !!sharedFrom.result,
      beat_sender: comparison ? comparison.deltaSeconds > 0 : null,
      comparison_basis: comparison?.basis ?? null,
      challenge_type: sharedFrom.challengeType ?? null,
      modified_workout: !!sharedFrom.modified,
      consistency_score: consistency?.score ?? null,
    });
  }, [state.phase, runner.completedEntryId]);

  // ── Next-run suggestion ──
  // Plan-aware: when a plan exists, show the next planned workout. Otherwise, fallback to generic.
  const plannedMs = estimatedPlannedSeconds(state.intervals) * 1000;
  const runCounts =
    runQualifies(state.totalElapsedMs, plannedMs) || runner.paceState.totalDistanceMeters >= 1000;
  const nextRun = useMemo(
    () => {
      if (state.phase !== 'finished' || !runner.completedEntryId || !runCounts) return null;
      // Try plan-aware suggestion first
      const planned = suggestNextPlannedRun(planWorkouts, sessionMeta?.planWorkoutId, settings, workout);
      if (planned) return planned;
      // Fallback: only show generic suggestion when no upcoming planned workouts
      const hasUpcomingPlanned = planWorkouts.some(
        (pw) =>
          pw.status === 'planned' &&
          pw.id !== sessionMeta?.planWorkoutId &&
          pw.date >= localDateKey(0) &&
          pw.date <= localDateKey(3) &&
          !pw.day_label?.toLowerCase().includes('rest'),
      );
      if (hasUpcomingPlanned) return null;
      return suggestNextRun(workout, state.totalElapsedMs, settings);
    },
    // Suggest once per finished run; later settings or plan changes shouldn't swap it out.
    [state.phase, runner.completedEntryId],
  );
  const [suggestionStatus, setSuggestionStatus] = useState<SuggestionStatus>('idle');
  const [repeatWorkout, setRepeatWorkout] = useState<CompletedWorkout | null>(null);
  const pendingSignInAdd = useRef(false);

  useEffect(() => {
    if (!nextRun || !runner.completedEntryId) return;
    getLastWorkoutForRepeat(workout.id).then(setRepeatWorkout);
  }, [nextRun, runner.completedEntryId, workout.id]);

  useEffect(() => {
    if (!nextRun) return;
    track('next_run_suggestion_shown', {
      suggested_date: nextRun.dateKey,
      days_out: nextRun.daysOut,
      category: nextRun.workout.category ?? categorizeWorkout(nextRun.workout),
      signed_in: !!user,
      has_tip: !!nextRun.tip,
    });
  }, [nextRun]);

  const addSuggestionToCalendar = useCallback(async () => {
    if (!nextRun || !user) return;
    setSuggestionStatus('adding');
    try {
      const plan = await ensurePlan();
      const added = await addWorkoutToCalendar(plan.id, user.id, nextRun.dateKey, nextRun.workout, plan.start_date);
      track('next_run_suggestion_added', {
        suggested_date: nextRun.dateKey,
        days_out: nextRun.daysOut,
        category: nextRun.workout.category ?? categorizeWorkout(nextRun.workout),
      });
      track('workout_added_to_plan', {
        workout_id: nextRun.workout.id,
        date: nextRun.dateKey,
        source: 'post_run_suggestion',
      });
      await refreshPlans().catch(() => {});
      leaveFinishedScreen();
      requestCalendarDate(nextRun.dateKey, added.id, 'suggestion');
      router.navigate(activityCalendarHref() as any);
      track('calendar_opened_from_suggestion', { suggested_date: nextRun.dateKey });
    } catch (e) {
      console.warn('Failed to add suggested run to calendar:', e);
      setSuggestionStatus('error');
    }
  }, [nextRun, user, ensurePlan, refreshPlans, leaveFinishedScreen, router]);

  const handleAddSuggestion = useCallback(() => {
    hapticTap();
    // Plan suggestions are already on the calendar — just navigate there
    if (nextRun?.fromPlan) {
      track('next_run_plan_suggestion_tapped', { suggested_date: nextRun.dateKey, plan_workout_id: nextRun.planWorkoutId });
      leaveFinishedScreen();
      requestCalendarDate(nextRun.dateKey, nextRun.planWorkoutId, 'plan_suggestion');
      router.navigate(activityCalendarHref() as any);
      return;
    }
    if (user) {
      addSuggestionToCalendar();
      return;
    }
    track('next_run_suggestion_signin_prompted', { suggested_date: nextRun?.dateKey });
    pendingSignInAdd.current = true;
    setSuggestionStatus('idle');
    router.push('/login' as any);
  }, [user, addSuggestionToCalendar, nextRun, router, leaveFinishedScreen]);

  // Finish adding once sign-in succeeds; the login modal returns to this screen.
  useEffect(() => {
    if (user && pendingSignInAdd.current) {
      pendingSignInAdd.current = false;
      addSuggestionToCalendar();
    }
  }, [user, addSuggestionToCalendar]);

  // Back from the login modal without signing in. The add stays pending in case
  // the session arrives just after the modal closes.
  useFocusEffect(
    useCallback(() => {
      if (pendingSignInAdd.current && !user) setSuggestionStatus('signin_cancelled');
    }, [user]),
  );

  // ── IDLE state ──
  // Auto-start launches skip this pre-run screen so Play goes straight into the workout.
  // Keep it when location permission still needs an in-app prompt.
  if (state.phase === 'idle' && !autoStartPending) {
    // Group intervals by blockNumber for section headers
    const sections: {
      blockNumber: number;
      blockName?: string;
      totalSets: number;
      firstType: string;
      intervals: FlatInterval[];
    }[] = [];
    for (const int of state.intervals) {
      const last = sections[sections.length - 1];
      if (!last || last.blockNumber !== int.blockNumber) {
        sections.push({
          blockNumber: int.blockNumber,
          blockName: int.blockName,
          totalSets: int.totalSets,
          firstType: int.type,
          intervals: [int],
        });
      } else {
        last.intervals.push(int);
      }
    }

    const idleHeader = (
      <View style={styles.idleHeader}>
        <Text style={styles.workoutName} maxFontSizeMultiplier={MaxFontScale.display}>
          {workout.name}
        </Text>
        <Text style={styles.intervalCount}>
          {state.intervals.every((i) => i.openEnded)
            ? 'No set time or distance. Finish whenever you like.'
            : `${state.intervals.length} intervals${
                workout.targetDistanceMeters
                  ? ` · ${formatDistanceShort(workout.targetDistanceMeters, settings.paceUnit)} goal`
                  : ` · ${formatTime(state.intervals.reduce((s, i) => s + i.durationSeconds, 0))}`
              }`}
        </Text>
        {hasDistanceFeature(workout) && (
          <Text style={styles.gpsNote}>📍 GPS will auto-enable for distance-based runs</Text>
        )}
      </View>
    );

    const preRunPanel = (
      <View style={[styles.preRunPanel, large && styles.preRunPanelLarge]}>
        {isFirstRun && (
          <FirstRunCheck
            needsGps={needsGps}
            locationAccess={locationAccess}
            audioCueMode={settings.audioCueMode}
            onTurnOnVoice={handleTurnOnVoice}
            onTestCue={handleTestCue}
          />
        )}
        {capabilities.supportsGps && needsGps && locationAccess && (
          <PreRunLocationCard access={locationAccess} onAllow={handleAllowLocation} />
        )}
        {capabilities.supportsGps && needsGps && locationAccess === 'granted' && (
          <BackgroundLocationCard placement="preRun" />
        )}
        {capabilities.supportsGps && needsGps && locationAccess === 'granted' && gpsReadiness.status !== 'off' && (
          <GpsReadinessIndicator
            status={gpsReadiness.status}
            accuracy={gpsReadiness.accuracy}
            hasSpeed={gpsReadiness.hasSpeed}
          />
        )}
        <PreRunHeartRateCard />
        <TouchableOpacity
          style={styles.runSettingsBtn}
          onPress={() => setSettingsVisible(true)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Workout settings"
        >
          <View style={styles.runSettingsBtnLeft}>
            <Ionicons name="settings-outline" size={18} color={Colors.textSecondary} />
            <View>
              <Text style={styles.runSettingsBtnTitle}>Settings</Text>
              <Text style={styles.runSettingsBtnSub}>
                {AUDIO_MODE_LABELS[settings.audioCueMode] ?? 'Silent'}
                {capabilities.supportsGps ? ` · GPS ${settings.paceTrackingEnabled ? 'on' : 'off'}` : ''}
                {settings.hrRecordEnabled ? ' · HR on' : ''}
              </Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
        </TouchableOpacity>
      </View>
    );

    // With large text the header and settings would leave no room for the
    // preview, so everything but Start/Back scrolls together.
    return (
      <View style={[styles.idleContainer, large && { paddingTop: insets.top + Spacing.md }]}>
        {!large && idleHeader}

        {/* Scrollable workout preview */}
        <ScrollView
          style={styles.idleScroll}
          contentContainerStyle={styles.idleScrollContent}
          showsVerticalScrollIndicator={false}
        >
          {large && idleHeader}
          {sections.map((section) => {
            const sectionColor = intervalColor(section.firstType);
            const sectionLabel =
              section.blockName ||
              section.firstType.charAt(0).toUpperCase() + section.firstType.slice(1);

            return (
              <View key={section.blockNumber} style={styles.sectionBlock}>
                {/* Section header */}
                <View style={styles.sectionHeader}>
                  <View style={[styles.sectionAccent, { backgroundColor: sectionColor }]} />
                  <Text style={styles.sectionTitle}>{sectionLabel}</Text>
                  {section.totalSets > 1 && (
                    <View style={styles.sectionRepeatBadge}>
                      <Text style={styles.sectionRepeatText}>×{section.totalSets}</Text>
                    </View>
                  )}
                </View>

                {/* Intervals in this section */}
                {section.intervals.map((int) => (
                  <React.Fragment key={int.index}>
                    {/* Set divider for repeats */}
                    {int.isFirstInSet && int.setNumber > 1 && (
                      <View style={styles.setDivider}>
                        <View style={styles.setDividerLine} />
                        <Text style={styles.setDividerText}>
                          Set {int.setNumber}
                        </Text>
                        <View style={styles.setDividerLine} />
                      </View>
                    )}
                    <View style={styles.previewRow}>
                      <View
                        style={[
                          styles.previewDot,
                          { backgroundColor: intervalColor(int.type) },
                        ]}
                      />
                      <View style={styles.previewBody}>
                        <View style={styles.previewMainRow}>
                          <Text style={styles.previewLabel}>{int.label}</Text>
                          <Text style={styles.previewTime}>
                            {intervalLengthText(int, settings.paceUnit)}
                          </Text>
                        </View>
                        {(int.targetPace != null || int.targetHeartRate != null) && (
                          <View style={styles.previewTargets}>
                            {int.targetPace != null && (
                              <View style={styles.previewTargetChip}>
                                <Ionicons name="speedometer-outline" size={11} color={Colors.accent} />
                                <Text style={styles.previewTargetText}>
                                  {formatPace(int.targetPace, settings.paceUnit)}
                                </Text>
                              </View>
                            )}
                            {int.targetHeartRate != null && (
                              <View style={styles.previewTargetChip}>
                                <Ionicons name="heart-outline" size={11} color={Colors.danger} />
                                <Text style={styles.previewTargetText}>
                                  {int.targetHeartRate} bpm
                                </Text>
                              </View>
                            )}
                          </View>
                        )}
                      </View>
                    </View>
                  </React.Fragment>
                ))}
              </View>
            );
          })}
          {preRunPanel}
        </ScrollView>

        {/* Static footer */}
        <View style={styles.idleFooter}>
          <TouchableOpacity
            style={[styles.bigStartBtn, large && styles.bigStartBtnLarge]}
            onPress={handleStart}
            activeOpacity={0.8}
            accessibilityRole="button"
          >
            <View style={styles.bigStartInner}>
              <Ionicons name="play" size={22} color={Colors.black} />
              <Text style={styles.bigStartText} maxFontSizeMultiplier={MaxFontScale.display}>
                {verbs.start.toUpperCase()}
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => router.back()}
            accessibilityRole="button"
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Ionicons name="arrow-back" size={16} color={Colors.textMuted} />
              <Text style={styles.backBtnText}>Back</Text>
            </View>
          </TouchableOpacity>
        </View>

        <MidRunSettingsSheet
          visible={settingsVisible}
          settings={settings}
          onUpdate={onUpdateSettings}
          onClose={() => setSettingsVisible(false)}
          supportsGps={capabilities.supportsGps}
        />
      </View>
    );
  }

  // ── FINISHED state ──
  if (state.phase === 'finished') {
    const completedEntry = buildCompletedEntry();
    return (
      <ScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.finishedContent,
          { paddingTop: insets.top + Spacing.lg, paddingBottom: insets.bottom + Spacing.lg },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {moment && completedEntry ? (
          <AchievementMomentCard moment={moment} onShare={() => handleShareRun('achievement')} />
        ) : newRecords.length > 0 || newAwards.length > 0 ? (
          <PrimaryAchievement records={newRecords} awards={newAwards} />
        ) : (
          <>
            <Ionicons
              name="checkmark-circle"
              size={44}
              color={Colors.primary}
              style={styles.doneIcon}
            />
            <Text style={styles.doneTitle} maxFontSizeMultiplier={MaxFontScale.display}>
              {verbs.complete}
            </Text>
          </>
        )}
        <Text style={styles.doneWorkoutName}>{workout.name}</Text>

        <View style={styles.doneStatBlock}>
          <Text style={styles.doneStatLabel}>Total time</Text>
          <Text
            style={styles.doneDuration}
            maxFontSizeMultiplier={MaxFontScale.timer}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {formatTime(Math.floor(state.totalElapsedMs / 1000))}
          </Text>
        </View>

        {capabilities.supportsDistance &&
          (settings.paceTrackingEnabled ||
           hasDistanceFeature(workout) ||
           distanceProgressCuesNeedGps(settings)) &&
          runner.paceState.totalDistanceMeters > 0 && (
            <View style={styles.doneStatBlock}>
              <Text style={styles.doneStatLabel}>Distance</Text>
              <Text style={styles.doneDistance}>
                {formatDistance(
                  runner.paceState.totalDistanceMeters,
                  settings.paceUnit,
                )}
              </Text>
            </View>
          )}

        {/* GPS context note when distance wasn't recorded */}
        {capabilities.supportsGps &&
          needsGps &&
          runner.paceState.totalDistanceMeters === 0 &&
          locationAccess === 'blocked' && (
          <Text style={styles.doneGpsNote}>
            Distance wasn't recorded because location access was off during this run.
          </Text>
        )}

        <View style={styles.feelSection}>
          <Text style={styles.feelTitle}>How did it feel?</Text>
          <View style={styles.feelRow}>
            {FEEL_OPTIONS.map(({ tag, emoji }) => {
              const active = selectedFeel === tag;
              return (
                <TouchableOpacity
                  key={tag}
                  style={[styles.feelOption, large && styles.feelOptionLarge, active && styles.feelOptionActive]}
                  onPress={() => handleFeelPress(tag)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Felt ${tag}`}
                >
                  <Text style={styles.feelEmoji}>{emoji}</Text>
                  <Text style={[styles.feelLabel, active && styles.feelLabelActive]}>
                    {tag}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {completedEntry && sharedFrom?.result ? (
          <SharedResultComparison
            sharedFrom={{ ...sharedFrom, result: sharedFrom.result }}
            mine={resultOf(completedEntry)}
            mySplits={completedEntry.splits}
            paceUnit={settings.paceUnit}
            onReply={() => handleShareRun('challenge')}
          />
        ) : completedEntry && runCounts ? (
          <PostRunShareCard
            achievement={!moment && (newRecords.length > 0 || newAwards.length > 0)}
            onShare={() => handleShareRun('results')}
          />
        ) : null}

        {user && (
          <RunReviewCard placement="finished" planWorkoutId={sessionMeta?.planWorkoutId} />
        )}

        {nextRun && (
          <NextRunSuggestionCard
            suggestion={nextRun}
            signedIn={!!user}
            status={suggestionStatus}
            onAdd={handleAddSuggestion}
            repeatWorkoutName={repeatWorkout?.configuration?.name || repeatWorkout?.workoutName}
            onRepeat={repeatWorkout?.configuration ? () => {
              hapticTap();
              track('home_repeat_last_tapped', { surface: 'post_run_suggestion' });
              const draft = { ...repeatWorkout.configuration!, id: generateId(), updatedAt: Date.now() };
              setTempWorkout(draft, { source: 'post_run_repeat', templateId: repeatWorkout.templateId });
              leaveFinishedScreen();
              router.replace(`/workout/ready/${draft.id}`);
            } : undefined}
          />
        )}

        {autoUploadEnabled && completedEntry && canExportCompletedWorkout(completedEntry) ? (
          <View style={styles.stravaAutoRow}>
            <Ionicons name="sync-outline" size={16} color={STRAVA_ORANGE} />
            <Text style={styles.stravaAutoText}>Uploads to Strava when you're done</Text>
          </View>
        ) : (
          completedEntry && (
            <StravaPushButton
              completedEntryId={completedEntry.id}
              workoutName={completedEntry.workoutName}
              workoutId={completedEntry.workoutId}
              completedAt={completedEntry.completedAt}
              totalDurationMs={completedEntry.totalDurationMs}
              totalDistanceMeters={completedEntry.totalDistanceMeters}
              route={completedEntry.route}
              splits={completedEntry.splits}
              heartRate={completedEntry.heartRate}
              configuration={completedEntry.configuration}
              activityType={completedEntry.activityType}
              tags={completedEntry.tags}
            />
          )
        )}

        <TouchableOpacity
          style={styles.doneBtn}
          onPress={handleFinishedDone}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <Text style={styles.doneBtnText} maxFontSizeMultiplier={MaxFontScale.display}>Done</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.detailsLink}
          onPress={handleViewDetails}
          activeOpacity={0.7}
          accessibilityRole="link"
        >
          <Text style={styles.detailsLinkText}>View workout details</Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.textSecondary} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.discardBtn}
          onPress={handleDiscardWorkout}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Discard workout"
          accessibilityHint="Removes this workout from history and statistics"
        >
          <Ionicons name="trash-outline" size={16} color={Colors.danger} />
          <Text style={styles.discardBtnText}>{DISCARD_WORKOUT_COPY.action}</Text>
        </TouchableOpacity>
        {shareSheet}
      </ScrollView>
    );
  }

  // ── RUNNING / PAUSED state ──
  return (
    <View style={[styles.container, { borderTopColor: color, borderTopWidth: 4, paddingTop: insets.top + Spacing.md }]}>
      {/* Top info bar */}
      <View style={styles.topBar}>
        <Text style={[styles.topBarText, styles.topBarName]} numberOfLines={large ? 2 : 1}>
          {workout.name}
        </Text>
        <Text style={styles.topBarText}>{runner.intervalNumber}</Text>
      </View>

      {/* Workout complete banner during free-run continuation */}
      {runner.isInFreeRun && (
        <View style={styles.freeRunBanner}>
          <Ionicons name="checkmark-circle" size={14} color={Colors.primary} />
          <Text style={styles.freeRunBannerText}>
            {classification === 'indoor_cycling'
              ? 'Workout complete \u2014 additional riding'
              : classification === 'running'
                ? 'Workout complete \u2014 additional running'
                : 'Workout complete'}
          </Text>
        </View>
      )}

      {/* Fills the screen at default sizes; scrolls when large text needs more room. */}
      <ScrollView
        style={styles.runScroll}
        contentContainerStyle={styles.runScrollContent}
        showsVerticalScrollIndicator={false}
      >
        {runner.roundLabel ? (
          <Text style={styles.roundLabel}>{runner.roundLabel}</Text>
        ) : null}

        {/* Main timer — or distance display for distance-based intervals */}
        <View style={[styles.timerArea, large && styles.timerAreaLarge]}>
          {runner.isOpenEnded ? (
            <View style={styles.distanceTimerArea}>
              <Text style={styles.distLabel} maxFontSizeMultiplier={MaxFontScale.display} numberOfLines={2}>
                {runner.currentLabel}
              </Text>
              <Text
                style={[styles.distRemaining, { color }]}
                maxFontSizeMultiplier={MaxFontScale.timer}
                numberOfLines={1}
                adjustsFontSizeToFit
                accessibilityLabel={`${formatTime(runner.intervalElapsedSeconds)} elapsed`}
              >
                {formatTime(runner.intervalElapsedSeconds)}
              </Text>
              <Text style={styles.distSubLabel}>elapsed</Text>
            </View>
          ) : runner.isDistanceInterval ? (
            <View style={styles.distanceTimerArea}>
              <Text style={styles.distLabel} maxFontSizeMultiplier={MaxFontScale.display}>
                {runner.currentLabel}
              </Text>
              <Text
                style={[styles.distRemaining, { color }]}
                maxFontSizeMultiplier={MaxFontScale.timer}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatDistanceShort(runner.intervalDistanceRemaining ?? 0, settings.paceUnit)}
              </Text>
              <Text style={styles.distSubLabel}>remaining</Text>
              <Text
                style={styles.distElapsed}
                maxFontSizeMultiplier={MaxFontScale.display}
                accessibilityLabel={`${formatTime(runner.elapsedSeconds)} elapsed`}
              >
                {formatTime(runner.elapsedSeconds)}
              </Text>
              <Text style={styles.distSubLabel}>elapsed</Text>
            </View>
          ) : (
            <Timer
              remainingSeconds={
                autoStartPending && state.intervals[0] && !isUntimedInterval(state.intervals[0])
                  ? state.intervals[0].durationSeconds
                  : runner.remaining
              }
              intervalType={runner.currentType}
              label={runner.currentLabel}
            />
          )}
        </View>

        {runner.upNextLabel ? (
          <Text style={styles.upNextLabel}>Up next  {runner.upNextLabel}</Text>
        ) : null}

        {/* Progress bar */}
        {!runner.isOpenEnded && (
          <View style={styles.progressArea}>
            <IntervalProgress
              progress={autoStartPending ? 0 : runner.progress}
              intervalType={runner.currentType}
            />
          </View>
        )}

        {/* Status indicators */}
        <RunStatusStrip
          gps={
            !capabilities.supportsGps || !needsGps ? null
              : runner.isPaceTracking
                ? runner.paceState.currentPaceMinPerMile != null ? 'tracking' : 'acquiring'
                : 'denied'
          }
          hr={runner.heartRate ? (runner.heartRate.bpm != null ? 'connected' : 'waiting') : null}
          voice={settings.audioCueMode === 'voice' || settings.audioCueMode === 'both'}
        />

        {/* Workout distance target progress — hidden for activities without distance */}
        {capabilities.supportsDistance && runner.workoutDistanceTarget != null && (
          <View style={styles.distTargetBar}>
            <View style={styles.distTargetInfo}>
              <Text style={styles.distTargetLabel}>DISTANCE GOAL</Text>
              <Text style={styles.distTargetValue}>
                {formatDistanceShort(runner.paceState.totalDistanceMeters, settings.paceUnit)}
                {' / '}
                {formatDistanceShort(runner.workoutDistanceTarget, settings.paceUnit)}
              </Text>
            </View>
            {/* The distance and open-ended interval displays already show the clock */}
            {!runner.isDistanceInterval && !runner.isOpenEnded && (
              <View style={styles.distTargetInfo}>
                <Text style={styles.distTargetLabel}>ELAPSED</Text>
                <Text style={styles.distTargetValue}>{formatTime(runner.elapsedSeconds)}</Text>
              </View>
            )}
            <View style={styles.distProgressTrack}>
              <View
                style={[
                  styles.distProgressFill,
                  {
                    width: `${Math.min(100, (runner.paceState.totalDistanceMeters / runner.workoutDistanceTarget) * 100)}%`,
                  },
                ]}
              />
            </View>
          </View>
        )}

        {/* Pace display (when tracking) — hidden for activities without GPS */}
        {capabilities.supportsGps &&
          (settings.paceTrackingEnabled ||
           hasDistanceFeature(workout) ||
           distanceProgressCuesNeedGps(settings)) &&
          runner.isPaceTracking && (
          <PaceDisplay
            paceState={runner.paceState}
            paceUnit={settings.paceUnit}
            targetPace={getCurrentInterval(state)?.targetPace}
          />
        )}

        {/* GPS-off banner: shown when GPS is needed but location is denied */}
        {capabilities.supportsGps &&
          needsGps &&
          !runner.isPaceTracking &&
          locationAccess &&
          locationAccess !== 'granted' && (
          <GpsOffBanner />
        )}

        {capabilities.supportsGps &&
          needsGps &&
          runner.isDistanceInterval &&
          state.phase === 'running' &&
          !runner.isPaceTracking &&
          runner.intervalElapsedSeconds >= 20 && (
          <DistanceStuckBanner onSkip={runner.skip} />
        )}

        {runner.heartRate?.connection === 'lost' && (
          <HrLostBanner />
        )}

        {runner.heartRate && (
          <View style={styles.hrLive}>
            <HeartRateBadge bpm={runner.heartRate.bpm} connection={runner.heartRate.connection} />
          </View>
        )}

        {/* Workout timeline */}
        <WorkoutTimeline
          intervals={state.intervals.filter((i) => !i.freeRunContinuation)}
          currentIndex={runner.isInFreeRun ? state.intervals.length : state.currentIndex}
          paceUnit={settings.paceUnit}
        />

        {/* Total remaining */}
        {runner.isInFreeRun ? null
          : runner.workoutDistanceTarget != null && runner.workoutDistanceRemaining != null ? (
          <Text style={styles.totalRemaining}>
            {formatDistanceShort(runner.workoutDistanceRemaining, settings.paceUnit)} to go
          </Text>
        ) : (runner.totalRemaining > 0 || !runner.isOpenEnded) && (
          <Text style={styles.totalRemaining}>
            {formatTime(runner.totalRemaining)} remaining
          </Text>
        )}
      </ScrollView>

      {/* Mute banner (shown when audio is muted via the new mute system) */}
      {runner.audioMute.allMuted && (
        <TouchableOpacity
          style={styles.muteBanner}
          onPress={() => { hapticTap(); setAudioSheetVisible(true); }}
          activeOpacity={0.7}
        >
          <Ionicons name="volume-mute" size={14} color={Colors.warning} />
          <Text style={styles.muteBannerText}>Audio muted</Text>
          <Text style={styles.muteBannerAction}>Tap to manage</Text>
        </TouchableOpacity>
      )}

      {/* Controls */}
      <View
        style={[
          styles.controls,
          large && { paddingTop: Spacing.sm },
          { paddingBottom: Math.max(large ? Spacing.lg : Spacing.xxl, insets.bottom + Spacing.md) },
        ]}
      >
        {state.phase === 'running' || autoStartPending ? (
          <>
            {/* Audio settings */}
            <View style={styles.controlGroup}>
              <TouchableOpacity
                style={[styles.controlBtn, styles.sideBtn]}
                onPress={() => {
                  hapticTap();
                  runner.noteSettingsOpened();
                  setAudioSheetVisible(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Audio settings"
              >
                <Ionicons
                  name={runner.audioMute.allMuted || isMuted ? 'volume-mute' : 'volume-high'}
                  size={22}
                  color={runner.audioMute.allMuted ? Colors.warning : Colors.textPrimary}
                />
              </TouchableOpacity>
              <Text style={styles.controlLabel}>Audio settings</Text>
            </View>

            {/* Pause */}
            <View style={styles.controlGroup}>
              <TouchableOpacity
                style={[styles.controlBtn, styles.pauseBtn]}
                onPress={() => {
                  hapticTap();
                  runner.pause();
                }}
                accessibilityRole="button"
                accessibilityLabel="Pause"
              >
                <Ionicons name="pause" size={32} color={Colors.black} />
              </TouchableOpacity>
              <Text style={styles.controlLabel}>Pause</Text>
            </View>

            {/* Edit workout / Next segment */}
            <View style={styles.controlGroup}>
              <TouchableOpacity
                style={[styles.controlBtn, styles.sideBtn]}
                onPress={() => {
                  hapticTap();
                  if (finishesRun || advancesOpenEnded) {
                    runner.skip();
                  } else {
                    runner.noteSettingsOpened();
                    setEditSheetVisible(true);
                  }
                }}
                onLongPress={finishesRun || advancesOpenEnded ? undefined : () => {
                  hapticTap();
                  runner.skip();
                }}
                accessibilityRole="button"
                accessibilityLabel={finishesRun ? verbs.finish : advancesOpenEnded ? nextStartLabel : 'Edit workout'}
              >
                <Ionicons
                  name={finishesRun ? 'flag' : advancesOpenEnded ? 'play-skip-forward' : 'create-outline'}
                  size={22}
                  color={Colors.textPrimary}
                />
              </TouchableOpacity>
              <Text style={styles.controlLabel}>
                {finishesRun ? 'Finish' : advancesOpenEnded ? nextStartLabel : 'Edit workout'}
              </Text>
            </View>
          </>
        ) : (
          <>
            {/* Finish */}
            <View style={styles.controlGroup}>
              <TouchableOpacity
                style={[styles.controlBtn, styles.finishBtn]}
                onPress={() => {
                  hapticTap();
                  handleStop();
                }}
                accessibilityRole="button"
                accessibilityLabel="Finish workout"
              >
                <Ionicons name="stop" size={28} color={Colors.textPrimary} />
              </TouchableOpacity>
              <Text style={styles.controlLabel}>Finish</Text>
            </View>

            {/* Resume */}
            <View style={styles.controlGroup}>
              <TouchableOpacity
                style={[styles.controlBtn, styles.resumeBtn]}
                onPress={() => {
                  hapticTap();
                  runner.resume();
                }}
                accessibilityRole="button"
                accessibilityLabel="Resume"
              >
                <Ionicons name="play" size={32} color={Colors.black} />
              </TouchableOpacity>
              <Text style={styles.controlLabel}>Resume</Text>
            </View>

            {/* Edit workout */}
            <View style={styles.controlGroup}>
              <TouchableOpacity
                style={[styles.controlBtn, styles.sideBtn]}
                onPress={() => {
                  hapticTap();
                  runner.noteSettingsOpened();
                  setEditSheetVisible(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Edit workout"
              >
                <Ionicons name="create-outline" size={22} color={Colors.textPrimary} />
              </TouchableOpacity>
              <Text style={styles.controlLabel}>Edit workout</Text>
            </View>
          </>
        )}
      </View>

      {/* Bottom sheets */}
      <MidRunAudioSheet
        visible={audioSheetVisible}
        onClose={() => setAudioSheetVisible(false)}
        audioMute={runner.audioMute}
        onMute={runner.setAudioMute}
        onUnmute={runner.clearAudioMute}
        onToggleCategory={runner.toggleCategoryMute}
        settings={settings}
        onUpdateSettings={onUpdateSettings}
      />
      <EditWorkoutSheet
        visible={editSheetVisible}
        onClose={() => setEditSheetVisible(false)}
        state={state}
        paceUnit={settings.paceUnit}
        isPaused={state.phase === 'paused'}
        onExtendCurrent={runner.extendCurrentSegment}
        onUpdateTargets={runner.updateSegmentTargets}
        onUpdateMatching={runner.updateMatchingUpcoming}
        onDeleteUpcoming={runner.deleteUpcoming}
        onDuplicateSegment={runner.duplicateSegment}
        onAppendSegment={runner.appendSegment}
        onSkip={runner.skip}
        onPause={runner.pause}
      />
    </View>
  );
}

// ── Mid-Run Settings Sheet ────────────────────────────────────────────

const AUDIO_MODES: {
  value: AudioCueMode;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
}[] = [
  { value: 'beeps', label: 'Beeps', icon: 'notifications-outline' },
  { value: 'voice', label: 'Voice', icon: 'volume-high-outline' },
  { value: 'both', label: 'Both', icon: 'volume-medium-outline' },
  { value: 'silent', label: 'Silent', icon: 'volume-mute-outline' },
];

const WARNING_OPTIONS = [3, 5, 10, 15, 30];

const HR_ANNOUNCE_OPTIONS: { value: HrAnnouncementFrequency; label: string }[] = [
  { value: 60, label: '1 min' },
  { value: 120, label: '2 min' },
  { value: 300, label: '5 min' },
];

const PACE_CUE_OPTIONS: { value: PaceCueFrequency; label: string }[] = [
  { value: 0, label: 'Off' },
  { value: 15, label: '15s' },
  { value: 30, label: '30s' },
  { value: 60, label: '1 min' },
  { value: 120, label: '2 min' },
];

const TIME_ANNOUNCE_OPTIONS: { value: TimeRemainingInterval; label: string }[] = [
  { value: 0, label: 'Off' },
  { value: 15, label: '15s' },
  { value: 30, label: '30s' },
  { value: 60, label: '1 min' },
  { value: 120, label: '2 min' },
];

function MidRunSettingsSheet({
  visible,
  settings,
  onUpdate,
  onClose,
  supportsGps = true,
}: {
  visible: boolean;
  settings: AppSettings;
  onUpdate: (partial: Partial<AppSettings>) => Promise<void>;
  onClose: () => void;
  supportsGps?: boolean;
}) {
  const large = useLargeText();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={sheetStyles.overlay}>
        <TouchableOpacity style={sheetStyles.backdrop} onPress={onClose} activeOpacity={1} />
        <SheetContainer style={[sheetStyles.sheet, large && sheetStyles.sheetLarge]} onDismiss={onClose}>
          <View style={sheetStyles.header}>
            <Text style={sheetStyles.headerTitle} maxFontSizeMultiplier={MaxFontScale.display}>
              Settings
            </Text>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Close settings"
            >
              <Ionicons name="close" size={24} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={sheetStyles.scrollView}
            contentContainerStyle={sheetStyles.scrollContent}
            showsVerticalScrollIndicator={false}
            bounces={false}
          >
            {/* ── Audio Cues ── */}
            <CollapsibleSection
              title="Audio Cues"
              icon="volume-high-outline"
              summary={
                AUDIO_MODES.find((m) => m.value === settings.audioCueMode)?.label
                + (settings.hapticEnabled ? ' · Haptic' : '')
              }
              defaultExpanded
            >
              <View style={sheetStyles.chipRow}>
                {AUDIO_MODES.map((mode) => (
                  <TouchableOpacity
                    key={mode.value}
                    style={[
                      sheetStyles.chip,
                      settings.audioCueMode === mode.value && sheetStyles.chipActive,
                    ]}
                    onPress={() => {
                      hapticTap();
                      onUpdate({ audioCueMode: mode.value });
                    }}
                    activeOpacity={0.7}
                  >
                    <Ionicons
                      name={mode.icon}
                      size={14}
                      color={
                        settings.audioCueMode === mode.value
                          ? Colors.primary
                          : Colors.textSecondary
                      }
                    />
                    <Text
                      style={[
                        sheetStyles.chipLabel,
                        settings.audioCueMode === mode.value && sheetStyles.chipLabelActive,
                      ]}
                    >
                      {mode.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {settings.audioCueMode !== 'silent' && (
                <View style={sheetStyles.musicRow}>
                  <Text style={sheetStyles.toggleLabel}>Music during cues</Text>
                  <View style={sheetStyles.musicChips}>
                    {([
                      { value: 'mix' as AudioInterruptionMode, label: 'Mix' },
                      { value: 'duck' as AudioInterruptionMode, label: 'Lower' },
                      { value: 'pause' as AudioInterruptionMode, label: 'Pause' },
                    ]).map((opt) => {
                      const active = settings.audioInterruptionMode === opt.value;
                      return (
                        <TouchableOpacity
                          key={opt.value}
                          style={[sheetStyles.musicChip, active && sheetStyles.musicChipActive]}
                          onPress={() => { hapticTap(); onUpdate({ audioInterruptionMode: opt.value }); }}
                          activeOpacity={0.7}
                        >
                          <Text style={[sheetStyles.musicChipLabel, active && sheetStyles.musicChipLabelActive]}>
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}

              <View style={sheetStyles.toggleRow}>
                <Text style={sheetStyles.toggleLabel}>Haptic feedback</Text>
                <Switch
                  value={settings.hapticEnabled}
                  onValueChange={(v) => {
                    if (v) hapticTap();
                    onUpdate({ hapticEnabled: v });
                  }}
                  trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
                  thumbColor={Colors.white}
                />
              </View>
            </CollapsibleSection>

            {/* ── Countdown Warnings ── */}
            <CollapsibleSection
              title="Countdown Warnings"
              icon="timer-outline"
              summary={
                settings.countdownWarningSeconds
                  .slice()
                  .sort((a, b) => a - b)
                  .map((s) => `${s}s`)
                  .join(', ')
              }
            >
              <View style={sheetStyles.chipRow}>
                {WARNING_OPTIONS.map((sec) => {
                  const isSelected = settings.countdownWarningSeconds.includes(sec);
                  return (
                    <TouchableOpacity
                      key={sec}
                      style={[
                        sheetStyles.chip,
                        isSelected && sheetStyles.chipActive,
                      ]}
                      onPress={() => {
                        hapticTap();
                        let next: number[];
                        if (isSelected) {
                          next = settings.countdownWarningSeconds.filter((s) => s !== sec);
                        } else {
                          next = [...settings.countdownWarningSeconds, sec].sort((a, b) => a - b);
                        }
                        if (next.length === 0) return;
                        onUpdate({ countdownWarningSeconds: next });
                      }}
                      activeOpacity={0.7}
                    >
                      {isSelected && (
                        <Ionicons name="checkmark" size={12} color={Colors.primary} />
                      )}
                      <Text
                        style={[
                          sheetStyles.chipLabel,
                          isSelected && sheetStyles.chipLabelActive,
                        ]}
                      >
                        {sec}s
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </CollapsibleSection>

            {/* ── Interval Progress Announcements ── */}
            <CollapsibleSection
              title="Interval Progress Announcements"
              icon="bar-chart-outline"
              summary={(() => {
                const basis = settings.progressCueBasis;
                if (basis === 'distance')
                  return settings.progressCueDistance === 'off'
                    ? 'Off'
                    : `Every ${cueDistanceLabel(settings.progressCueDistance, settings.paceUnit)}`;
                if (basis === 'time')
                  return settings.timeRemainingInterval === 0
                    ? 'Off'
                    : `Every ${TIME_ANNOUNCE_OPTIONS.find((o) => o.value === settings.timeRemainingInterval)?.label ?? settings.timeRemainingInterval + 's'}`;
                return 'Auto';
              })()}
            >
              <Text style={sheetStyles.sectionSub}>
                {!supportsGps
                  ? 'Announce elapsed time during intervals.'
                  : settings.progressCueBasis === 'auto'
                    ? 'Elapsed time in timed intervals and Free Runs, distance and time in distance intervals. Pace is set separately below.'
                    : settings.progressCueBasis === 'distance'
                      ? 'Announce distance covered during each interval. Pace is set separately below.'
                      : 'Announce elapsed time during intervals. Pace is set separately below.'}
              </Text>
              {/* Basis toggle hidden for indoor activities — distance is not available */}
              {supportsGps && (
                <CueBasisToggle
                  value={settings.progressCueBasis}
                  options={PROGRESS_CUE_BASES}
                  onChange={(progressCueBasis) => onUpdate({ progressCueBasis })}
                />
              )}
              {supportsGps && settings.progressCueBasis === 'auto' && (
                <Text style={sheetStyles.stepLabel}>{AUTO_TIME_STEP_LABEL}</Text>
              )}
              {(!supportsGps || settings.progressCueBasis !== 'distance') && (
                <View style={sheetStyles.chipRow}>
                  {TIME_ANNOUNCE_OPTIONS.map((opt) => (
                    <TouchableOpacity
                      key={opt.value}
                      style={[
                        sheetStyles.chip,
                        settings.timeRemainingInterval === opt.value && sheetStyles.chipActive,
                      ]}
                      onPress={() => {
                        hapticTap();
                        onUpdate({ timeRemainingInterval: opt.value });
                      }}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          sheetStyles.chipLabel,
                          settings.timeRemainingInterval === opt.value && sheetStyles.chipLabelActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              {supportsGps && settings.progressCueBasis === 'auto' && (
                <Text style={sheetStyles.stepLabel}>{AUTO_DISTANCE_STEP_LABEL}</Text>
              )}
              {supportsGps && settings.progressCueBasis !== 'time' && (
                <CueDistanceChips
                  value={settings.progressCueDistance}
                  unit={settings.paceUnit}
                  onChange={(progressCueDistance) => onUpdate({ progressCueDistance })}
                />
              )}
            </CollapsibleSection>

            {/* ── Pace — hidden for activities without GPS ── */}
            {supportsGps && <CollapsibleSection
              title="Pace"
              icon="speedometer-outline"
              summary={
                !settings.paceTrackingEnabled
                  ? 'Off'
                  : settings.paceCueBasis === 'distance'
                    ? `GPS · Every ${cueDistanceLabel(settings.paceCueDistance, settings.paceUnit)}`
                    : settings.paceCueFrequency === 0
                      ? 'GPS · Cues off'
                      : `GPS · Every ${PACE_CUE_OPTIONS.find((o) => o.value === settings.paceCueFrequency)?.label ?? settings.paceCueFrequency + 's'}`
              }
            >
              <View style={sheetStyles.toggleRow}>
                <Text style={sheetStyles.toggleLabel}>GPS pace tracking</Text>
                <Switch
                  value={settings.paceTrackingEnabled}
                  onValueChange={(v) => {
                    hapticTap();
                    onUpdate({ paceTrackingEnabled: v });
                  }}
                  trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
                  thumbColor={Colors.white}
                />
              </View>

              {settings.paceTrackingEnabled && (
                <>
                  <View style={sheetStyles.chipRow}>
                    <TouchableOpacity
                      style={[
                        sheetStyles.chip,
                        settings.paceUnit === 'minPerMile' && sheetStyles.chipActive,
                      ]}
                      onPress={() => {
                        hapticTap();
                        onUpdate({ paceUnit: 'minPerMile' });
                      }}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          sheetStyles.chipLabel,
                          settings.paceUnit === 'minPerMile' && sheetStyles.chipLabelActive,
                        ]}
                      >
                        Miles
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        sheetStyles.chip,
                        settings.paceUnit === 'minPerKm' && sheetStyles.chipActive,
                      ]}
                      onPress={() => {
                        hapticTap();
                        onUpdate({ paceUnit: 'minPerKm' });
                      }}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          sheetStyles.chipLabel,
                          settings.paceUnit === 'minPerKm' && sheetStyles.chipLabelActive,
                        ]}
                      >
                        Kilometers
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <Text style={sheetStyles.sectionSub}>
                    {settings.paceCueBasis === 'auto'
                      ? 'Pace by time in timed intervals and Free Runs, by distance in distance intervals. Choose By distance to hear pace every distance on every run.'
                      : settings.paceCueBasis === 'distance'
                        ? 'Announce pace each time you cover this distance, on every run'
                        : 'Announce pace on this timer, on every run'}
                  </Text>
                  <CueBasisToggle
                    value={settings.paceCueBasis}
                    options={PROGRESS_CUE_BASES}
                    onChange={(paceCueBasis) => onUpdate({ paceCueBasis })}
                  />
                  {settings.paceCueBasis === 'auto' && (
                    <Text style={sheetStyles.stepLabel}>{AUTO_TIME_STEP_LABEL}</Text>
                  )}
                  {settings.paceCueBasis !== 'distance' && (
                    <View style={sheetStyles.chipRow}>
                      {PACE_CUE_OPTIONS.map((opt) => (
                        <TouchableOpacity
                          key={opt.value}
                          style={[
                            sheetStyles.chip,
                            settings.paceCueFrequency === opt.value && sheetStyles.chipActive,
                          ]}
                          onPress={() => {
                            hapticTap();
                            onUpdate({ paceCueFrequency: opt.value });
                          }}
                          activeOpacity={0.7}
                        >
                          <Text
                            style={[
                              sheetStyles.chipLabel,
                              settings.paceCueFrequency === opt.value && sheetStyles.chipLabelActive,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                  {settings.paceCueBasis === 'auto' && (
                    <Text style={sheetStyles.stepLabel}>{AUTO_DISTANCE_STEP_LABEL}</Text>
                  )}
                  {settings.paceCueBasis !== 'time' && (
                    <CueDistanceChips
                      value={settings.paceCueDistance}
                      unit={settings.paceUnit}
                      onChange={(paceCueDistance) => onUpdate({ paceCueDistance })}
                    />
                  )}

                  {paceCuesEnabled(settings) && (
                    <View style={sheetStyles.toggleRow}>
                      <Text style={sheetStyles.toggleLabel}>Only with target pace</Text>
                      <Switch
                        value={settings.paceCueOnlyWithTarget}
                        onValueChange={(v) => {
                          hapticTap();
                          onUpdate({ paceCueOnlyWithTarget: v });
                        }}
                        trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
                        thumbColor={Colors.white}
                      />
                    </View>
                  )}
                </>
              )}
            </CollapsibleSection>}

            {/* ── Heart rate ── */}
            <CollapsibleSection
              title="Heart rate"
              icon="heart-outline"
              summary={
                settings.hrMode === 'off'
                  ? 'Off'
                  : [
                      settings.hrAnnounceEnabled ? 'Announcements' : null,
                      settings.hrAlertEnabled ? 'Alerts' : null,
                    ].filter(Boolean).join(' · ') || 'Recording'
              }
            >
              <View style={sheetStyles.toggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={sheetStyles.toggleLabel}>Periodic announcements</Text>
                  <Text style={sheetStyles.toggleHint}>
                    Hear your current heart rate at regular intervals.
                  </Text>
                </View>
                <Switch
                  value={settings.hrAnnounceEnabled}
                  onValueChange={(v) => {
                    hapticTap();
                    onUpdate({ hrAnnounceEnabled: v });
                  }}
                  trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
                  thumbColor={Colors.white}
                />
              </View>
              {settings.hrAnnounceEnabled && (
                <View style={sheetStyles.chipRow}>
                  {HR_ANNOUNCE_OPTIONS.map((opt) => (
                    <TouchableOpacity
                      key={opt.value}
                      style={[
                        sheetStyles.chip,
                        settings.hrAnnouncementFrequency === opt.value && sheetStyles.chipActive,
                      ]}
                      onPress={() => {
                        hapticTap();
                        onUpdate({ hrAnnouncementFrequency: opt.value });
                      }}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={[
                          sheetStyles.chipLabel,
                          settings.hrAnnouncementFrequency === opt.value && sheetStyles.chipLabelActive,
                        ]}
                      >
                        {opt.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              <View style={sheetStyles.toggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={sheetStyles.toggleLabel}>Threshold alerts</Text>
                  <Text style={sheetStyles.toggleHint}>
                    Get notified when you exceed your heart rate target and when you're back within it.
                  </Text>
                </View>
                <Switch
                  value={settings.hrAlertEnabled}
                  onValueChange={(v) => {
                    hapticTap();
                    onUpdate({ hrAlertEnabled: v });
                  }}
                  trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
                  thumbColor={Colors.white}
                />
              </View>
            </CollapsibleSection>

            {/* ── Display ── */}
            <CollapsibleSection
              title="Display"
              icon="phone-portrait-outline"
              summary={settings.keepScreenOn ? 'Screen stays on' : 'Screen dims'}
            >
              <View style={sheetStyles.toggleRow}>
                <Text style={sheetStyles.toggleLabel}>Keep screen on</Text>
                <Switch
                  value={settings.keepScreenOn}
                  onValueChange={(v) => {
                    hapticTap();
                    onUpdate({ keepScreenOn: v });
                  }}
                  trackColor={{ false: Colors.surfaceLight, true: Colors.primaryDim }}
                  thumbColor={Colors.white}
                />
              </View>
            </CollapsibleSection>
          </ScrollView>
        </SheetContainer>
      </View>
    </Modal>
  );
}

const sheetStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    maxHeight: '75%',
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
  },
  sheetLarge: {
    maxHeight: '92%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  headerTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  scrollView: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  sectionSub: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginBottom: Spacing.sm,
    marginTop: Spacing.xs,
  },
  stepLabel: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    fontWeight: '600',
    marginTop: Spacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderColor: Colors.surfaceLight,
    gap: Spacing.xs,
  },
  chipActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary + '18',
  },
  chipLabel: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  chipLabelActive: {
    color: Colors.primary,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.sm,
  },
  toggleLabel: {
    fontSize: FontSize.md,
    color: Colors.textPrimary,
    flex: 1,
    marginRight: Spacing.md,
  },
  toggleHint: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: 2,
  },
  musicRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    padding: Spacing.md,
    borderRadius: BorderRadius.md,
    marginTop: Spacing.sm,
  },
  musicChips: {
    flexDirection: 'row',
    gap: Spacing.xs,
  },
  musicChip: {
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderColor: Colors.surfaceLight,
    backgroundColor: Colors.background,
  },
  musicChipActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary + '18',
  },
  musicChipLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  musicChipLabelActive: {
    color: Colors.primary,
  },
});

// ── Run Status Strip ─────────────────────────────────────────────────

type GpsStatus = 'tracking' | 'acquiring' | 'denied';
type HrStatus = 'connected' | 'waiting';

function RunStatusStrip({
  gps,
  hr,
  voice,
}: {
  gps: GpsStatus | null;
  hr: HrStatus | null;
  voice: boolean;
}) {
  const dots: { label: string; color: string }[] = [];

  if (gps != null) {
    dots.push({
      label: 'GPS',
      color:
        gps === 'tracking' ? Colors.primary
          : gps === 'acquiring' ? Colors.warning
          : '#F87171',
    });
  }
  if (hr != null) {
    dots.push({
      label: 'HR',
      color: hr === 'connected' ? Colors.primary : Colors.warning,
    });
  }
  if (voice) {
    dots.push({ label: 'Voice', color: Colors.primary });
  }

  if (dots.length === 0) return null;

  return (
    <View style={statusStripStyles.container}>
      {dots.map(({ label, color }) => (
        <View key={label} style={statusStripStyles.dot}>
          <View style={[statusStripStyles.circle, { backgroundColor: color }]} />
          <Text style={statusStripStyles.label}>{label}</Text>
        </View>
      ))}
    </View>
  );
}

const statusStripStyles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing.md,
    marginBottom: Spacing.sm,
  },
  dot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  circle: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  label: {
    fontSize: 10,
    color: Colors.textMuted,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
});

// ── GPS Off Banner ───────────────────────────────────────────────────

function GpsOffBanner() {
  return (
    <View style={gpsOffStyles.container}>
      <View style={gpsOffStyles.row}>
        <Ionicons name="navigate-outline" size={16} color={Colors.warning} />
        <Text style={gpsOffStyles.title}>GPS is off</Text>
      </View>
      <Text style={gpsOffStyles.body}>
        Interval timers and audio coaching are still active. Distance and pace aren't being recorded.
      </Text>
      <TouchableOpacity
        style={gpsOffStyles.fixBtn}
        onPress={() => Linking.openSettings()}
        activeOpacity={0.7}
        hitSlop={8}
      >
        <Text style={gpsOffStyles.fixBtnText}>Fix in Settings</Text>
      </TouchableOpacity>
    </View>
  );
}

function DistanceStuckBanner({ onSkip }: { onSkip: () => void }) {
  return (
    <View style={gpsOffStyles.container}>
      <View style={gpsOffStyles.row}>
        <Ionicons name="navigate-outline" size={16} color={Colors.warning} />
        <Text style={gpsOffStyles.title}>Distance isn&apos;t updating</Text>
      </View>
      <Text style={gpsOffStyles.body}>
        This interval advances by distance. Skip it if GPS isn&apos;t available, or restore location access.
      </Text>
      <TouchableOpacity
        style={gpsOffStyles.fixBtn}
        onPress={onSkip}
        activeOpacity={0.7}
        hitSlop={8}
      >
        <Text style={gpsOffStyles.fixBtnText}>Skip interval</Text>
      </TouchableOpacity>
    </View>
  );
}

function HrLostBanner() {
  return (
    <View style={gpsOffStyles.container}>
      <View style={gpsOffStyles.row}>
        <Ionicons name="heart-outline" size={16} color={Colors.warning} />
        <Text style={gpsOffStyles.title}>Heart rate monitor disconnected</Text>
      </View>
      <Text style={gpsOffStyles.body}>
        SplitCue is trying to reconnect. Heart rate guidance will resume when readings return.
      </Text>
    </View>
  );
}

const gpsOffStyles = StyleSheet.create({
  container: {
    backgroundColor: Colors.warning + '14',
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.warning + '30',
    padding: Spacing.md,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  title: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.warning,
  },
  body: {
    fontSize: FontSize.xs,
    color: Colors.textSecondary,
    lineHeight: 18,
  },
  fixBtn: {
    alignSelf: 'flex-end',
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: 4,
    borderRadius: BorderRadius.full,
    backgroundColor: Colors.warning + '20',
    marginTop: Spacing.xs,
  },
  fixBtnText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.warning,
  },
});

// ── Pace Display ─────────────────────────────────────────────────────

function PaceDisplay({
  paceState,
  paceUnit,
  targetPace,
}: {
  paceState: import('../../../src/pace/paceTypes').PaceState;
  paceUnit: import('../../../src/pace/paceTypes').PaceUnit;
  /** Stored in min/mile. */
  targetPace?: number;
}) {
  const large = useLargeText();
  const target = targetPace != null ? paceToUnit(targetPace, paceUnit) : undefined;
  const currentPace =
    paceUnit === 'minPerMile'
      ? paceState.currentPaceMinPerMile
      : paceState.currentPaceMinPerKm;
  const unitLabel = paceUnit === 'minPerMile' ? '/mi' : '/km';
  const paceStr = formatPaceDisplay(currentPace);
  const distStr = formatDistance(paceState.totalDistanceMeters, paceUnit);

  // Determine pace status relative to target
  let statusColor: string = Colors.textSecondary;
  let statusText = '';
  if (target != null && currentPace != null && isFinite(currentPace)) {
    const diff = currentPace - target;
    if (Math.abs(diff) < 0.15) {
      statusColor = Colors.primary;
      statusText = 'On target';
    } else if (diff > 0) {
      statusColor = Colors.danger;
      statusText = 'Behind target';
    } else {
      statusColor = Colors.accent;
      statusText = 'Ahead of target';
    }
  }

  return (
    <View style={paceStyles.container}>
      <View style={[paceStyles.mainRow, large && paceStyles.mainRowLarge]}>
        <View style={[paceStyles.paceCol, large && paceStyles.colLarge]}>
          <Text style={paceStyles.paceLabel}>PACE</Text>
          <Text style={paceStyles.paceValue} maxFontSizeMultiplier={MaxFontScale.display}>
            {paceStr}
            <Text style={paceStyles.paceUnit}> {unitLabel}</Text>
          </Text>
        </View>
        {target != null && (
          <View style={[paceStyles.targetCol, large && paceStyles.colLarge]}>
            <Text style={paceStyles.paceLabel}>TARGET</Text>
            <Text style={[paceStyles.targetValue]}>
              {formatPaceDisplay(target)}
              <Text style={paceStyles.paceUnit}> {unitLabel}</Text>
            </Text>
          </View>
        )}
        <View style={[paceStyles.distCol, large && paceStyles.colLarge]}>
          <Text style={paceStyles.paceLabel}>DIST</Text>
          <Text style={paceStyles.distValue}>{distStr}</Text>
        </View>
      </View>
      {statusText !== '' && (
        <Text style={[paceStyles.statusText, { color: statusColor }]}>
          {statusText}
        </Text>
      )}
    </View>
  );
}

const paceStyles = StyleSheet.create({
  container: {
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
  },
  mainRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  mainRowLarge: {
    flexDirection: 'column',
    alignItems: 'stretch',
    gap: Spacing.sm,
  },
  paceCol: {
    flex: 1,
  },
  colLarge: {
    flex: 0,
    alignItems: 'flex-start',
  },
  targetCol: {
    flex: 1,
    alignItems: 'center',
  },
  distCol: {
    flex: 1,
    alignItems: 'flex-end',
  },
  paceLabel: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    color: Colors.textMuted,
    letterSpacing: 1,
    marginBottom: 2,
  },
  paceValue: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: Colors.primary,
    fontVariant: ['tabular-nums'],
  },
  targetValue: {
    fontSize: FontSize.lg,
    fontWeight: '600',
    color: Colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  paceUnit: {
    fontSize: FontSize.sm,
    fontWeight: '400',
  },
  distValue: {
    fontSize: FontSize.lg,
    fontWeight: '600',
    color: Colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  statusText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    marginTop: Spacing.xs,
    textAlign: 'center',
    letterSpacing: 0.5,
  },
});

// ── Workout Timeline ─────────────────────────────────────────────────

function WorkoutTimeline({
  intervals,
  currentIndex,
  paceUnit,
}: {
  intervals: FlatInterval[];
  currentIndex: number;
  paceUnit: import('../../../src/pace/paceTypes').PaceUnit;
}) {
  const scrollRef = useRef<ScrollView>(null);
  // Row text is capped at MaxFontScale.display, so rows only need to grow that much.
  const rowHeight = useScaledSize(TIMELINE_ROW_HEIGHT, MaxFontScale.display);
  // Keeps the previous interval in view with the current one about a third of the way down.
  const offsetFor = (index: number) =>
    Math.max(0, (index - 1) * rowHeight - 0.3 * (TIMELINE_VISIBLE_ROWS - 1) * rowHeight);

  useEffect(() => {
    if (currentIndex >= 0 && currentIndex < intervals.length) {
      scrollRef.current?.scrollTo({ y: offsetFor(currentIndex), animated: true });
    }
  }, [currentIndex, intervals.length, rowHeight]);

  const renderItem = useCallback(
    (item: FlatInterval, index: number) => {
      const isCompleted = index < currentIndex;
      const isCurrent = index === currentIndex;

      return (
        <View
          key={item.index}
          style={[
            tlStyles.row,
            { height: rowHeight },
            isCurrent && tlStyles.currentRow,
          ]}
        >
          {/* Status indicator */}
          {isCompleted ? (
            <Ionicons name="checkmark" size={14} color={Colors.primary} style={tlStyles.statusIcon} />
          ) : isCurrent ? (
            <Ionicons name="play" size={12} color={Colors.primary} style={tlStyles.statusIcon} />
          ) : (
            <View
              style={[
                tlStyles.dot,
                { backgroundColor: intervalColor(item.type) + '66' },
              ]}
            />
          )}

          {/* Label with optional block name */}
          <Text
            style={[
              tlStyles.label,
              isCompleted && tlStyles.completedText,
              isCurrent && { color: intervalColor(item.type) },
            ]}
            numberOfLines={1}
            maxFontSizeMultiplier={MaxFontScale.display}
          >
            {item.blockName && item.isFirstInSet
              ? `${item.blockName} · ${item.label}`
              : item.label}
          </Text>

          {/* Set indicator */}
          {item.totalSets > 1 && item.isFirstInSet && (
            <Text
              style={[
                tlStyles.setTag,
                isCompleted && tlStyles.completedText,
                isCurrent && { color: intervalColor(item.type) },
              ]}
              maxFontSizeMultiplier={MaxFontScale.display}
            >
              {item.setNumber}/{item.totalSets}
            </Text>
          )}

          {/* Duration or distance */}
          <Text
            style={[
              tlStyles.time,
              isCompleted && tlStyles.completedText,
              isCurrent && { color: intervalColor(item.type) },
            ]}
            maxFontSizeMultiplier={MaxFontScale.display}
          >
            {intervalLengthText(item, paceUnit)}
          </Text>
        </View>
      );
    },
    [currentIndex, paceUnit, rowHeight],
  );

  return (
    <View style={[tlStyles.container, { maxHeight: TIMELINE_VISIBLE_ROWS * rowHeight }]}>
      <ScrollView
        ref={scrollRef}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        contentOffset={{ x: 0, y: offsetFor(currentIndex) }}
      >
        {intervals.map(renderItem)}
      </ScrollView>
    </View>
  );
}

const TIMELINE_ROW_HEIGHT = 32;
const TIMELINE_VISIBLE_ROWS = 5;

const tlStyles = StyleSheet.create({
  container: {
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
  },
  currentRow: {
    backgroundColor: Colors.surfaceLight,
    borderRadius: BorderRadius.sm,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusIcon: {
    width: 14,
    textAlign: 'center',
  },
  label: {
    flex: 1,
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
  },
  setTag: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    fontWeight: '600',
  },
  time: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    fontVariant: ['tabular-nums'],
    minWidth: 40,
    textAlign: 'right',
  },
  completedText: {
    color: Colors.textMuted,
    opacity: 0.5,
  },
});

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
  },
  loadingText: {
    color: Colors.textMuted,
    fontSize: FontSize.lg,
  },
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  // ── Idle ──
  idleContainer: {
    flex: 1,
    backgroundColor: Colors.background,
    paddingTop: 100,
  },
  idleHeader: {
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  idleScroll: {
    flex: 1,
  },
  idleScrollContent: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  idleFooter: {
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.surfaceLight,
  },
  workoutName: {
    fontSize: FontSize.xxl,
    fontWeight: '900',
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  intervalCount: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    marginBottom: Spacing.sm,
  },
  gpsNote: {
    fontSize: FontSize.sm,
    color: Colors.accent,
    marginBottom: Spacing.xl,
    fontWeight: '600',
  },
  sectionBlock: {
    marginBottom: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    overflow: 'hidden',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    backgroundColor: Colors.surfaceLight,
    gap: Spacing.sm,
  },
  sectionAccent: {
    width: 4,
    height: 18,
    borderRadius: 2,
  },
  sectionTitle: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: '800',
    color: Colors.textPrimary,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  sectionRepeatBadge: {
    backgroundColor: Colors.primaryDim,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 2,
    borderRadius: BorderRadius.sm,
  },
  sectionRepeatText: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    color: Colors.primary,
  },
  setDivider: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
  },
  setDividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.textMuted + '44',
  },
  setDividerText: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    fontWeight: '600',
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    gap: Spacing.sm,
  },
  previewDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginTop: 6,
  },
  previewBody: {
    flex: 1,
  },
  previewMainRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  previewLabel: {
    flex: 1,
    fontSize: FontSize.md,
    color: Colors.textPrimary,
  },
  previewTime: {
    fontSize: FontSize.md,
    color: Colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  previewTargets: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginTop: 4,
  },
  previewTargetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: Colors.surfaceLight,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: BorderRadius.sm,
  },
  previewTargetText: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    color: Colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  preRunPanel: {
    alignSelf: 'stretch',
    marginTop: Spacing.sm,
  },
  preRunPanelLarge: {
    alignItems: 'stretch',
  },
  runSettingsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  runSettingsBtnLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
  },
  runSettingsBtnTitle: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  runSettingsBtnSub: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: 1,
  },
  bigStartBtn: {
    backgroundColor: Colors.primary,
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.xxl,
    borderRadius: BorderRadius.xl,
    marginBottom: Spacing.lg,
  },
  bigStartBtnLarge: {
    alignSelf: 'stretch',
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.xs,
  },
  bigStartInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  bigStartText: {
    color: Colors.black,
    fontSize: FontSize.xl,
    fontWeight: '900',
    letterSpacing: 1,
  },
  backBtn: {
    padding: Spacing.md,
  },
  backBtnText: {
    color: Colors.textMuted,
    fontSize: FontSize.md,
  },

  // ── Running / Paused ──
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  topBarText: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  topBarName: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  freeRunBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.xs,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.sm,
    backgroundColor: Colors.primary + '18',
    borderRadius: BorderRadius.md,
  },
  freeRunBannerText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.primary,
    letterSpacing: 0.3,
  },
  muteBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.xs,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.sm,
    backgroundColor: Colors.warning + '18',
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    minHeight: 36,
  },
  muteBannerText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.warning,
    flex: 1,
  },
  muteBannerAction: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    color: Colors.warning,
    opacity: 0.7,
  },
  runScroll: {
    flex: 1,
  },
  runScrollContent: {
    flexGrow: 1,
  },
  timerArea: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  timerAreaLarge: {
    paddingVertical: Spacing.lg,
  },
  progressArea: {
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
  },
  totalRemaining: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    textAlign: 'center',
    marginBottom: Spacing.lg,
    fontVariant: ['tabular-nums'],
  },
  hrLive: {
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  distanceTimerArea: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  distLabel: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginBottom: Spacing.sm,
    textAlign: 'center',
  },
  roundLabel: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textMuted,
    textAlign: 'center',
    marginBottom: Spacing.xs,
  },
  upNextLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  distRemaining: {
    fontSize: FontSize.timer,
    fontWeight: '200',
    fontVariant: ['tabular-nums'],
  },
  distSubLabel: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    marginTop: Spacing.xs,
  },
  distElapsed: {
    fontSize: FontSize.xxl,
    fontWeight: '300',
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
    marginTop: Spacing.md,
  },
  distTargetBar: {
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.md,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
  },
  distTargetInfo: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  distTargetLabel: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    color: Colors.textMuted,
    letterSpacing: 1,
  },
  distTargetValue: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.accent,
    fontVariant: ['tabular-nums'],
  },
  distProgressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.surfaceLight,
    overflow: 'hidden',
  },
  distProgressFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: Colors.accent,
  },
  controls: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.xl,
  },
  controlGroup: {
    alignItems: 'center',
    gap: Spacing.xs,
  },
  controlBtn: {
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: BorderRadius.full,
  },
  controlLabel: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  sideBtn: {
    width: 56,
    height: 56,
    backgroundColor: Colors.surface,
  },
  pauseBtn: {
    width: 80,
    height: 80,
    backgroundColor: Colors.primary,
  },
  finishBtn: {
    width: 72,
    height: 72,
    backgroundColor: Colors.danger,
  },
  resumeBtn: {
    width: 72,
    height: 72,
    backgroundColor: Colors.primary,
  },

  // ── Finished ──
  finishedContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
  },
  feelSection: {
    width: '100%',
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
  },
  feelTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  feelRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  feelOption: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
    borderRadius: BorderRadius.md,
    borderWidth: 1.5,
    borderColor: Colors.surfaceLight,
    backgroundColor: Colors.surface,
    minHeight: 44,
  },
  feelOptionLarge: {
    flexBasis: '45%',
    paddingVertical: Spacing.sm,
  },
  feelOptionActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary + '22',
  },
  feelEmoji: {
    fontSize: 24,
  },
  feelLabel: {
    marginTop: 2,
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  feelLabelActive: {
    color: Colors.primary,
  },
  stravaAutoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    marginBottom: Spacing.md,
  },
  stravaAutoText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  doneIcon: {
    marginBottom: Spacing.sm,
  },
  doneTitle: {
    fontSize: FontSize.xxl,
    fontWeight: '900',
    color: Colors.primary,
    marginBottom: Spacing.xs,
  },
  doneWorkoutName: {
    fontSize: FontSize.lg,
    color: Colors.textSecondary,
    marginBottom: Spacing.md,
  },
  doneStatBlock: {
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  doneStatLabel: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textMuted,
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: Spacing.xs,
  },
  doneDuration: {
    fontSize: FontSize.timer,
    fontWeight: '200',
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  doneDistance: {
    fontSize: FontSize.xl,
    fontWeight: '600',
    color: Colors.accent,
    fontVariant: ['tabular-nums'],
  },
  doneGpsNote: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    textAlign: 'center',
    marginTop: Spacing.xs,
    marginBottom: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    fontStyle: 'italic',
  },
  doneBtn: {
    width: '100%',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.lg,
    marginTop: Spacing.xs,
  },
  doneBtnText: {
    color: Colors.black,
    fontSize: FontSize.lg,
    fontWeight: '800',
  },
  detailsLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: Spacing.md,
    minHeight: 44,
  },
  detailsLinkText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  discardBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: Spacing.md,
    minHeight: 44,
    minWidth: 44,
  },
  discardBtnText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.danger,
  },
});
