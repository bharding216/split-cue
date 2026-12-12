/**
 * Workouts hub — the runner's preparation screen.
 *
 * Create a workout, browse saved workouts, revisit recent runs,
 * or jump to the training schedule.
 */

import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  LayoutAnimation,
  Platform,
  UIManager,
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
} from '../../../src/workout/workoutTypes';
import { loadWorkouts, loadHistory, deleteWorkout, saveWorkouts } from '../../../src/workout/workoutStorage';
import { setTempWorkout } from '../../../src/workout/tempWorkoutCache';
import { WorkoutCard } from '../../../src/components/WorkoutCard';
import { useShareSheet } from '../../../src/components/ShareSheet';
import { Running101Sheet } from '../../../src/components/Running101Sheet';
import { hapticTap } from '../../../src/audio/haptics';
import { useAuth } from '../../../src/contexts/AuthContext';
import { onSyncStatusChange } from '../../../src/sync/cloudSync';
import { track } from '../../../src/analytics/track';
import { formatRelativeDate } from '../../../src/components/RecentRunsSheet';
import { Colors, Spacing, FontSize, BorderRadius } from '../../../src/constants/theme';
import { useLargeText } from '../../../src/hooks/useLargeText';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const RECENT_LIMIT = 5;

function structureKey(w: WorkoutDefinition): string {
  const stripBlock = (b: import('../../../src/workout/workoutTypes').WorkoutBlock): any => {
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

export default function WorkoutsHubScreen() {
  const router = useRouter();
  const large = useLargeText();
  const { user } = useAuth();
  const [workouts, setWorkouts] = useState<WorkoutDefinition[]>([]);
  const [recentRuns, setRecentRuns] = useState<CompletedWorkout[]>([]);
  const [loading, setLoading] = useState(true);
  const [showRunning101, setShowRunning101] = useState(false);
  const { openShare, shareSheet } = useShareSheet();

  const reload = useCallback(async () => {
    const [data, history] = await Promise.all([loadWorkouts(), loadHistory()]);
    setWorkouts(data);
    setRecentRuns(getRecentWorkouts(history, RECENT_LIMIT));
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [user?.id, reload])
  );

  React.useEffect(() => {
    return onSyncStatusChange((status) => {
      if (status === 'success') reload();
    });
  }, [reload]);

  const handleDelete = async (id: string) => {
    await deleteWorkout(id);
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setWorkouts((prev) => prev.filter((w) => w.id !== id));
  };

  const openRecentRun = (run: CompletedWorkout) => {
    const draft = { ...run.configuration!, id: generateId(), updatedAt: Date.now() };
    setTempWorkout(draft, { source: 'recent_edit', templateId: run.templateId });
    router.push({ pathname: '/workout/configure' as any, params: { id: draft.id } });
  };

  const repeatRecentRun = (run: CompletedWorkout) => {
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
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
      >
        {/* Create workout */}
        <TouchableOpacity
          style={styles.createBtn}
          onPress={() => router.push('/workout/new' as any)}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <Ionicons name="add-circle" size={24} color={Colors.black} />
          <View style={styles.createBtnContent}>
            <Text style={styles.createBtnTitle}>Create workout</Text>
            <Text style={styles.createBtnSubtitle}>Build a custom workout</Text>
          </View>
        </TouchableOpacity>

        {/* Navigation rows */}
        <View style={styles.navSection}>
          <TouchableOpacity
            style={styles.navRow}
            onPress={() => {/* scrolls down to saved workouts */}}
            activeOpacity={0.7}
          >
            <Ionicons name="star-outline" size={22} color={Colors.textSecondary} />
            <View style={styles.navRowContent}>
              <Text style={styles.navRowTitle}>Saved workouts</Text>
              <Text style={styles.navRowSubtitle}>{workouts.length} workout{workouts.length !== 1 ? 's' : ''}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.navRow}
            onPress={() => {
              track('workouts_recent_tapped');
            }}
            activeOpacity={0.7}
          >
            <Ionicons name="time-outline" size={22} color={Colors.textSecondary} />
            <View style={styles.navRowContent}>
              <Text style={styles.navRowTitle}>Recent workouts</Text>
              <Text style={styles.navRowSubtitle}>Repeat or edit past runs</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.navRow}
            onPress={() => router.push('/(tabs)/training/calendar' as any)}
            activeOpacity={0.7}
          >
            <Ionicons name="calendar-outline" size={22} color={Colors.textSecondary} />
            <View style={styles.navRowContent}>
              <Text style={styles.navRowTitle}>Training schedule</Text>
              <Text style={styles.navRowSubtitle}>Plan and schedule upcoming runs</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
          </TouchableOpacity>
        </View>

        {/* Your workouts */}
        {workouts.length > 0 && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Your workouts</Text>
              <TouchableOpacity
                onPress={() => {
                  track('running101_opened', { source: 'workouts_hub' });
                  setShowRunning101(true);
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                activeOpacity={0.7}
              >
                <View style={styles.infoBtn}>
                  <Ionicons name="information-circle-outline" size={16} color={Colors.primary} />
                  <Text style={styles.infoBtnText}>Running 101</Text>
                </View>
              </TouchableOpacity>
            </View>
            {workouts.map((item) => (
              <WorkoutCard
                key={item.id}
                workout={item}
                onStart={() => router.push(`/workout/run/${item.id}`)}
                onEdit={() => router.push({ pathname: '/workout/configure' as any, params: { id: item.id } })}
                onDelete={() => handleDelete(item.id)}
                onShare={() =>
                  openShare({ kind: 'structure', workout: item, workoutName: item.name, surface: 'workouts_hub' })
                }
                drag={() => {}}
                isActive={false}
              />
            ))}
          </View>
        )}

        {workouts.length === 0 && (
          <View style={styles.emptyBlock}>
            <Ionicons name="barbell-outline" size={48} color={Colors.textMuted} />
            <Text style={styles.emptyTitle}>No saved workouts yet</Text>
            <Text style={styles.emptyText}>
              Create a workout above, or finish a run to see it here.
            </Text>
          </View>
        )}

        {/* Recent runs */}
        {recentRuns.length > 0 && (
          <View style={styles.sectionBlock}>
            <Text style={styles.sectionTitle}>Recently used</Text>
            {recentRuns.map((run) => {
              const config = run.configuration!;
              const secs = totalWorkoutSeconds(config);
              const ago = formatRelativeDate(run.completedAt);
              return (
                <TouchableOpacity
                  key={run.id}
                  style={[styles.recentCard, large && styles.recentCardLarge]}
                  onPress={() => openRecentRun(run)}
                  activeOpacity={0.7}
                >
                  <View style={[styles.recentCardMain, large && styles.recentCardMainLarge]}>
                    <Text style={styles.recentName} numberOfLines={large ? 3 : 1}>
                      {config.name || run.workoutName}
                    </Text>
                    <Text style={styles.recentMeta}>
                      {secs > 0 ? formatTime(secs) : ''} {ago}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.repeatBtn, large && styles.repeatBtnLarge]}
                    accessibilityRole="button"
                    accessibilityLabel={`Repeat ${config.name || run.workoutName}`}
                    onPress={() => repeatRecentRun(run)}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="play" size={14} color={Colors.black} />
                    <Text style={styles.repeatBtnText}>Repeat</Text>
                  </TouchableOpacity>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      {shareSheet}
      <Running101Sheet visible={showRunning101} onClose={() => setShowRunning101(false)} />
    </View>
  );
}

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
  list: {
    padding: Spacing.md,
    paddingBottom: Spacing.xxl * 2,
  },

  // Create button
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    gap: Spacing.md,
    marginBottom: Spacing.md,
  },
  createBtnContent: {
    flex: 1,
  },
  createBtnTitle: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    color: Colors.black,
  },
  createBtnSubtitle: {
    fontSize: FontSize.sm,
    color: Colors.black,
    opacity: 0.7,
    marginTop: 2,
  },

  // Navigation rows
  navSection: {
    marginBottom: Spacing.lg,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.xs,
    gap: Spacing.md,
  },
  navRowContent: {
    flex: 1,
  },
  navRowTitle: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  navRowSubtitle: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    marginTop: 1,
  },

  // Section
  sectionBlock: {
    marginBottom: Spacing.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  sectionTitle: {
    fontSize: FontSize.md,
    fontWeight: '800',
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
  },
  infoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  infoBtnText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.primary,
  },

  // Recent cards
  recentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.md,
    padding: Spacing.sm + 2,
    marginBottom: Spacing.xs,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  recentCardLarge: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  recentCardMain: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  recentCardMainLarge: {
    flex: 0,
    marginRight: 0,
    marginBottom: Spacing.sm,
  },
  recentName: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  recentMeta: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
  },
  repeatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    paddingVertical: Spacing.xs + 2,
    paddingHorizontal: Spacing.sm + 2,
    borderRadius: BorderRadius.md,
    gap: 4,
  },
  repeatBtnLarge: {
    alignSelf: 'flex-start',
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  repeatBtnText: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    color: Colors.black,
  },

  // Empty
  emptyBlock: {
    alignItems: 'center',
    marginTop: Spacing.xxl,
    marginBottom: Spacing.lg,
  },
  emptyTitle: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
  },
  emptyText: {
    fontSize: FontSize.md,
    color: Colors.textMuted,
    textAlign: 'center',
    paddingHorizontal: Spacing.xl,
  },
});
