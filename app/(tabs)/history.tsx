/**
 * History tab — understand your prior runs.
 *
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
import { onSyncStatusChange } from '../../src/sync/cloudSync';
import { formatDistance } from '../../src/units/format';
import { DEFAULT_SETTINGS } from '../../src/workout/workoutTypes';
import type { PaceUnit } from '../../src/pace/paceTypes';
import { resolveWorkoutClassification, classificationIcon, type WorkoutClassification } from '../../src/workout/activityType';
import { Colors, Spacing, FontSize, BorderRadius, MaxFontScale } from '../../src/constants/theme';
import { runDetailsHref } from '../../src/navigation/runRoutes';

/* ── Types ──────────────────────────────────────────────────────────── */

interface HistoryItem {
  kind: 'completed';
  entry: CompletedWorkout;
}

type ListItem = HistoryItem;

interface Section {
  title: string;
  runCount: number;
  totalDistanceMeters: number;
  data: ListItem[];
}

/* ── Helpers ────────────────────────────────────────────────────────── */

function monthKey(epoch: number): string {
  const d = new Date(epoch);
  return `${d.toLocaleString(undefined, { month: 'long' })} ${d.getFullYear()}`;
}

function formatDate(epoch: number): string {
  const d = new Date(epoch);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/* ── Component ──────────────────────────────────────────────────────── */

export default function HistoryScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [history, setHistory] = useState<CompletedWorkout[]>([]);
  const [paceUnit, setPaceUnit] = useState<PaceUnit>(DEFAULT_SETTINGS.paceUnit);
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

  const hasMixedActivities = useMemo(() => {
    let hasRunning = false;
    let hasOther = false;
    for (const h of history) {
      if (resolveWorkoutClassification(h.activityType) === 'running') hasRunning = true;
      else hasOther = true;
      if (hasRunning && hasOther) return true;
    }
    return false;
  }, [history]);

  const [activityFilter, setActivityFilter] = useState<'all' | WorkoutClassification>('all');

  // Reset filter when mixed activities change (e.g. all cycling deleted)
  useEffect(() => {
    if (!hasMixedActivities && activityFilter !== 'all') setActivityFilter('all');
  }, [hasMixedActivities, activityFilter]);

  const filteredHistory = useMemo(
    () =>
      activityFilter === 'all'
        ? history
        : history.filter((h) => resolveWorkoutClassification(h.activityType) === activityFilter),
    [history, activityFilter],
  );

  // Build sections grouped by month
  const sections = useMemo<Section[]>(() => {
    const groups = new Map<string, HistoryItem[]>();
    for (const entry of filteredHistory) {
      const key = monthKey(entry.completedAt);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push({ kind: 'completed', entry });
    }

    return Array.from(groups.entries()).map(([title, data]) => ({
      title,
      runCount: data.length,
      totalDistanceMeters: data.reduce(
        (sum, item) => sum + (item.entry.totalDistanceMeters ?? 0),
        0,
      ),
      data,
    }));
  }, [filteredHistory]);

  const handleViewRun = (entryId: string) => {
    const entry = history.find((item) => item.id === entryId);
    router.push(runDetailsHref(entryId, entry?.workoutName) as any);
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
      {hasMixedActivities && (
        <View style={styles.filterRow}>
          {([
            { value: 'all' as const, label: 'All', icon: undefined },
            { value: 'running' as const, label: 'Running', icon: 'footsteps-outline' },
            { value: 'indoor_cycling' as const, label: 'Indoor bike', icon: 'bicycle-outline' },
          ] as const).map(({ value, label, icon }) => {
            const active = activityFilter === value;
            return (
              <TouchableOpacity
                key={value}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setActivityFilter(value)}
                activeOpacity={0.7}
              >
                {icon && <Ionicons name={icon as any} size={13} color={active ? Colors.primary : Colors.textMuted} />}
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.entry.id}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            <Text style={styles.sectionSummary}>
              {section.runCount} {hasMixedActivities
                ? (section.runCount === 1 ? 'workout' : 'workouts')
                : (section.runCount === 1 ? 'run' : 'runs')}
              {section.totalDistanceMeters > 0
                ? ` \u00b7 ${formatDistance(section.totalDistanceMeters, paceUnit)}`
                : ''}
            </Text>
          </View>
        )}
        renderItem={({ item }) => {
          const entry = item.entry;
          const entryActivity = resolveWorkoutClassification(entry.activityType);
          const isCycling = entryActivity === 'indoor_cycling';
          const hidesDistance = isCycling || entryActivity === 'strength';
          const accentColor = isCycling ? Colors.accent : Colors.primary;
          return (
            <TouchableOpacity
              style={styles.card}
              onPress={() => handleViewRun(entry.id)}
              activeOpacity={0.7}
            >
              <View style={[styles.cardAccent, { backgroundColor: accentColor }]} />
              <View style={styles.cardBody}>
                <View style={styles.cardNameRow}>
                  {hasMixedActivities && (
                    <Ionicons
                      name={classificationIcon(entryActivity) as any}
                      size={14}
                      color={Colors.textMuted}
                      style={{ marginRight: 6 }}
                    />
                  )}
                  <Text style={styles.cardName} numberOfLines={1}>
                    {entry.workoutName}
                  </Text>
                </View>
                <Text style={styles.cardMeta}>
                  {formatDate(entry.completedAt)}
                  {!hidesDistance && entry.totalDistanceMeters != null && entry.totalDistanceMeters > 0
                    ? ` \u00b7 ${formatDistance(entry.totalDistanceMeters, paceUnit)}`
                    : ''}
                  {' \u00b7 '}
                  {formatTime(Math.floor(entry.totalDurationMs / 1000))}
                  {isCycling && entry.heartRate
                    ? ` \u00b7 ${entry.heartRate.avg} bpm avg`
                    : ''}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
            </TouchableOpacity>
          );
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Ionicons
              name="bar-chart-outline"
              size={48}
              color={Colors.textMuted}
            />
            <Text style={styles.emptyTitle} maxFontSizeMultiplier={MaxFontScale.display}>
              No history yet
            </Text>
            <Text style={styles.emptyText}>
              Every running story starts somewhere.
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
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    gap: Spacing.xs,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: Spacing.sm + 2,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  filterChipActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary + '18',
  },
  filterChipText: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  filterChipTextActive: {
    color: Colors.primary,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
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
  cardNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
