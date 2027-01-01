/**
 * Configure Workout screen — session-mode editor.
 *
 * The working configuration is temporary. Unchanged presets and restored
 * baselines leave without writing to My Workouts. Meaningful customizations
 * are retained automatically on dismiss, start, pin, or schedule.
 *
 * Query params:
 *   - id: workout id (loaded from library or temp cache)
 *   - quickStart: QuickStartType — when present, produces a factory draft
 *   - addToDate: YYYY-MM-DD — preselects this date when scheduling
 */

import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  AppState,
} from 'react-native';
import { Stack, useGlobalSearchParams, useRouter, useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { WorkoutDefinition } from '../../../src/workout/workoutTypes';
import { loadWorkouts, onWorkoutsSaved } from '../../../src/workout/workoutStorage';
import { persistConfigureWorkout, unpinConfigureWorkout } from '../../../src/workout/persistConfigureWorkout';
import {
  hasMeaningfulConfigurationChange,
  isValidReusableWorkout,
  resolveConfigurePinState,
  workoutConfigurationsEqual,
} from '../../../src/workout/configurePersistence';
import {
  dismissDisposition,
  dismissRequiresConfirmation,
  shouldConfirmPresetReplace,
  type PersistReason,
} from '../../../src/workout/configureLifecycle';
import {
  clearConfigureDraft,
  saveConfigureDraft,
} from '../../../src/workout/configureDraft';
import { setTempWorkout } from '../../../src/workout/tempWorkoutCache';
import { WorkoutEditorForm } from '../../../src/components/WorkoutEditorForm';
import { QuickStartPresets } from '../../../src/components/QuickStartPresets';
import { presetsForType } from '../../../src/workout/quickStartPresets';
import { ScheduleWorkoutModal } from '../../../src/components/ScheduleWorkoutModal';
import { showAppToast } from '../../../src/components/AppToast';
import { saveQuickStartDefault, fallbackQuickStartName } from '../../../src/workout/quickStartDefaults';
import { Colors, Spacing, FontSize, BorderRadius, MaxFontScale } from '../../../src/constants/theme';
import { track } from '../../../src/analytics/track';
import {
  markConfigEntered,
  markConfigAbandoned,
  configAbandonProps,
} from '../../../src/analytics/sessionJourney';
import { clearMyWorkoutsSelection } from '../../../src/analytics/myWorkoutsTracking';
import { hapticSuccess, hapticTap, hapticWarning } from '../../../src/audio/haptics';
import { useConfigureSession } from '../../../src/workout/configureSession';
import { useAuth } from '../../../src/contexts/AuthContext';
import { useTrainingPlan } from '../../../src/contexts/TrainingPlanContext';
import { scheduleCalendarWorkout } from '../../../src/workout/scheduleCalendarWorkout';
import { isRecurringOccurrenceId, type RecurrenceRule } from '../../../src/workout/workoutRecurrence';
import { RecurringScopeSheet, type RecurringScope } from '../../../src/components/RecurringScopeSheet';
import { requestCalendarDate } from '../../../src/navigation/calendarFocus';
import { activityCalendarHref, activityMyWorkoutsHref } from '../../../src/navigation/activityRoutes';

const DRAFT_DEBOUNCE_MS = 120;

function hideHeaderRight() {
  return null;
}

/**
 * Owns leave interception so prevent-remove context updates do not re-render
 * the configure screen that sets Stack.Screen options.
 */
function ConfigureLeaveGuard({
  preventRemove,
  onPreventedRemove,
  onLeave,
}: {
  preventRemove: boolean;
  onPreventedRemove: (action: unknown) => void;
  onLeave: () => void;
}) {
  const navigation = useNavigation();
  const onPreventedRemoveRef = useRef(onPreventedRemove);
  const onLeaveRef = useRef(onLeave);
  onPreventedRemoveRef.current = onPreventedRemove;
  onLeaveRef.current = onLeave;

  usePreventRemove(preventRemove, ({ data }) => {
    onPreventedRemoveRef.current(data.action);
  });

  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (event) => {
      if (event.defaultPrevented) return;
      onLeaveRef.current();
    });
    return unsubscribe;
  }, [navigation]);

  return null;
}

function confirmDropUnmapped(): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      'Some workouts no longer match',
      'A few individually changed workouts no longer fit this schedule. Continue and remove those changes?',
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Continue', onPress: () => resolve(true) },
      ],
    );
  });
}

export default function ConfigureWorkoutScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const search = useGlobalSearchParams<{ id?: string; quickStart?: string; addToDate?: string }>();
  const { user } = useAuth();
  const {
    ensurePlan,
    refresh: refreshPlan,
    moveWorkout,
    planWorkouts,
    recurrences,
    updateWorkoutData,
    updateRecurringSeries,
  } = useTrainingPlan();
  const {
    workout,
    original,
    comparisonBaseline,
    sessionKey,
    meta,
    latestRef,
    baselineRef,
    quickStart,
    heading,
    setWorkout,
    setComparisonBaseline,
    paceUnit,
  } = useConfigureSession();
  const committedRef = useRef(false);
  const allowLeaveRef = useRef(false);
  const pendingLeaveRef = useRef<(() => void) | null>(null);
  const [allowLeave, setAllowLeave] = useState(false);
  const finalizingRef = useRef(false);
  const busyRef = useRef(false);
  const customizedTrackedRef = useRef(false);
  const analyticsRef = useRef({ quickStart, source: meta.source });
  analyticsRef.current = { quickStart, source: meta.source };
  const [busy, setBusy] = useState(false);
  const [scheduleVisible, setScheduleVisible] = useState(false);
  const [editScopeVisible, setEditScopeVisible] = useState(false);
  const pendingApplyRef = useRef<((scope: RecurringScope) => Promise<void>) | null>(null);
  const scheduledPlanWorkout = meta.planWorkoutId
    ? planWorkouts.find((item) => item.id === meta.planWorkoutId)
    : undefined;
  const scheduledRecurrence = scheduledPlanWorkout?.recurrence_id
    ? recurrences.find((item) => item.id === scheduledPlanWorkout.recurrence_id)
    : undefined;
  const isRecurringOccurrence = isRecurringOccurrenceId(meta.planWorkoutId);
  const [pinned, setPinned] = useState(!!original?.isFavorite);
  const [pinnedWorkoutId, setPinnedWorkoutId] = useState<string | null>(null);
  const sourceTemplateIdRef = useRef<string | undefined>(undefined);
  const isScheduledOccurrence = !!meta.planWorkoutId;
  const sessionKeyRef = useRef(sessionKey);
  sessionKeyRef.current = sessionKey;

  useEffect(() => {
    markConfigEntered();
    return () => {
      if (!committedRef.current && markConfigAbandoned()) {
        clearMyWorkoutsSelection();
        track('workout_config_abandoned', {
          ...configAbandonProps(),
          quick_start_type: analyticsRef.current.quickStart,
          workout_source: analyticsRef.current.source,
        });
      }
    };
  }, []);

  const handleChange = useCallback((updated: WorkoutDefinition) => {
    const current = latestRef.current;
    if (current && workoutConfigurationsEqual(current, updated)) return;
    setWorkout(updated);
  }, [latestRef, setWorkout]);

  const openBlock = useCallback((blockId: string) => {
    router.push({
      pathname: '/workout/configure/block/[blockId]',
      params: {
        blockId,
        ...(search.id ? { id: search.id } : {}),
        ...(quickStart ? { quickStart: search.quickStart } : {}),
      },
    } as any);
  }, [router, search.id, search.quickStart]);

  const currentWorkout = useCallback((): WorkoutDefinition | null => {
    const raw = latestRef.current ?? workout;
    if (!raw) return null;
    if (!raw.name.trim() && meta.quickStartType) {
      return { ...raw, name: fallbackQuickStartName(meta.quickStartType) };
    }
    if (!raw.name.trim()) {
      return { ...raw, name: 'Custom workout' };
    }
    return raw;
  }, [latestRef, workout, meta.quickStartType]);

  const rememberQuickStart = useCallback(async (w: WorkoutDefinition) => {
    if (!meta.quickStartType) return;
    await saveQuickStartDefault(meta.quickStartType, w);
  }, [meta.quickStartType]);

  const persistDraftIfNeeded = useCallback(async () => {
    const key = sessionKeyRef.current;
    const current = currentWorkout();
    const baseline = baselineRef.current ?? comparisonBaseline;
    if (!key || !current || !baseline) return;
    if (!hasMeaningfulConfigurationChange(current, baseline)) {
      await clearConfigureDraft(key);
      return;
    }
    await saveConfigureDraft({
      sessionKey: key,
      workout: current,
      baseline,
      updatedAt: Date.now(),
    });
  }, [baselineRef, comparisonBaseline, currentWorkout]);

  const persistCurrent = useCallback(async (pin: boolean, reason: PersistReason) => {
    const named = currentWorkout();
    if (!named) throw new Error('Workout is not ready');
    if (!isValidReusableWorkout(named)) throw new Error('Workout configuration is incomplete');
    if (named !== (latestRef.current ?? workout)) setWorkout(named);
    if (meta.planWorkoutId && !pin) {
      return {
        workout: named,
        created: false,
        updated: false,
        reused: true,
      };
    }
    const result = await persistConfigureWorkout({
      workout: named,
      templateId: sourceTemplateIdRef.current ?? meta.templateId,
      pin,
    });
    await rememberQuickStart(named);
    if (sessionKeyRef.current) {
      await clearConfigureDraft(sessionKeyRef.current).catch(() => {});
    }
    track('workout_retained', {
      workout_id: result.workout.id,
      reason,
      created: result.created,
      reused: result.reused,
      pinned: pin,
      quick_start_type: meta.quickStartType,
      workout_source: meta.source,
    });
    return result;
  }, [currentWorkout, latestRef, workout, setWorkout, meta.templateId, meta.planWorkoutId, meta.quickStartType, meta.source, rememberQuickStart]);

  const confirmLeave = dismissRequiresConfirmation({
    current: latestRef.current ?? workout,
    baseline: baselineRef.current ?? comparisonBaseline,
    isRecurringOccurrence,
    planWorkoutId: meta.planWorkoutId,
  });
  const confirmLeaveRef = useRef(confirmLeave);
  confirmLeaveRef.current = confirmLeave;

  const leaveConfigure = useCallback((navigate: () => void) => {
    committedRef.current = true;
    allowLeaveRef.current = true;
    if (allowLeave || !confirmLeaveRef.current) {
      navigate();
      return;
    }
    pendingLeaveRef.current = navigate;
    setAllowLeave(true);
  }, [allowLeave]);

  useEffect(() => {
    if (!allowLeave) return;
    const leave = pendingLeaveRef.current;
    pendingLeaveRef.current = null;
    leave?.();
  }, [allowLeave]);

  const beginAction = () => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    return true;
  };

  const endAction = () => {
    busyRef.current = false;
    setBusy(false);
  };

  const finalizeOnLeave = useCallback(async (
    options?: { stayOnFailure?: boolean },
  ): Promise<boolean> => {
    const stayOnFailure = options?.stayOnFailure !== false;
    try {
      await persistDraftIfNeeded();
    } catch {
      // Leave still uses the in-memory workout; a later restore can recover.
    }
    const current = currentWorkout();
    const baseline = baselineRef.current ?? comparisonBaseline;
    const disposition = dismissDisposition(current, baseline);

    const keepDraftAfterFailure = async () => {
      try {
        await persistDraftIfNeeded();
      } catch {
        // The native sheet may already be gone; a later restore can still recover.
      }
    };

    if (disposition === 'leave') {
      if (sessionKeyRef.current) await clearConfigureDraft(sessionKeyRef.current).catch(() => {});
      return true;
    }

    if (disposition === 'draft') {
      try {
        await persistDraftIfNeeded();
      } catch {
        if (!stayOnFailure) return true;
        hapticWarning();
        Alert.alert('Couldn\u2019t keep this draft', 'Your latest changes are still on this screen. Try again.');
        return false;
      }
      return true;
    }

    if (meta.planWorkoutId && current) {
      if (isRecurringOccurrence) {
        if (!stayOnFailure) {
          await keepDraftAfterFailure();
          return true;
        }
        setEditScopeVisible(true);
        pendingApplyRef.current = async (scope) => {
          const result = await updateWorkoutData(meta.planWorkoutId!, current, scope);
          if (result.unmappedCount > 0 && scope === 'future') {
            const drop = await confirmDropUnmapped();
            if (!drop) throw new Error('cancelled');
            await updateRecurringSeries(meta.planWorkoutId!, { workout: current }, true);
          }
          track('recurring_workout_edited', { edit_scope: scope });
        };
        return false;
      }
      try {
        await updateWorkoutData(meta.planWorkoutId, current, 'single');
        return true;
      } catch {
        hapticWarning();
        if (!stayOnFailure) {
          await keepDraftAfterFailure();
          return true;
        }
        Alert.alert('Couldn\u2019t save', 'This workout could not be saved. Try again.');
        return false;
      }
    }

    try {
      const result = await persistCurrent(false, 'dismiss');
      if (result.created) {
        showAppToast({
          message: 'Workout saved to My workouts',
          action: {
            label: 'View',
            onPress: () => router.navigate(activityMyWorkoutsHref() as any),
          },
        });
      }
      return true;
    } catch {
      hapticWarning();
      track('workout_persist_failed', {
        reason: 'dismiss',
        quick_start_type: meta.quickStartType,
        workout_source: meta.source,
      });
      await keepDraftAfterFailure();
      if (!stayOnFailure) return true;
      Alert.alert('Couldn\u2019t save', 'This workout could not be saved. Try again.');
      return false;
    }
  }, [
    baselineRef,
    comparisonBaseline,
    currentWorkout,
    persistCurrent,
    persistDraftIfNeeded,
    meta.quickStartType,
    meta.source,
    meta.planWorkoutId,
    isRecurringOccurrence,
    updateWorkoutData,
    updateRecurringSeries,
    router,
  ]);

  const handlePreventedRemove = useCallback((action: unknown) => {
    if (finalizingRef.current) return;
    finalizingRef.current = true;
    finalizeOnLeave()
      .then((ok) => {
        if (!ok) {
          finalizingRef.current = false;
          return;
        }
        leaveConfigure(() => navigation.dispatch(action as never));
      })
      .catch(() => {
        finalizingRef.current = false;
      });
  }, [finalizeOnLeave, leaveConfigure, navigation]);

  const handleUnblockedLeave = useCallback(() => {
    if (allowLeaveRef.current || confirmLeaveRef.current || committedRef.current) return;
    if (finalizingRef.current) return;
    finalizingRef.current = true;
    committedRef.current = true;
    finalizeOnLeave({ stayOnFailure: false })
      .catch(() => {})
      .finally(() => {
        finalizingRef.current = false;
      });
  }, [finalizeOnLeave]);

  useEffect(() => {
    const current = currentWorkout();
    if (!current || !comparisonBaseline) return;
    if (hasMeaningfulConfigurationChange(current, comparisonBaseline) && !customizedTrackedRef.current) {
      customizedTrackedRef.current = true;
      track('workout_customized', {
        quick_start_type: meta.quickStartType,
        workout_source: meta.source,
      });
    }
    const timer = setTimeout(() => {
      persistDraftIfNeeded().catch(() => {});
    }, DRAFT_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [workout, comparisonBaseline, currentWorkout, persistDraftIfNeeded, meta.quickStartType, meta.source]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background' || next === 'inactive') {
        persistDraftIfNeeded().catch(() => {});
      }
    });
    return () => sub.remove();
  }, [persistDraftIfNeeded]);

  const handleStartWorkout = useCallback(async () => {
    if (!beginAction()) return;
    const named = currentWorkout();
    if (!named) {
      endAction();
      return;
    }

    try {
      const current = currentWorkout();
      const baseline = baselineRef.current ?? comparisonBaseline;
      if (meta.planWorkoutId && current && hasMeaningfulConfigurationChange(current, baseline)) {
        if (isRecurringOccurrence) {
          pendingApplyRef.current = async (scope) => {
            await updateWorkoutData(meta.planWorkoutId!, current, scope);
            track('recurring_workout_edited', { edit_scope: scope });
            setTempWorkout(current, { ...meta, templateId: current.id });
            leaveConfigure(() => router.replace(`/workout/ready/${current.id}`));
          };
          setEditScopeVisible(true);
          endAction();
          return;
        }
        await updateWorkoutData(meta.planWorkoutId, current, 'single');
      }
      const result = await persistCurrent(false, 'start');
      const runWorkout = result.workout;
      setTempWorkout(runWorkout, {
        ...meta,
        templateId: meta.planWorkoutId ? meta.templateId : runWorkout.id,
        templateCreatedAt: runWorkout.createdAt,
      });
      hapticTap();
      leaveConfigure(() => router.replace(`/workout/ready/${runWorkout.id}`));
    } catch {
      hapticWarning();
      track('workout_persist_failed', {
        reason: 'start',
        quick_start_type: meta.quickStartType,
        workout_source: meta.source,
      });
      Alert.alert('Couldn\u2019t start', 'This workout could not be saved. Try again.');
      endAction();
    }
  }, [
    currentWorkout,
    comparisonBaseline,
    baselineRef,
    meta,
    persistCurrent,
    leaveConfigure,
    router,
    isRecurringOccurrence,
    updateWorkoutData,
  ]);

  const refreshPinnedState = useCallback(async () => {
    const current = latestRef.current ?? workout;
    if (!current) return;
    const library = await loadWorkouts();
    const sourceId = sourceTemplateIdRef.current ?? meta.templateId;
    const next = resolveConfigurePinState(library, current, sourceId);
    setPinned((prev) => (prev === next.pinned ? prev : next.pinned));
    setPinnedWorkoutId((prev) => (prev === next.workoutId ? prev : next.workoutId));
  }, [latestRef, workout, meta.templateId]);

  useEffect(() => {
    if (meta.templateId && !sourceTemplateIdRef.current) {
      sourceTemplateIdRef.current = meta.templateId;
    }
  }, [meta.templateId]);

  useEffect(() => {
    refreshPinnedState().catch(() => {});
  }, [refreshPinnedState, workout]);

  useEffect(() => {
    return onWorkoutsSaved(() => {
      refreshPinnedState().catch(() => {});
    });
  }, [refreshPinnedState]);

  const handlePinWorkout = useCallback(async () => {
    if (!beginAction()) return;
    hapticTap();
    try {
      if (pinned) {
        const targetId = pinnedWorkoutId ?? sourceTemplateIdRef.current ?? meta.templateId;
        if (!targetId) throw new Error('Pinned workout is not ready');
        const result = await unpinConfigureWorkout(targetId);
        if (!result) throw new Error('Pinned workout was not found');
        setPinned(false);
        setPinnedWorkoutId(null);
        if (result.changed) {
          clearMyWorkoutsSelection();
          track('workout_unpinned', {
            workout_id: result.workout.id,
            workout_name: result.workout.name,
            screen: 'configure',
            quick_start_type: meta.quickStartType,
            workout_source: meta.source,
          });
          hapticSuccess();
          showAppToast('Workout unpinned.');
        }
        await refreshPinnedState().catch(() => {});
        endAction();
        return;
      }
      const result = await persistCurrent(true, 'pin');
      const saved = result.workout;
      clearMyWorkoutsSelection();
      track('workout_pinned', {
        workout_id: saved.id,
        workout_name: saved.name,
        screen: 'configure',
        quick_start_type: meta.quickStartType,
        workout_source: meta.source,
      });
      hapticSuccess();
      leaveConfigure(() => {
        router.dismissTo('/(run)' as any);
        showAppToast('Workout pinned.');
      });
    } catch {
      hapticWarning();
      track('workout_persist_failed', {
        reason: pinned ? 'unpin' : 'pin',
        quick_start_type: meta.quickStartType,
        workout_source: meta.source,
      });
      await refreshPinnedState().catch(() => {});
      Alert.alert(
        pinned ? 'Couldn\u2019t unpin' : 'Couldn\u2019t pin',
        'This workout could not be saved. Try again.',
      );
      endAction();
    }
  }, [
    pinned,
    pinnedWorkoutId,
    persistCurrent,
    refreshPinnedState,
    leaveConfigure,
    router,
    meta.quickStartType,
    meta.source,
    meta.templateId,
  ]);

  const handleOpenSchedule = useCallback(() => {
    if (busyRef.current) return;
    hapticTap();
    setScheduleVisible(true);
  }, []);

  const finishReschedule = useCallback((date: string, planWorkoutId: string) => {
    setScheduleVisible(false);
    hapticSuccess();
    requestCalendarDate(date, planWorkoutId, 'home');
    leaveConfigure(() => {
      if (router.canDismiss()) router.dismiss();
      router.navigate(activityCalendarHref({ date }) as any);
    });
  }, [leaveConfigure, router]);

  const handleScheduleToDate = useCallback(async (date: string, rule?: RecurrenceRule | null) => {
    if (!beginAction()) return;
    if (!user) {
      endAction();
      Alert.alert('Sign in required', 'Sign in to add workouts to your training calendar.');
      return;
    }

    try {
      if (meta.planWorkoutId) {
        const applyMove = async (scope: RecurringScope) => {
          if (rule && isRecurringOccurrence) {
            const result = await updateRecurringSeries(meta.planWorkoutId!, {
              rule: { ...rule, startDate: date },
              startDate: date,
            });
            if (result.unmappedCount > 0) {
              const drop = await confirmDropUnmapped();
              if (!drop) throw new Error('cancelled');
              await updateRecurringSeries(meta.planWorkoutId!, { rule: { ...rule, startDate: date }, startDate: date }, true);
            }
            track('recurring_workout_edited', { edit_scope: 'future' });
          } else {
            await moveWorkout(meta.planWorkoutId!, date, scope);
            if (isRecurringOccurrence) track('recurring_workout_edited', { edit_scope: scope });
          }
          track('workout_rescheduled', {
            plan_workout_id: meta.planWorkoutId,
            date,
            from_date: meta.plannedDate ?? null,
            screen: 'configure',
          });
          await refreshPlan();
          finishReschedule(date, meta.planWorkoutId!);
        };

        const ruleChanged = !!rule && !!scheduledRecurrence && JSON.stringify({
          frequency: rule.frequency,
          interval: rule.interval,
          weekdays: rule.weekdays,
          endDate: rule.endDate ?? null,
        }) !== JSON.stringify({
          frequency: scheduledRecurrence.frequency,
          interval: scheduledRecurrence.interval,
          weekdays: scheduledRecurrence.weekdays,
          endDate: scheduledRecurrence.endDate ?? null,
        });

        if (isRecurringOccurrence && (ruleChanged || date !== meta.plannedDate)) {
          setScheduleVisible(false);
          if (ruleChanged) {
            await applyMove('future');
            return;
          }
          pendingApplyRef.current = applyMove;
          setEditScopeVisible(true);
          endAction();
          return;
        }

        await applyMove('single');
        return;
      }

      const result = await persistCurrent(false, 'schedule');
      const saved = result.workout;

      const activePlan = await ensurePlan();
      const added = await scheduleCalendarWorkout({
        planId: activePlan.id,
        userId: user.id,
        planStartDate: activePlan.start_date,
        date,
        workout: saved,
        rule,
        screen: 'configure',
      });
      clearMyWorkoutsSelection();
      await refreshPlan();
      setScheduleVisible(false);
      hapticSuccess();
      requestCalendarDate(added.date, added.id, 'home');
      leaveConfigure(() => {
        if (router.canDismiss()) router.dismiss();
        router.navigate(activityCalendarHref({ date: added.date }) as any);
      });
    } catch {
      hapticWarning();
      track('workout_persist_failed', {
        reason: meta.planWorkoutId ? 'reschedule' : 'schedule',
        quick_start_type: meta.quickStartType,
        workout_source: meta.source,
      });
      Alert.alert(
        meta.planWorkoutId ? 'Couldn\u2019t reschedule' : 'Couldn\u2019t schedule',
        meta.planWorkoutId
          ? 'This workout could not be rescheduled. Try again.'
          : 'This workout could not be scheduled. Try again.',
      );
      endAction();
    }
  }, [
    user,
    persistCurrent,
    ensurePlan,
    refreshPlan,
    moveWorkout,
    leaveConfigure,
    router,
    meta.quickStartType,
    meta.source,
    meta.planWorkoutId,
    meta.plannedDate,
    isRecurringOccurrence,
    scheduledRecurrence,
    updateRecurringSeries,
    finishReschedule,
  ]);

  const handleEditScope = useCallback(async (scope: RecurringScope) => {
    const apply = pendingApplyRef.current;
    pendingApplyRef.current = null;
    setEditScopeVisible(false);
    if (!apply) return;
    try {
      await apply(scope);
      if (!committedRef.current) {
        leaveConfigure(() => router.back());
      }
    } catch (error) {
      if (error instanceof Error && error.message === 'cancelled') return;
      hapticWarning();
      Alert.alert('Couldn\u2019t save', 'This workout could not be saved. Try again.');
    }
  }, [leaveConfigure, router]);

  const handleResetToSaved = useCallback(() => {
    if (original) {
      setWorkout({ ...original });
      setComparisonBaseline(original);
    }
  }, [original, setWorkout, setComparisonBaseline]);

  const isModified = useMemo(() => {
    if (!original || !workout) return false;
    const w = latestRef.current ?? workout;
    return hasMeaningfulConfigurationChange(w, original);
  }, [workout, original, latestRef]);

  const handleDone = useCallback(() => {
    router.back();
  }, [router]);

  const headerRight = useCallback(() => {
    if (quickStart) return hideHeaderRight();
    return (
      <TouchableOpacity
        onPress={handleDone}
        activeOpacity={0.8}
        style={styles.doneButton}
      >
        <Text style={styles.doneButtonText}>Done</Text>
      </TouchableOpacity>
    );
  }, [quickStart, handleDone]);

  const hasWorkout = !!workout;
  const screenOptions = useMemo(() => ({
    title: heading,
    headerRight: hasWorkout ? headerRight : (quickStart ? hideHeaderRight : undefined),
  }), [heading, hasWorkout, quickStart, headerRight]);

  const leaveGuard = (
    <ConfigureLeaveGuard
      preventRemove={!allowLeave && confirmLeave}
      onPreventedRemove={handlePreventedRemove}
      onLeave={handleUnblockedLeave}
    />
  );

  if (!workout) {
    return (
      <>
        {leaveGuard}
        <Stack.Screen options={screenOptions} />
        <View style={styles.centered}>
          <ActivityIndicator color={Colors.primary} size="large" />
        </View>
      </>
    );
  }

  return (
    <>
      {leaveGuard}
      <Stack.Screen options={screenOptions} />
      <View style={styles.container}>
        {quickStart && presetsForType(quickStart).length > 0 && (
          <View style={styles.presets}>
            <QuickStartPresets
              type={quickStart}
              workout={workout}
              paceUnit={paceUnit}
              onSelect={(next, presetId) => {
                const applyPreset = () => {
                  setWorkout(next);
                  setComparisonBaseline(next);
                  track('workout_preset_selected', {
                    type: quickStart,
                    preset_id: presetId,
                    template_preset: presetId,
                    template_category:
                      quickStart === 'indoor_bike' || quickStart === 'strength' || quickStart === 'circuit' || quickStart === 'brick'
                        ? 'more_activities'
                        : 'running',
                  });
                };
                const current = latestRef.current ?? workout;
                const baseline = baselineRef.current ?? comparisonBaseline;
                if (
                  current
                  && workoutConfigurationsEqual(current, next)
                ) {
                  return;
                }
                if (shouldConfirmPresetReplace(current, baseline)) {
                  Alert.alert(
                    'Replace this workout?',
                    'This preset will replace the changes you made.',
                    [
                      { text: 'Keep editing', style: 'cancel' },
                      { text: 'Use preset', onPress: applyPreset },
                    ],
                  );
                  return;
                }
                applyPreset();
              }}
            />
          </View>
        )}
        <WorkoutEditorForm
          initial={workout}
          autoSave={false}
          isPlanWorkout={!!meta.planWorkoutId}
          onSave={handleChange}
          onCancel={() => router.back()}
          sessionMode
          onSessionChange={handleChange}
          hideName={!!quickStart}
          showSummary={!!quickStart}
          pushBlockEditor
          onOpenBlock={openBlock}
          syncInitial
          quickStartType={quickStart}
        />

        <View style={styles.bottomBar}>
          {isModified && original && (
            <Text style={styles.modifiedText}>Modified for this run</Text>
          )}

          <TouchableOpacity
            style={[styles.startBtn, busy && styles.disabledBtn]}
            onPress={handleStartWorkout}
            activeOpacity={0.8}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Start"
          >
            <Ionicons name="play" size={18} color={Colors.black} />
            <Text
              style={styles.startBtnText}
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={MaxFontScale.display}
            >
              Start
            </Text>
          </TouchableOpacity>

          <View style={styles.secondaryActions}>
            <TouchableOpacity
              style={[styles.secondaryActionBtn, busy && styles.disabledBtn]}
              onPress={handlePinWorkout}
              activeOpacity={0.8}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={pinned ? 'Unpin' : 'Pin'}
            >
              <View style={styles.pinIconSlot}>
                <MaterialCommunityIcons
                  name={pinned ? 'pin-off' : 'pin'}
                  size={18}
                  color={Colors.primary}
                />
              </View>
              <Text style={[styles.secondaryActionText, styles.pinActionText]}>
                {pinned ? 'Unpin' : 'Pin'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.secondaryActionBtn, busy && styles.disabledBtn]}
              onPress={handleOpenSchedule}
              activeOpacity={0.8}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={isScheduledOccurrence ? 'Reschedule' : 'Schedule'}
            >
              <Ionicons name="calendar-outline" size={18} color={Colors.primary} />
              <Text style={styles.secondaryActionText}>
                {isScheduledOccurrence ? 'Reschedule' : 'Schedule'}
              </Text>
            </TouchableOpacity>
          </View>

          {isModified && original && (
            <View style={styles.secondaryRow}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={handleResetToSaved}
                activeOpacity={0.7}
              >
                <Ionicons name="arrow-undo-outline" size={16} color={Colors.textSecondary} />
                <Text style={styles.secondaryBtnText}>Reset</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>

      <ScheduleWorkoutModal
        visible={scheduleVisible}
        workoutName={workout.name.trim() || heading}
        initialDate={meta.plannedDate ?? firstParam(search.addToDate)}
        initialRule={scheduledRecurrence ? {
          frequency: scheduledRecurrence.frequency,
          interval: scheduledRecurrence.interval,
          weekdays: scheduledRecurrence.weekdays,
          startDate: scheduledRecurrence.startDate,
          endDate: scheduledRecurrence.endDate,
        } : null}
        title={isScheduledOccurrence ? 'Reschedule workout' : 'Schedule workout'}
        confirmLabel={isScheduledOccurrence ? 'Reschedule' : 'Schedule'}
        recurrenceLockedToFuture={isRecurringOccurrence}
        onSchedule={handleScheduleToDate}
        onClose={() => {
          if (!busyRef.current) setScheduleVisible(false);
        }}
      />
      <RecurringScopeSheet
        visible={editScopeVisible}
        title="Edit Recurring Workout"
        message="How would you like to apply these changes?"
        futureLabel="This and all future workouts"
        onSelect={handleEditScope}
        onClose={() => {
          pendingApplyRef.current = null;
          setEditScopeVisible(false);
        }}
      />
    </>
  );
}

function firstParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  presets: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
  },
  doneButton: {
    paddingVertical: Spacing.xs + 2,
    paddingHorizontal: Spacing.sm,
  },
  doneButtonText: {
    color: Colors.black,
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  bottomBar: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xl,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
    backgroundColor: Colors.background,
    gap: Spacing.sm,
  },
  modifiedText: {
    fontSize: FontSize.xs,
    color: Colors.warning,
    fontWeight: '600',
    fontStyle: 'italic',
    textAlign: 'center',
  },
  startBtn: {
    flexDirection: 'row',
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs + 2,
    minHeight: 52,
  },
  startBtnText: {
    color: Colors.black,
    fontSize: FontSize.md,
    fontWeight: '800',
  },
  secondaryActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  secondaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs + 2,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.sm + 2,
    minHeight: 44,
  },
  secondaryActionText: {
    color: Colors.primary,
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  pinIconSlot: {
    width: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinActionText: {
    minWidth: 44,
    textAlign: 'center',
  },
  disabledBtn: {
    opacity: 0.55,
  },
  secondaryRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondaryBtn: {
    flexDirection: 'row',
    flexShrink: 1,
    alignItems: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  secondaryBtnText: {
    flexShrink: 1,
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
});
