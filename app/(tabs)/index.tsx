/**
 * Home tab — simple, uncluttered entry point.
 *
 * Four big workout template buttons, an upcoming workout card when
 * something is on the calendar, and a compact recent-workouts section.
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
import {
  WorkoutDefinition,
  CompletedWorkout,
  generateId,
  totalWorkoutSeconds,
  formatTime,
  type QuickStartType,
} from '../../src/workout/workoutTypes';
import { loadHistory } from '../../src/workout/workoutStorage';
import { setTempWorkout } from '../../src/workout/tempWorkoutCache';
import { quickStartFactory } from '../../src/workout/quickStartDefaults';
import { hapticTap } from '../../src/audio/haptics';
import { useAuth } from '../../src/contexts/AuthContext';
import { useTrainingPlan } from '../../src/contexts/TrainingPlanContext';
import { LapsedSurveySheet } from '../../src/components/LapsedSurveySheet';
import { RecentRunsSheet, formatRelativeDate } from '../../src/components/RecentRunsSheet';
import { onSyncStatusChange } from '../../src/sync/cloudSync';
import { track } from '../../src/analytics/track';
import { requestCalendarDate } from '../../src/navigation/calendarFocus';
import type { PlanWorkout } from '../../src/types/database';
import { Colors, Spacing, FontSize, BorderRadius } from '../../src/constants/theme';

/* ── Constants ─────────────────────────────────────────────────────── */

const RECENT_INLINE_LIMIT = 3;
const RECENT_SHEET_LIMIT = 50;

const WORKOUT_TEMPLATES: {
  type: QuickStartType;
  label: string;
  subtitle: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
}[] = [
  { type: 'easy_run', label: 'Easy run', subtitle: 'Build endurance', icon: 'leaf-outline', color: Colors.easy },
  { type: 'tempo', label: 'Tempo run', subtitle: 'Sustained effort', icon: 'speedometer-outline', color: Colors.warning },
  { type: 'intervals', label: 'Intervals', subtitle: 'Speed & recovery', icon: 'repeat', color: Colors.danger },
  { type: 'custom', label: 'Custom', subtitle: 'Build your own', icon: 'options-outline', color: Colors.textSecondary },
];

/* ── Helpers ────────────────────────────────────────────────────────── */

function structureKey(w: WorkoutDefinition): string {
  const stripBlock = (b: import('../../src/workout/workoutTypes').WorkoutBlock): any => {
    if (b.blockType === 'segment') {
      return { t: b.segmentType, tgt: b.target, i: b.intensity };
    }
    return { r: b.repetitions, b: b.blocks.map(stripBlock) };
  };
  return JSON.stringify({
    blocks: w.blocks.map(stripBlock),
    target: w.targetDistanceMeters ?? 0,
    category: w.category ?? '',
  });
}

function getRecentWorkouts(history: CompletedWorkout[], limit: number): CompletedWorkout[] {
  const seen = new Set<string>();
  const result: CompletedWorkout[] = [];
  for (const run of history) {
    if (!run.configuration) continue;
    const key = structureKey(run.configuration);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(run);
    if (result.length >= limit) break;
  }
  return result;
}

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

function estimateDuration(pw: PlanWorkout): string | null {
  const wd = pw.workout_data as WorkoutDefinition | null;
  if (!wd) return null;
  const secs = totalWorkoutSeconds(wd);
  if (secs <= 0) return null;
  const mins = Math.round(secs / 60);
  return `${mins} min`;
}

/* ── Component ──────────────────────────────────────────────────────── */

export default function HomeScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { dayEntries, planWorkouts } = useTrainingPlan();
  const [recentRuns, setRecentRuns] = useState<CompletedWorkout[]>([]);
  const [showRecentSheet, setShowRecentSheet] = useState(false);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    const history = await loadHistory();
    setRecentRuns(getRecentWorkouts(history, RECENT_SHEET_LIMIT));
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

  const openQuickStart = (type: QuickStartType) => {
    hapticTap();
    track('home_template_tapped', { type });
    if (type === 'custom') {
      router.push('/workout/new' as any);
      return;
    }
    router.push({ pathname: '/workout/configure' as any, params: { quickStart: type } });
  };

  const openUpcoming = (pw: PlanWorkout) => {
    track('home_upcoming_tapped', { days_out: dayDiff(pw.date) });
    requestCalendarDate(pw.date, pw.id, 'home');
    router.push('/(tabs)/training/calendar' as any);
  };

  const openRecentRun = (run: CompletedWorkout) => {
    const draft = { ...run.configuration!, id: generateId(), updatedAt: Date.now() };
    setTempWorkout(draft, { source: 'recent_edit', templateId: run.templateId });
    router.push({ pathname: '/workout/configure' as any, params: { id: draft.id } });
  };

  const repeatRecentRun = (run: CompletedWorkout) => {
    hapticTap();
    const draft = { ...run.configuration!, id: generateId(), updatedAt: Date.now() };
    setTempWorkout(draft, { source: 'recent_repeat', templateId: run.templateId });
    router.push(`/workout/run/${draft.id}`);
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
        {/* ── Workout templates ── */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Workout templates</Text>
            <TouchableOpacity
              onPress={() => router.push('/(tabs)/training' as any)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              activeOpacity={0.7}
            >
              <Text style={styles.viewAllText}>View all</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.templateGrid}>
            {WORKOUT_TEMPLATES.map((t) => (
              <TouchableOpacity
                key={t.type}
                style={styles.templateCard}
                onPress={() => openQuickStart(t.type)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`${t.label}: ${t.subtitle}`}
              >
                <Text style={styles.templateLabel}>{t.label}</Text>
                <Text style={styles.templateSubtitle}>{t.subtitle}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* ── Upcoming workout ── */}
        {featuredWorkout && (
          <TouchableOpacity
            style={styles.upcomingCard}
            onPress={() => openUpcoming(featuredWorkout)}
            activeOpacity={0.7}
          >
            <Text style={styles.upcomingTitle}>Upcoming workout</Text>
            <Text style={styles.upcomingDetail}>
              {formatUpcomingDate(featuredWorkout.date)}
              {' \u00b7 '}
              {estimateDuration(featuredWorkout) ?? ''}
              {estimateDuration(featuredWorkout) ? ' ' : ''}
              {featuredWorkout.day_label?.toLowerCase() || 'training'}
            </Text>
            <View style={styles.upcomingLink}>
              <Text style={styles.upcomingLinkText}>View schedule</Text>
              <Ionicons name="chevron-forward" size={14} color={Colors.primary} />
            </View>
          </TouchableOpacity>
        )}

        {/* ── Recent workouts ── */}
        {inlineRecent.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Recent workouts</Text>
              {recentRuns.length > RECENT_INLINE_LIMIT && (
                <TouchableOpacity
                  onPress={() => setShowRecentSheet(true)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  activeOpacity={0.7}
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
                <TouchableOpacity
                  key={run.id}
                  style={styles.recentCard}
                  onPress={() => openRecentRun(run)}
                  activeOpacity={0.7}
                >
                  <View style={styles.recentCardMain}>
                    <Text style={styles.recentName} numberOfLines={1}>
                      {config.name || run.workoutName}
                    </Text>
                    <Text style={styles.recentMeta}>
                      {secs > 0 ? formatTime(secs) : ''} {ago}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.repeatBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`Repeat ${config.name || run.workoutName}`}
                    onPress={() => repeatRecentRun(run)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="play" size={14} color={Colors.black} />
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      <LapsedSurveySheet />

      <RecentRunsSheet
        visible={showRecentSheet}
        runs={recentRuns}
        onOpen={(run) => {
          setShowRecentSheet(false);
          openRecentRun(run);
        }}
        onRepeat={(run) => {
          setShowRecentSheet(false);
          repeatRecentRun(run);
        }}
        onClose={() => setShowRecentSheet(false)}
      />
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
  sectionTitle: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  viewAllText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.primary,
  },

  // Templates — 2×2 grid
  templateGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  templateCard: {
    flexBasis: '48%',
    flexGrow: 1,
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  templateLabel: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  templateSubtitle: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
  },

  // Upcoming workout
  upcomingCard: {
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    marginBottom: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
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
    backgroundColor: Colors.primary,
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
