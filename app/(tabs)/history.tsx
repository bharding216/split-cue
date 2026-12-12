/**
 * History tab — understand your prior runs.
 *
 * Filter by All / Runs / Workouts / Planned.
 * Completed entries are grouped by month.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  SectionList,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  CompletedWorkout,
  formatTime,
} from '../../src/workout/workoutTypes';
import { loadHistory, loadSettings } from '../../src/workout/workoutStorage';
import { useAuth } from '../../src/contexts/AuthContext';
import { useTrainingPlan } from '../../src/contexts/TrainingPlanContext';
import { onSyncStatusChange } from '../../src/sync/cloudSync';
import { formatDistance } from '../../src/units/format';
import { DEFAULT_SETTINGS } from '../../src/workout/workoutTypes';
import type { PaceUnit } from '../../src/pace/paceTypes';
import type { PlanWorkout } from '../../src/types/database';
import type { WorkoutDefinition } from '../../src/workout/workoutTypes';
import { Colors, Spacing, FontSize, BorderRadius, MaxFontScale } from '../../src/constants/theme';

/* ── Types ──────────────────────────────────────────────────────────── */

type FilterKey = 'all' | 'runs' | 'workouts' | 'planned';

interface HistoryItem {
  kind: 'completed';
  entry: CompletedWorkout;
}

interface PlannedItem {
  kind: 'planned';
  pw: PlanWorkout;
}

type ListItem = HistoryItem | PlannedItem;

interface Section {
  title: string;
  runCount: number;
  totalDistanceMeters: number;
  data: ListItem[];
}

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'runs', label: 'Runs' },
  { key: 'workouts', label: 'Workouts' },
  { key: 'planned', label: 'Planned' },
];

/* ── Helpers ────────────────────────────────────────────────────────── */

function isStructured(entry: CompletedWorkout): boolean {
  if (!entry.configuration) return false;
  return entry.configuration.blocks.length > 1;
}

function monthKey(epoch: number): string {
  const d = new Date(epoch);
  return `${d.toLocaleString(undefined, { month: 'long' })} ${d.getFullYear()}`;
}

function monthKeyFromDate(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00');
  return `${d.toLocaleString(undefined, { month: 'long' })} ${d.getFullYear()}`;
}

function formatDate(epoch: number): string {
  const d = new Date(epoch);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatPlannedDate(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function todayDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ── Component ──────────────────────────────────────────────────────── */

export default function HistoryScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { planWorkouts } = useTrainingPlan();
  const [history, setHistory] = useState<CompletedWorkout[]>([]);
  const [paceUnit, setPaceUnit] = useState<PaceUnit>(DEFAULT_SETTINGS.paceUnit);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [loading, setLoading] = useState(true);

  const reload = useCallback(() => {
    Promise.all([loadHistory(), loadSettings()]).then(([h, s]) => {
      setHistory(h);
      setPaceUnit(s.paceUnit);
      setLoading(false);
    });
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

  // Upcoming planned workouts (for "Planned" filter)
  const planned = useMemo(() => {
    const today = todayDateKey();
    return planWorkouts
      .filter(
        (pw) =>
          pw.status === 'planned' &&
          pw.date >= today &&
          !pw.day_label?.toLowerCase().includes('rest'),
      )
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [planWorkouts]);

  // Build sections based on active filter
  const sections = useMemo<Section[]>(() => {
    if (filter === 'planned') {
      const groups = new Map<string, PlannedItem[]>();
      for (const pw of planned) {
        const key = monthKeyFromDate(pw.date);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push({ kind: 'planned', pw });
      }
      return Array.from(groups.entries()).map(([title, data]) => ({
        title,
        runCount: data.length,
        totalDistanceMeters: 0,
        data,
      }));
    }

    let filtered = history;
    if (filter === 'runs') {
      filtered = history.filter((h) => !isStructured(h));
    } else if (filter === 'workouts') {
      filtered = history.filter((h) => isStructured(h));
    }

    const groups = new Map<string, HistoryItem[]>();
    for (const entry of filtered) {
      const key = monthKey(entry.completedAt);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push({ kind: 'completed', entry });
    }

    return Array.from(groups.entries()).map(([title, data]) => ({
      title,
      runCount: data.length,
      totalDistanceMeters: data.reduce(
        (sum, item) => sum + (item.kind === 'completed' ? item.entry.totalDistanceMeters ?? 0 : 0),
        0,
      ),
      data,
    }));
  }, [history, planned, filter]);

  const handleViewRun = (entryId: string) => {
    router.push(`/run/${entryId}` as any);
  };

  const handleViewPlanned = (pw: PlanWorkout) => {
    router.push({
      pathname: '/(tabs)/training/workout-detail' as any,
      params: { workoutId: pw.id },
    });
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
      {/* Filter chips */}
      <View style={styles.filterRow}>
        {FILTERS.map((f) => (
          <TouchableOpacity
            key={f.key}
            style={[styles.filterChip, filter === f.key && styles.filterChipActive]}
            onPress={() => setFilter(f.key)}
            activeOpacity={0.7}
          >
            <Text style={[styles.filterChipText, filter === f.key && styles.filterChipTextActive]}>
              {f.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) =>
          item.kind === 'completed' ? item.entry.id : item.pw.id
        }
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <Text style={styles.sectionSummary}>
              {section.runCount} {section.runCount === 1 ? 'run' : 'runs'}
              {section.totalDistanceMeters > 0
                ? ` \u00b7 ${formatDistance(section.totalDistanceMeters, paceUnit)}`
                : ''}
            </Text>
          </View>
        )}
        renderItem={({ item }) => {
          if (item.kind === 'planned') {
            const wd = item.pw.workout_data as WorkoutDefinition | null;
            return (
              <TouchableOpacity
                style={styles.card}
                onPress={() => handleViewPlanned(item.pw)}
                activeOpacity={0.7}
              >
                <View style={[styles.cardAccent, { backgroundColor: Colors.accent }]} />
                <View style={styles.cardBody}>
                  <View style={styles.cardRow}>
                    <Text style={styles.cardName} numberOfLines={1}>
                      {wd?.name || item.pw.day_label || 'Training'}
                    </Text>
                    <View style={styles.plannedBadge}>
                      <Text style={styles.plannedBadgeText}>Planned</Text>
                    </View>
                  </View>
                  <Text style={styles.cardMeta}>
                    {formatPlannedDate(item.pw.date)}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
              </TouchableOpacity>
            );
          }

          const entry = item.entry;
          return (
            <TouchableOpacity
              style={styles.card}
              onPress={() => handleViewRun(entry.id)}
              activeOpacity={0.7}
            >
              <View style={[styles.cardAccent, { backgroundColor: Colors.primary }]} />
              <View style={styles.cardBody}>
                <Text style={styles.cardName} numberOfLines={1}>
                  {entry.workoutName}
                </Text>
                <Text style={styles.cardMeta}>
                  {formatDate(entry.completedAt)}
                  {entry.totalDistanceMeters != null && entry.totalDistanceMeters > 0
                    ? ` \u00b7 ${formatDistance(entry.totalDistanceMeters, paceUnit)}`
                    : ''}
                  {' \u00b7 '}
                  {formatTime(Math.floor(entry.totalDurationMs / 1000))}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons
              name={filter === 'planned' ? 'calendar-outline' : 'bar-chart-outline'}
              size={48}
              color={Colors.textMuted}
            />
            <Text style={styles.emptyTitle} maxFontSizeMultiplier={MaxFontScale.display}>
              {filter === 'planned' ? 'No planned workouts' : 'No history yet'}
            </Text>
            <Text style={styles.emptyText}>
              {filter === 'planned'
                ? 'Schedule workouts from the training calendar.'
                : 'Complete a workout and it will show up here.'}
            </Text>
          </View>
        }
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

  // Filters
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  filterChip: {
    paddingVertical: Spacing.xs + 2,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.xl,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  filterChipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  filterChipText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  filterChipTextActive: {
    color: Colors.black,
  },

  // List
  list: {
    padding: Spacing.md,
    paddingBottom: Spacing.xxl * 2,
  },

  // Section header
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
  },
  sectionTitle: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  sectionSummary: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
  },

  // Card
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.md,
    marginBottom: Spacing.sm,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  cardAccent: {
    width: 4,
    alignSelf: 'stretch',
  },
  cardBody: {
    flex: 1,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.md,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardName: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
    flex: 1,
    marginRight: Spacing.sm,
  },
  cardMeta: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    marginTop: 2,
  },

  // Planned badge
  plannedBadge: {
    backgroundColor: Colors.accent + '22',
    paddingVertical: 2,
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.sm,
  },
  plannedBadgeText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.accent,
  },

  // Empty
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
