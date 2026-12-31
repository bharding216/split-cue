/**
 * CalendarPanel — the calendar view content extracted for embedding
 * inside the Activity Calendar tab.
 *
 * Stripped of the action row (Schedule Workout / History / Stats) so
 * calendar interactions happen directly through the day detail.
 */

import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Platform,
  UIManager,
  useWindowDimensions,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  runOnJS,
} from 'react-native-reanimated';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTrainingPlan } from '../contexts/TrainingPlanContext';
import { useAuth } from '../contexts/AuthContext';
import { TrainingCalendar, CalendarViewMode } from './TrainingCalendar';
import { MoveWorkoutModal } from './MoveWorkoutModal';
import { DayDetail } from './DayDetail';
import { NewlyPlannedHint } from './NewlyPlannedHint';
import { WorkoutDefinition, generateId, categorizeWorkout } from '../workout/workoutTypes';
import { setTempWorkout } from '../workout/tempWorkoutCache';
import { useShareSheet } from './ShareSheet';
import { planWorkoutSource } from '../analytics/workoutContext';
import { track } from '../analytics/track';
import { consumeCalendarRequest, type CalendarHighlightSource } from '../navigation/calendarFocus';
import { runDetailsHref } from '../navigation/runRoutes';
import { WorkoutPickerModal } from './WorkoutPickerModal';
import { ScheduleWorkoutModal } from './ScheduleWorkoutModal';
import { RecurringScopeSheet, type RecurringScope } from './RecurringScopeSheet';
import { scheduleCalendarWorkout } from '../workout/scheduleCalendarWorkout';
import { isRecurringOccurrenceId, type RecurrenceRule } from '../workout/workoutRecurrence';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';
import { useLargeText } from '../hooks/useLargeText';
import { SkeletonBlock } from './SkeletonBlock';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function shiftDateKey(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const DAY_SWIPE_THRESHOLD = 50;

function formatRaceLabel(raceType: string): string {
  switch (raceType) {
    case '5k': return '5K';
    case '10k': return '10K';
    case 'half_marathon': return 'Half Marathon';
    case 'marathon': return 'Marathon';
    default: return 'Training';
  }
}

interface CalendarPanelProps {
  /** Whether this panel is the currently visible one — skips some work when hidden. */
  isActive: boolean;
}

export function CalendarPanel({ isActive }: CalendarPanelProps) {
  const router = useRouter();
  const large = useLargeText();
  const { user } = useAuth();
  const { openShare, shareSheet } = useShareSheet();
  const {
    plans,
    planWorkouts,
    dayEntries,
    history,
    loading,
    refreshing,
    refresh,
    ensurePlan,
    removeWorkout,
    moveWorkout,
  } = useTrainingPlan();

  const racePlans = useMemo(
    () => plans.filter((p) => p.race_type !== 'custom' || (p.outline && p.outline.length > 0)),
    [plans],
  );

  const raceDates = useMemo(
    () => racePlans.filter((p) => p.race_date && (p.goal_type ?? 'race') === 'race').map((p) => p.race_date),
    [racePlans],
  );

  const goalDates = useMemo(
    () => racePlans.filter((p) => p.race_date && p.goal_type === 'pace_target').map((p) => p.race_date),
    [racePlans],
  );

  const [calendarViewMode, setCalendarViewMode] = useState<CalendarViewMode>('month');
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const [pickerDate, setPickerDate] = useState<string | null>(null);
  const [pendingSchedule, setPendingSchedule] = useState<{ date: string; workout: WorkoutDefinition } | null>(null);
  const [moveTarget, setMoveTarget] = useState<{ id: string; date: string; label: string } | null>(null);
  const [pendingMoveDate, setPendingMoveDate] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);

  const params = useLocalSearchParams<{ date?: string; highlight?: string; from?: string; kind?: string }>();
  const [highlight, setHighlight] = useState<{ id: string; from: CalendarHighlightSource } | null>(null);
  const [highlightRunId, setHighlightRunId] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const dayDetailY = useRef(0);

  const focusDay = useCallback((date: string | undefined, highlightId: string | undefined, source: CalendarHighlightSource, runId?: string) => {
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) setSelectedDate(date);
    setHighlight(highlightId ? { id: highlightId, from: source } : null);
    setHighlightRunId(runId ?? null);
    setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, dayDetailY.current - Spacing.lg), animated: true }), 350);
  }, []);

  useEffect(() => {
    const { date, highlight: highlightId, from, kind } = params;
    if (!date && !highlightId) return;
    const source = from === 'reminder' ? 'reminder' : 'suggestion';
    focusDay(date, highlightId, source);
    if (highlightId && source === 'reminder') track('run_reminder_opened', { kind: kind ?? 'morning' });
    router.setParams({ date: undefined, highlight: undefined, from: undefined, kind: undefined });
  }, [params.date, params.highlight]);

  useFocusEffect(
    useCallback(() => {
      if (!isActive) return;
      refresh();
      const request = consumeCalendarRequest();
      if (request) {
        focusDay(request.date, request.highlightId, request.from ?? 'home', request.highlightRunId);
      }
    }, [refresh, focusDay, isActive]),
  );

  const primaryPlan = racePlans[0] ?? null;
  const currentWeekNumber = useMemo(() => {
    if (!primaryPlan) return 0;
    const today = new Date();
    const start = new Date(primaryPlan.start_date);
    const diffMs = today.getTime() - start.getTime();
    return Math.max(1, Math.ceil(diffMs / (7 * 24 * 60 * 60 * 1000)));
  }, [primaryPlan]);

  const totalWeeks = useMemo(() => {
    if (!primaryPlan) return 0;
    const start = new Date(primaryPlan.start_date);
    const end = new Date(primaryPlan.race_date);
    return Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (7 * 24 * 60 * 60 * 1000)));
  }, [primaryPlan]);

  const selectedDayEntry = dayEntries[selectedDate];
  const highlightedWorkout = highlight ? planWorkouts.find((pw) => pw.id === highlight.id) : undefined;

  const { width: screenWidth } = useWindowDimensions();
  const dayTranslateX = useSharedValue(0);

  const goToNextDay = useCallback(() => {
    setSelectedDate((prev) => shiftDateKey(prev, 1));
    setHighlightRunId(null);
  }, []);

  const goToPrevDay = useCallback(() => {
    setSelectedDate((prev) => shiftDateKey(prev, -1));
    setHighlightRunId(null);
  }, []);

  const daySwipeGesture = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-20, 20])
        .failOffsetY([-15, 15])
        .onUpdate((e) => {
          dayTranslateX.value = e.translationX * 0.4;
        })
        .onEnd((e) => {
          if (e.translationX < -DAY_SWIPE_THRESHOLD) {
            dayTranslateX.value = withTiming(-screenWidth, { duration: 150 }, () => {
              runOnJS(goToNextDay)();
              dayTranslateX.value = screenWidth;
              dayTranslateX.value = withTiming(0, { duration: 200 });
            });
          } else if (e.translationX > DAY_SWIPE_THRESHOLD) {
            dayTranslateX.value = withTiming(screenWidth, { duration: 150 }, () => {
              runOnJS(goToPrevDay)();
              dayTranslateX.value = -screenWidth;
              dayTranslateX.value = withTiming(0, { duration: 200 });
            });
          } else {
            dayTranslateX.value = withTiming(0, { duration: 150 });
          }
        }),
    [dayTranslateX, screenWidth, goToNextDay, goToPrevDay],
  );

  const dayDetailAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: dayTranslateX.value }],
  }));

  const handleStartWorkout = useCallback((workoutData: WorkoutDefinition, planWorkoutId?: string) => {
    const workout: WorkoutDefinition = {
      ...workoutData,
      id: workoutData.id || generateId(),
      updatedAt: Date.now(),
    };
    const pw = planWorkoutId ? planWorkouts.find((w) => w.id === planWorkoutId) : undefined;
    const ownerPlan = pw ? plans.find((p) => p.id === pw.plan_id) : undefined;
    const fromReminder = !!planWorkoutId && highlight?.id === planWorkoutId && highlight.from === 'reminder';
    track('training_workout_started', {
      workout_id: workout.id,
      workout_name: workout.name,
      plan_workout_id: planWorkoutId ?? null,
      date: selectedDate,
    });
    if (planWorkoutId && isRecurringOccurrenceId(planWorkoutId)) {
      track('recurring_workout_started', {
        workout_type: categorizeWorkout(workout),
      });
    }
    setTempWorkout(workout, {
      source: fromReminder ? 'reminder' : planWorkoutSource(ownerPlan),
      planWorkoutId,
      plannedDate: pw?.date ?? selectedDate,
    });
    if (planWorkoutId && highlight?.id === planWorkoutId) setHighlight(null);
    router.push(`/workout/ready/${workout.id}`);
  }, [router, planWorkouts, plans, highlight, selectedDate]);

  const handleRemoveWorkout = useCallback(async (workoutId: string) => {
    if (isRecurringOccurrenceId(workoutId)) {
      setDeleteTarget(workoutId);
      return;
    }
    track('training_workout_removed', { plan_workout_id: workoutId, date: selectedDate });
    await removeWorkout(workoutId);
  }, [removeWorkout, selectedDate]);

  const applyDelete = useCallback(async (scope: RecurringScope) => {
    if (!deleteTarget) return;
    const workoutId = deleteTarget;
    setDeleteTarget(null);
    track('training_workout_removed', { plan_workout_id: workoutId, date: selectedDate });
    track('recurring_workout_deleted', { edit_scope: scope });
    await removeWorkout(workoutId, scope);
  }, [deleteTarget, removeWorkout, selectedDate]);

  const handleMoveWorkout = useCallback(async (newDate: string) => {
    if (!moveTarget) return;
    if (isRecurringOccurrenceId(moveTarget.id)) {
      setPendingMoveDate(newDate);
      return;
    }
    track('training_workout_moved', {
      plan_workout_id: moveTarget.id,
      from_date: moveTarget.date,
      to_date: newDate,
    });
    setMoveTarget(null);
    await moveWorkout(moveTarget.id, newDate);
  }, [moveTarget, moveWorkout]);

  const applyMove = useCallback(async (scope: RecurringScope) => {
    if (!moveTarget || !pendingMoveDate) return;
    const target = moveTarget;
    const newDate = pendingMoveDate;
    setPendingMoveDate(null);
    setMoveTarget(null);
    track('training_workout_moved', {
      plan_workout_id: target.id,
      from_date: target.date,
      to_date: newDate,
    });
    track('recurring_workout_edited', { edit_scope: scope });
    await moveWorkout(target.id, newDate, scope);
  }, [moveTarget, pendingMoveDate, moveWorkout]);

  const handleEditWorkout = useCallback((workoutData: WorkoutDefinition, planWorkoutId?: string) => {
    const workout: WorkoutDefinition = {
      ...workoutData,
      id: workoutData.id || generateId(),
      updatedAt: Date.now(),
    };
    track('training_workout_edited', {
      workout_id: workout.id,
      workout_name: workout.name,
      plan_workout_id: planWorkoutId ?? null,
      date: selectedDate,
    });
    const pw = planWorkoutId ? planWorkouts.find((w) => w.id === planWorkoutId) : undefined;
    const ownerPlan = pw ? plans.find((p) => p.id === pw.plan_id) : undefined;
    setTempWorkout(workout, {
      source: planWorkoutSource(ownerPlan),
      planWorkoutId,
      plannedDate: pw?.date ?? selectedDate,
      templateId: workout.id,
    });
    router.push({ pathname: '/workout/configure' as any, params: { id: workout.id } });
  }, [router, selectedDate, planWorkouts, plans]);

  const handleShareWorkout = useCallback((workoutData: WorkoutDefinition, plannedDate: string) => {
    track('training_workout_shared', { workout_name: workoutData.name, date: plannedDate });
    openShare({
      kind: 'planned',
      workout: workoutData,
      workoutName: workoutData.name,
      plannedDate,
      surface: 'calendar',
    });
  }, [openShare]);

  const handleViewRun = useCallback((historyEntryId: string) => {
    track('training_run_viewed', { entry_id: historyEntryId, date: selectedDate, source: 'calendar' });
    const entry = history.find((item) => item.id === historyEntryId);
    router.push(runDetailsHref(historyEntryId, entry?.workoutName) as any);
  }, [history, router, selectedDate]);

  const handleRunAgain = useCallback(async (run: import('../workout/workoutTypes').CompletedWorkout) => {
    track('training_run_repeated', {
      entry_id: run.id,
      workout_name: run.workoutName,
      date: selectedDate,
    });
    if (run.templateId) {
      router.push(`/workout/ready/${run.templateId}` as any);
    } else if (run.configuration) {
      const draft = { ...run.configuration, id: generateId(), updatedAt: Date.now() };
      setTempWorkout(draft, {
        source: 'history_repeat',
        templateId: run.templateId,
        originalRunCompletedAt: run.completedAt,
      });
      router.push({ pathname: '/workout/configure' as any, params: { id: draft.id } });
    } else {
      router.push(`/workout/ready/${run.workoutId}` as any);
    }
  }, [router, selectedDate]);

  const handleMoveWorkoutFromDay = useCallback((workoutId: string) => {
    const pw = planWorkouts.find((w) => w.id === workoutId);
    if (pw) {
      setMoveTarget({ id: pw.id, date: pw.date, label: pw.day_label || 'Training' });
    }
  }, [planWorkouts]);

  const handleAddWorkout = useCallback((date: string) => {
    track('training_add_workout_tapped', { date });
    setPickerDate(date);
  }, []);

  const handleCreateNewForPlan = useCallback(() => {
    track('training_create_new_tapped', { date: pickerDate });
    const date = pickerDate;
    setPickerDate(null);
    router.push(`/workout/new?addToDate=${date}` as any);
  }, [pickerDate, router]);

  const handleWorkoutPicked = useCallback((workout: WorkoutDefinition) => {
    if (!pickerDate) return;
    setPendingSchedule({ date: pickerDate, workout });
    setPickerDate(null);
  }, [pickerDate]);

  const handlePendingSchedule = useCallback(async (date: string, rule?: RecurrenceRule | null) => {
    if (!pendingSchedule) return;
    if (!user) {
      setPendingSchedule(null);
      return;
    }
    try {
      const activePlan = await ensurePlan();
      const added = await scheduleCalendarWorkout({
        planId: activePlan.id,
        userId: user.id,
        planStartDate: activePlan.start_date,
        date,
        workout: pendingSchedule.workout,
        rule,
        screen: 'calendar',
      });
      track('training_workout_added', {
        workout_id: pendingSchedule.workout.id,
        workout_name: pendingSchedule.workout.name,
        date: added.date,
        source: 'picker',
      });
      await refresh();
    } catch {
      // Keep the existing calendar add path quiet if scheduling fails.
    }
    setPendingSchedule(null);
  }, [user, pendingSchedule, ensurePlan, refresh]);

  const hasPlan = racePlans.length > 0;

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Compact plan banner */}
        {hasPlan && primaryPlan && !refreshing && (
          <TouchableOpacity
            style={styles.planBanner}
            onPress={() => router.push('/overview' as any)}
            activeOpacity={0.7}
          >
            <View style={styles.planBannerLeft}>
              <Ionicons name="fitness-outline" size={16} color={Colors.primary} />
              <Text style={styles.planBannerText} numberOfLines={1}>
                {primaryPlan.title || formatRaceLabel(primaryPlan.race_type)}
              </Text>
            </View>
            <View style={styles.planBannerRight}>
              <Text style={styles.planBannerMeta}>
                Wk {currentWeekNumber}/{totalWeeks}
              </Text>
              <Ionicons name="chevron-forward" size={14} color={Colors.textMuted} />
            </View>
          </TouchableOpacity>
        )}

        {/* Calendar */}
        <TrainingCalendar
          dayEntries={dayEntries}
          selectedDate={selectedDate}
          onSelectDate={(date) => { setSelectedDate(date); setHighlightRunId(null); }}
          viewMode={calendarViewMode}
          onChangeViewMode={(mode) => { setCalendarViewMode(mode); track('training_view_mode_changed', { mode }); }}
          raceDates={raceDates}
          goalDates={goalDates}
        />

        {/* Selected day detail */}
        <GestureDetector gesture={daySwipeGesture}>
          <Animated.View
            style={[styles.dayDetailSection, dayDetailAnimatedStyle]}
            onLayout={(e) => {
              dayDetailY.current = e.nativeEvent.layout.y;
            }}
          >
            {refreshing && hasPlan ? (
              <View style={{ gap: Spacing.sm }}>
                <SkeletonBlock width="50%" height={18} />
                <View style={styles.dayDetailSkeleton}>
                  <SkeletonBlock width="30%" height={14} />
                  <SkeletonBlock width="70%" height={20} style={{ marginTop: Spacing.xs }} />
                  <SkeletonBlock width="45%" height={12} style={{ marginTop: Spacing.sm }} />
                  <SkeletonBlock width="100%" height={48} style={{ marginTop: Spacing.md }} borderRadius={BorderRadius.md} />
                </View>
              </View>
            ) : (
              <DayDetail
                entry={selectedDayEntry}
                selectedDate={selectedDate}
                onStartWorkout={handleStartWorkout}
                onRemoveWorkout={handleRemoveWorkout}
                onMoveWorkout={handleMoveWorkoutFromDay}
                onEditWorkout={handleEditWorkout}
                onShareWorkout={handleShareWorkout}
                onViewRun={handleViewRun}
                onRunAgain={handleRunAgain}
                onAddWorkout={handleAddWorkout}
                highlightWorkoutId={highlight?.id}
                highlightRunId={highlightRunId}
                highlightContent={
                  highlightedWorkout && highlight?.from === 'suggestion' ? (
                    <NewlyPlannedHint
                      planWorkoutId={highlightedWorkout.id}
                      date={highlightedWorkout.date}
                      workoutName={
                        (highlightedWorkout.workout_data as WorkoutDefinition | null)?.name ??
                        highlightedWorkout.day_label ??
                        'Your run'
                      }
                      onDismiss={() => setHighlight(null)}
                    />
                  ) : null
                }
              />
            )}
          </Animated.View>
        </GestureDetector>
      </ScrollView>

      {/* Workout picker modal */}
      <WorkoutPickerModal
        visible={pickerDate !== null}
        date={pickerDate ?? selectedDate}
        onSelect={handleWorkoutPicked}
        onCreateNew={handleCreateNewForPlan}
        onDateChange={setPickerDate}
        onClose={() => setPickerDate(null)}
      />

      {/* Move workout modal */}
      {moveTarget && (
        <MoveWorkoutModal
          visible={!!moveTarget}
          currentDate={moveTarget.date}
          workoutLabel={moveTarget.label}
          dayEntries={dayEntries}
          onMove={handleMoveWorkout}
          onClose={() => setMoveTarget(null)}
        />
      )}

      <ScheduleWorkoutModal
        visible={!!pendingSchedule}
        workoutName={pendingSchedule?.workout.name ?? ''}
        initialDate={pendingSchedule?.date}
        onSchedule={handlePendingSchedule}
        onClose={() => setPendingSchedule(null)}
      />

      <RecurringScopeSheet
        visible={!!deleteTarget}
        title="Delete Recurring Workout?"
        futureLabel="Delete this and all future workouts"
        singleLabel="Delete this workout only"
        destructive
        onSelect={applyDelete}
        onClose={() => setDeleteTarget(null)}
      />

      <RecurringScopeSheet
        visible={!!pendingMoveDate}
        title="Edit Recurring Workout"
        message="How would you like to apply these changes?"
        futureLabel="This and all future workouts"
        onSelect={applyMove}
        onClose={() => setPendingMoveDate(null)}
      />

      {/* Share sheet */}
      {shareSheet}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.xxl * 2,
  },
  planBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm + 2,
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  planBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
  },
  planBannerText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textPrimary,
    flex: 1,
  },
  planBannerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  planBannerMeta: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  dayDetailSection: {
    marginTop: Spacing.md,
    marginBottom: Spacing.md,
  },
  dayDetailSkeleton: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
});
