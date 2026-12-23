/**
 * Recent workouts — full-page modal listing completed workout configurations.
 * Replaces the bottom sheet previously used on the Run page.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  CompletedWorkout,
  WorkoutDefinition,
  totalWorkoutSeconds,
  formatTime,
  generateId,
} from '../src/workout/workoutTypes';
import type { WorkoutBlock } from '../src/workout/workoutTypes';
import { loadHistory } from '../src/workout/workoutStorage';
import { setTempWorkout } from '../src/workout/tempWorkoutCache';
import { formatRelativeDate } from '../src/components/RecentRunsSheet';
import { hapticTap } from '../src/audio/haptics';
import { Colors, Spacing, FontSize, BorderRadius } from '../src/constants/theme';

const RECENT_LIMIT = 50;

function structureKey(w: WorkoutDefinition): string {
  const stripBlock = (b: WorkoutBlock): any => {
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

export default function RecentRunsScreen() {
  const router = useRouter();
  const [runs, setRuns] = useState<CompletedWorkout[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadHistory().then((history) => {
      setRuns(getRecentWorkouts(history, RECENT_LIMIT));
      setLoading(false);
    });
  }, []);

  const openRun = (run: CompletedWorkout) => {
    const draft = { ...run.configuration!, id: generateId(), updatedAt: Date.now() };
    setTempWorkout(draft, { source: 'recent_edit', templateId: run.templateId });
    router.push({ pathname: '/workout/configure' as any, params: { id: draft.id } });
  };

  const repeatRun = (run: CompletedWorkout) => {
    hapticTap();
    const draft = { ...run.configuration!, id: generateId(), updatedAt: Date.now() };
    setTempWorkout(draft, { source: 'recent_repeat', templateId: run.templateId });
    router.push(`/workout/run/${draft.id}?autoStart=1` as any);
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
      <FlatList
        data={runs}
        keyExtractor={(run) => run.id}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        renderItem={({ item: run }) => {
          const config = run.configuration!;
          const secs = totalWorkoutSeconds(config);
          return (
            <TouchableOpacity style={styles.card} onPress={() => openRun(run)} activeOpacity={0.7}>
              <View style={styles.cardMain}>
                <Text style={styles.name} numberOfLines={1}>
                  {config.name || run.workoutName}
                </Text>
                <Text style={styles.meta}>
                  {secs > 0 ? formatTime(secs) : ''} {formatRelativeDate(run.completedAt)}
                </Text>
              </View>
              <TouchableOpacity style={styles.repeatBtn} onPress={() => repeatRun(run)} activeOpacity={0.7}>
                <Ionicons name="play" size={14} color={Colors.black} />
                <Text style={styles.repeatText}>Repeat</Text>
              </TouchableOpacity>
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons name="time-outline" size={48} color={Colors.textMuted} />
            <Text style={styles.emptyTitle}>No recent workouts</Text>
            <Text style={styles.emptyText}>
              Complete a workout and it will show up here.
            </Text>
          </View>
        }
      />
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
  listContent: {
    padding: Spacing.md,
    paddingBottom: Spacing.xxl * 2,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.xs,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  cardMain: {
    flex: 1,
    marginRight: Spacing.sm,
  },
  name: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  meta: {
    fontSize: FontSize.sm,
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
  repeatText: {
    fontSize: FontSize.xs,
    fontWeight: '800',
    color: Colors.black,
  },
  emptyContainer: {
    alignItems: 'center',
    marginTop: Spacing.xxl * 2,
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
