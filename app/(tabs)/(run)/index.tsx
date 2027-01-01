/**
 * Home tab — simple, uncluttered entry point.
 *
 * A New workout button, an upcoming workout card when something is on
 * the calendar, and a compact recently completed section.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useRouter, useFocusEffect } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {
  WorkoutDefinition,
  CompletedWorkout,
  generateId,
  totalWorkoutSeconds,
  formatTime,
} from '../../../src/workout/workoutTypes';
import { loadHistory, loadWorkouts, onHistorySaved, onWorkoutsSaved } from '../../../src/workout/workoutStorage';
import { getRecentWorkouts } from '../../../src/workout/recentWorkouts';
import { scheduledWorkoutDetail } from '../../../src/workout/scheduledWorkoutDisplay';
import { setTempWorkout } from '../../../src/workout/tempWorkoutCache';
import { prepareWorkoutAudio } from '../../../src/audio/prepareVoice';
import { hapticTap } from '../../../src/audio/haptics';
import { useAuth } from '../../../src/contexts/AuthContext';
import { useTrainingPlan } from '../../../src/contexts/TrainingPlanContext';
import { LapsedSurveySheet } from '../../../src/components/LapsedSurveySheet';
import { formatRelativeDate } from '../../../src/components/RecentRunsSheet';
import { onSyncStatusChange } from '../../../src/sync/cloudSync';
import { track } from '../../../src/analytics/track';
import { requestCalendarDate } from '../../../src/navigation/calendarFocus';
import { activityCalendarHref, activityHref } from '../../../src/navigation/activityRoutes';
import type { PlanWorkout } from '../../../src/types/database';
import { Colors, Spacing, FontSize, BorderRadius } from '../../../src/constants/theme';
import { classificationIcon, resolveWorkoutClassification } from '../../../src/workout/activityType';
import { classifyWorkout } from '../../../src/workout/segmentActivity';

/* ── Constants ─────────────────────────────────────────────────────── */

const RECENT_INLINE_LIMIT = 3;
const PINNED_INLINE_LIMIT = 3;

function comparePinnedRecency(a: WorkoutDefinition, b: WorkoutDefinition): number {
  if (a.pinnedAt != null && b.pinnedAt != null) return b.pinnedAt - a.pinnedAt;
  if (a.pinnedAt != null) return -1;
  if (b.pinnedAt != null) return 1;
  return b.updatedAt - a.updatedAt;
}

function getPinnedWorkouts(workouts: WorkoutDefinition[]): WorkoutDefinition[] {
  return workouts.filter((w) => w.isFavorite).sort(comparePinnedRecency);
}

/* ── Helpers ────────────────────────────────────────────────────────── */

function todayDateKey(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function nextUpcomingWorkout(planWorkouts: PlanWorkout[]): PlanWorkout | null {
  const today = todayDateKey();
  const weekOut = todayDateKey(7);
  return (
    planWorkouts
      .filter(
        (pw) =>
          pw.status === 'planned' &&
          pw.date > today &&
          pw.date <= weekOut &&
          !pw.day_label?.toLowerCase().includes('rest'),
      )
      .sort((a, b) => a.date.localeCompare(b.date))[0] ?? null
  );
}

function dayDiff(dateStr: string): number {
  const target = new Date(dateStr + 'T12:00:00');
  const today = new Date(todayDateKey() + 'T12:00:00');
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

function formatUpcomingDate(dateStr: string): string {
  const diff = dayDiff(dateStr);
  if (diff === 1) return 'Tomorrow';
  if (diff === 0) return 'Today';
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString(undefined, { weekday: 'long' });
}

function scheduledWorkoutDefinition(pw: PlanWorkout): WorkoutDefinition | null {
  return (pw.workout_data as WorkoutDefinition | null) ?? null;
}

function canStartScheduledWorkout(pw: PlanWorkout): boolean {
  if (pw.day_label?.toLowerCase().includes('rest')) return false;
  return !!scheduledWorkoutDefinition(pw);
}

/* ── Component ──────────────────────────────────────────────────────── */

export default function HomeScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { dayEntries, planWorkouts } = useTrainingPlan();
  const [recentRuns, setRecentRuns] = useState<CompletedWorkout[]>([]);
  const [pinnedWorkouts, setPinnedWorkouts] = useState<WorkoutDefinition[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    const [history, workouts] = await Promise.all([loadHistory(), loadWorkouts()]);
    setRecentRuns(getRecentWorkouts(history));
    setPinnedWorkouts(getPinnedWorkouts(workouts));
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [user?.id, reload])
  );

  useEffect(() => {
    return onSyncStatusChange((status) => {
      if (status === 'success') reload();
    });
  }, [reload]);

  useEffect(() => {
    return onWorkoutsSaved(() => {
      reload();
    });
  }, [reload]);

  useEffect(() => {
    return onHistorySaved(() => {
      reload();
    });
  }, [reload]);

  // Today's planned workout
  const todayEntry = dayEntries[todayDateKey()];
  const todayActive = todayEntry?.planWorkouts?.filter((pw) => pw.status !== 'skipped') ?? [];
  const todayPlanWorkoutRaw =
    todayActive.find((pw) => !pw.day_label?.toLowerCase().includes('rest')) ?? todayActive[0] ?? null;
  const todayPlanWorkout = (() => {
    if (!todayPlanWorkoutRaw) return null;
    if (todayPlanWorkoutRaw.status === 'completed') return null;
    const isRest = todayPlanWorkoutRaw.day_label?.toLowerCase().includes('rest');
    if (isRest && (todayEntry?.completedRuns?.length ?? 0) > 0) return null;
    return todayPlanWorkoutRaw;
  })();

  // Next upcoming workout (within a week)
  const upcomingWorkout = useMemo(() => nextUpcomingWorkout(planWorkouts), [planWorkouts]);

  // The workout to feature — today's or the next upcoming one
  const featuredWorkout = todayPlanWorkout ?? upcomingWorkout;

  const inlineRecent = recentRuns.slice(0, RECENT_INLINE_LIMIT);
  const inlinePinned = pinnedWorkouts.slice(0, PINNED_INLINE_LIMIT);

  const openNewRun = () => {
    hapticTap();
    track('home_new_run_tapped');
    router.push('/(run)/templates' as any);
  };

  const openAllPinned = () => {
    hapticTap();
    track('home_see_all_pinned_tapped');
    router.navigate(activityHref({ filter: 'pinned' }) as any);
  };

  const openAllRecent = () => {
    hapticTap();
    track('home_see_all_recent_tapped');
    router.navigate(activityHref() as any);
  };

  const openUpcoming = (pw: PlanWorkout) => {
    track('home_upcoming_tapped', { days_out: dayDiff(pw.date) });
    requestCalendarDate(pw.date, pw.id, 'home');
    router.push(activityCalendarHref() as any);
  };

  const runFeaturedWorkout = (pw: PlanWorkout) => {
    const workoutData = scheduledWorkoutDefinition(pw);
    if (!workoutData) return;
    hapticTap();
    const workout: WorkoutDefinition = {
      ...workoutData,
      id: workoutData.id || generateId(),
      updatedAt: Date.now(),
    };
    track('home_upcoming_run', {
      workout_id: workout.id,
      plan_workout_id: pw.id,
      days_out: dayDiff(pw.date),
    });
    setTempWorkout(workout, {
      source: 'home_next_run',
      planWorkoutId: pw.id,
      plannedDate: pw.date,
    });
    prepareWorkoutAudio(workout);
    router.push(`/workout/ready/${workout.id}` as any);
  };

  const openRecentRun = (run: CompletedWorkout) => {
    const draft = { ...run.configuration!, id: generateId(), updatedAt: Date.now() };
    setTempWorkout(draft, {
      source: 'recent_edit',
      templateId: run.templateId,
      originalRunCompletedAt: run.completedAt,
    });
    router.push({ pathname: '/workout/configure' as any, params: { id: draft.id } });
  };

  const repeatRecentRun = (run: CompletedWorkout) => {
    hapticTap();
    const draft = { ...run.configuration!, id: generateId(), updatedAt: Date.now() };
    setTempWorkout(draft, {
      source: 'recent_repeat',
      templateId: run.templateId,
      originalRunCompletedAt: run.completedAt,
    });
    router.push(`/workout/ready/${draft.id}` as any);
  };

  const openPinnedWorkout = (workout: WorkoutDefinition) => {
    hapticTap();
    track('home_favorite_tapped', { workout_id: workout.id });
    const draft = { ...workout, id: generateId(), updatedAt: Date.now() };
    setTempWorkout(draft, {
      source: 'favorites',
      templateId: workout.id,
      templateCreatedAt: workout.createdAt,
    });
    router.push({ pathname: '/workout/configure' as any, params: { id: draft.id } });
  };

  const runPinnedWorkout = (workout: WorkoutDefinition) => {
    hapticTap();
    track('home_favorite_run', { workout_id: workout.id });
    const draft = { ...workout, id: generateId(), updatedAt: Date.now() };
    setTempWorkout(draft, {
      source: 'favorites',
      templateId: workout.id,
      templateCreatedAt: workout.createdAt,
    });
    router.push(`/workout/ready/${draft.id}` as any);
  };

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={Colors.primary} size="large" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Upcoming workout ── */}
        {featuredWorkout && (
          <View style={styles.upcomingCard}>
            <TouchableOpacity
              style={styles.upcomingCardPress}
              onPress={() => openUpcoming(featuredWorkout)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="View schedule"
            >
              <Text style={styles.upcomingTitle}>Upcoming workout</Text>
              <Text style={styles.upcomingDetail}>
                {formatUpcomingDate(featuredWorkout.date)}
                {' \u00b7 '}
                {scheduledWorkoutDetail(featuredWorkout)}
              </Text>
              <View style={styles.upcomingLink}>
                <Text style={styles.upcomingLinkText}>View schedule</Text>
                <Ionicons name="chevron-forward" size={14} color={Colors.primary} />
              </View>
            </TouchableOpacity>
            {canStartScheduledWorkout(featuredWorkout) && (
              <TouchableOpacity
                style={styles.repeatBtn}
                accessibilityRole="button"
                accessibilityLabel={`Start ${scheduledWorkoutDetail(featuredWorkout)}`}
                onPress={() => runFeaturedWorkout(featuredWorkout)}
                activeOpacity={0.7}
              >
                <Ionicons name="play" size={14} color={Colors.primary} />
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* ── New workout ── */}
        <TouchableOpacity
          style={styles.newRunCard}
          onPress={openNewRun}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="New workout"
        >
          <View style={styles.newRunLeft}>
            <View style={styles.newRunIcon}>
              <MaterialCommunityIcons name="plus-thick" size={20} color={Colors.black} />
            </View>
            <Text style={styles.newRunTitle}>New workout</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={Colors.black} />
        </TouchableOpacity>

        {/* ── Pinned workouts ── */}
        {pinnedWorkouts.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleRow}>
                <Text style={styles.sectionTitle}>Pinned</Text>
                <MaterialCommunityIcons
                  name="pin"
                  size={16}
                  color={Colors.textPrimary}
                  style={styles.sectionTitleIcon}
                />
              </View>
              {pinnedWorkouts.length > PINNED_INLINE_LIMIT && (
                <TouchableOpacity
                  onPress={openAllPinned}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="See all pinned workouts"
                >
                  <Text style={styles.viewAllText}>See all pinned</Text>
                </TouchableOpacity>
              )}
            </View>
            {inlinePinned.map((workout) => {
              const secs = totalWorkoutSeconds(workout);
              return (
                <View key={workout.id} style={styles.recentCard}>
                  <TouchableOpacity
                    style={styles.recentCardPress}
                    onPress={() => openPinnedWorkout(workout)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={workout.name}
                  >
                    <Ionicons
                      name={classificationIcon(classifyWorkout(workout)) as any}
                      size={16}
                      color={Colors.textMuted}
                    />
                    <View style={styles.recentCardMain}>
                      <Text style={styles.recentName} numberOfLines={1}>
                        {workout.name}
                      </Text>
                      <Text style={styles.recentMeta}>
                        {secs > 0 ? formatTime(secs) : ''}
                      </Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.repeatBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`Run ${workout.name}`}
                    onPress={() => runPinnedWorkout(workout)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="play" size={14} color={Colors.primary} />
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}

        {/* ── Recently completed ── */}
        {inlineRecent.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleRow}>
                <Text style={styles.sectionTitle}>Recently Completed</Text>
                <MaterialCommunityIcons
                  name="history"
                  size={16}
                  color={Colors.textPrimary}
                  style={styles.sectionTitleIcon}
                />
              </View>
              {recentRuns.length > RECENT_INLINE_LIMIT && (
                <TouchableOpacity
                  onPress={openAllRecent}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="See all completed workouts"
                >
                  <Text style={styles.viewAllText}>See all</Text>
                </TouchableOpacity>
              )}
            </View>

            {inlineRecent.map((run) => {
              const config = run.configuration!;
              const secs = totalWorkoutSeconds(config);
              const ago = formatRelativeDate(run.completedAt);
              return (
                <View key={run.id} style={styles.recentCard}>
                  <TouchableOpacity
                    style={styles.recentCardPress}
                    onPress={() => openRecentRun(run)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel={config.name || run.workoutName}
                  >
                    <Ionicons
                      name={classificationIcon(resolveWorkoutClassification(run.activityType)) as any}
                      size={16}
                      color={Colors.textMuted}
                    />
                    <View style={styles.recentCardMain}>
                      <Text style={styles.recentName} numberOfLines={1}>
                        {config.name || run.workoutName}
                      </Text>
                      <Text style={styles.recentMeta}>
                        {secs > 0 ? formatTime(secs) : ''} {ago}
                      </Text>
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.repeatBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`Repeat ${config.name || run.workoutName}`}
                    onPress={() => repeatRecentRun(run)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="play" size={14} color={Colors.primary} />
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      <LapsedSurveySheet />
    </View>
  );
}

/* ── Styles ──────────────────────────────────────────────────────────── */

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
  },
  scroll: {
    padding: Spacing.md,
    paddingBottom: Spacing.xxl,
  },

  // New workout
  newRunCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    marginBottom: Spacing.lg,
  },
  newRunLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  newRunIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  newRunTitle: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    color: Colors.black,
  },

  // Indoor bike
  indoorBikeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  indoorBikeLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  indoorBikeTitle: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  indoorBikeSubtitle: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    marginTop: 1,
  },

  // Section
  section: {
    marginBottom: Spacing.lg,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  sectionTitle: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    color: Colors.textPrimary,
    marginBottom: Spacing.md,
  },
  sectionTitleIcon: {
    marginBottom: Spacing.md,
  },
  viewAllText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.primary,
  },

  // Upcoming workout
  upcomingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    marginBottom: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    gap: Spacing.md,
  },
  upcomingCardPress: {
    flex: 1,
  },
  upcomingTitle: {
    fontSize: FontSize.md,
    fontWeight: '800',
    color: Colors.textPrimary,
    marginBottom: Spacing.xs,
  },
  upcomingDetail: {
    fontSize: FontSize.sm,
    color: Colors.primary,
    marginBottom: Spacing.sm,
  },
  upcomingLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  upcomingLinkText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.primary,
  },

  // Recent cards
  recentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.xs,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  recentCardPress: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  recentCardMain: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  recentName: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  recentMeta: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
  },
  repeatBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#233C30',
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  repeatBtnText: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    color: Colors.black,
  },
});
