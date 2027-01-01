/**
 * Stats — understand your progress over time.
 *
 * Period filters (7D, 4W, 3M, 1Y) with summary cards,
 * a weekly distance chart, and personal bests.
 */

import React, { useMemo, useCallback, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, useWindowDimensions } from 'react-native';
import { TouchableOpacity } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTrainingPlan } from '../../../src/contexts/TrainingPlanContext';
import { trackViewChanged } from '../../../src/analytics/tabTracking';
import { computeStats } from '../../../src/stats/personalRecords';
import type { StatsSnapshot, PersonalRecord, AwardBadge } from '../../../src/stats/personalRecords';
import { RecordsGrid, AwardsList } from '../../../src/components/PersonalBests';
import { useShareSheet } from '../../../src/components/ShareSheet';
import {
  achievementFromRecord,
  achievementFromAward,
} from '../../../src/stats/achievementMoment';
import { statsPeriodForHistory, type StatsPeriod } from '../../../src/stats/historySummary';
import { Colors, Spacing, FontSize, BorderRadius, MaxFontScale } from '../../../src/constants/theme';
import { useUnits } from '../../../src/hooks/useUnits';
import { METERS_PER_MILE } from '../../../src/workout/workoutTypes';
import type { CompletedWorkout } from '../../../src/workout/workoutTypes';
import { runningDistanceMeters, runningDurationMs } from '../../../src/workout/runningMetrics';
import { resolveWorkoutClassification } from '../../../src/workout/activityType';
import {
  distanceUnitLabel,
  formatPaceValue,
  paceUnitLabel,
  toDisplayDistance,
} from '../../../src/units/format';

/* ── Period filtering ──────────────────────────────────────────────── */

type Period = StatsPeriod;

const PERIODS: { key: Period; label: string; days: number }[] = [
  { key: '7D', label: '7D', days: 7 },
  { key: '4W', label: '4W', days: 28 },
  { key: '3M', label: '3M', days: 90 },
  { key: '1Y', label: '1Y', days: 365 },
];

interface PeriodStats {
  distance: number;
  runs: number;
  timeMs: number;
  avgPaceMinPerMile: number | null;
}

function computePeriodStats(entries: CompletedWorkout[]): PeriodStats {
  let distance = 0;
  let runTimeMs = 0;
  let timeMs = 0;
  let runCount = 0;
  for (const e of entries) {
    const classification = resolveWorkoutClassification(e.activityType);
    const runDistance = runningDistanceMeters(e);
    const runDuration = runningDurationMs(e);
    timeMs += e.totalDurationMs;
    if (classification === 'running' || (classification === 'multisport' && (runDistance > 0 || runDuration > 0))) {
      runCount += 1;
      distance += runDistance;
      runTimeMs += runDuration;
    }
  }
  // Average pace uses only running distance and running time
  const avgPace =
    distance > 0 ? (runTimeMs / 60_000) / (distance / METERS_PER_MILE) : null;
  return { distance, runs: runCount, timeMs, avgPaceMinPerMile: avgPace };
}

function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return current > 0 ? 100 : null;
  return Math.round(((current - previous) / previous) * 100);
}

function formatDuration(ms: number): string {
  const totalMin = Math.floor(ms / 60_000);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

/* ── Weekly bar chart ──────────────────────────────────────────────── */

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function WeeklyDistanceChart({
  history,
  paceUnit,
}: {
  history: CompletedWorkout[];
  paceUnit: import('../../../src/pace/paceTypes').PaceUnit;
}) {
  const dailyMeters = useMemo(() => {
    const today = new Date();
    const dayOfWeek = today.getDay();
    const startOfWeek = new Date(today);
    startOfWeek.setDate(today.getDate() - ((dayOfWeek + 6) % 7));
    startOfWeek.setHours(0, 0, 0, 0);

    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 7);

    const daily = Array(7).fill(0) as number[];
    for (const h of history) {
      const d = new Date(h.completedAt);
      if (d >= startOfWeek && d < endOfWeek) {
        const slot = (d.getDay() + 6) % 7;
        daily[slot] += runningDistanceMeters(h);
      }
    }
    return daily;
  }, [history]);

  const maxMeters = Math.max(...dailyMeters, 1);
  const maxDisplay = toDisplayDistance(maxMeters, paceUnit);
  const unit = distanceUnitLabel(paceUnit);

  // Generate 3 y-axis ticks: 0, mid, max
  const ticks = useMemo(() => {
    if (maxDisplay < 0.1) return [0];
    const mid = maxDisplay / 2;
    return [maxDisplay, mid, 0];
  }, [maxDisplay]);

  return (
    <View style={chartStyles.container}>
      <Text style={chartStyles.title}>Weekly distance</Text>
      <View style={chartStyles.chartRow}>
        {/* Y-axis labels */}
        <View style={chartStyles.yAxis}>
          {ticks.map((val, i) => (
            <Text key={i} style={chartStyles.yLabel}>
              {val > 0 ? `${val < 10 ? val.toFixed(1) : Math.round(val)}` : '0'} {i === 0 ? unit : ''}
            </Text>
          ))}
        </View>

        {/* Bars */}
        <View style={chartStyles.chart}>
          {dailyMeters.map((meters, i) => {
            const height = Math.max(4, (meters / maxMeters) * 120);
            return (
              <View key={i} style={chartStyles.barCol}>
                <View style={chartStyles.barTrack}>
                  <View
                    style={[
                      chartStyles.bar,
                      { height },
                      meters > 0 && chartStyles.barFilled,
                    ]}
                  />
                </View>
                <Text style={chartStyles.barLabel}>{DAY_LABELS[i]}</Text>
              </View>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const chartStyles = StyleSheet.create({
  container: {
    marginBottom: Spacing.lg,
  },
  title: {
    fontSize: FontSize.md,
    fontWeight: '800',
    color: Colors.textPrimary,
    marginBottom: Spacing.md,
  },
  chartRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  yAxis: {
    width: 36,
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingRight: Spacing.xs,
    paddingBottom: Spacing.xs + FontSize.xs + 4,
  },
  yLabel: {
    fontSize: 10,
    color: Colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  chart: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 150,
    gap: Spacing.xs,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
  },
  barTrack: {
    flex: 1,
    justifyContent: 'flex-end',
    width: '100%',
    alignItems: 'center',
  },
  bar: {
    width: '70%',
    borderRadius: 4,
    backgroundColor: Colors.surfaceLight,
    minHeight: 4,
  },
  barFilled: {
    backgroundColor: Colors.primary,
  },
  barLabel: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: Spacing.xs,
  },
});

/* ── Main component ────────────────────────────────────────────────── */

export default function StatsScreen() {
  const { history, refresh } = useTrainingPlan();
  const paceUnit = useUnits();
  const { openShare, shareSheet } = useShareSheet();
  const params = useLocalSearchParams<{ period?: string | string[] }>();
  const periodParam = Array.isArray(params.period) ? params.period[0] : params.period;
  const [period, setPeriod] = useState<Period>(
    periodParam ? statsPeriodForHistory(periodParam) : '7D',
  );

  useFocusEffect(
    useCallback(() => {
      trackViewChanged('stats');
      refresh();
    }, [refresh]),
  );

  const periodDays = PERIODS.find((p) => p.key === period)!.days;

  // All-time stats for records/awards
  const allTimeStats = useMemo<StatsSnapshot | null>(() => {
    if (history.length === 0) return null;
    return computeStats(history, paceUnit);
  }, [history, paceUnit]);

  const totals = useMemo(
    () => ({
      workouts: allTimeStats?.totalWorkouts ?? 0,
      distanceMeters: allTimeStats?.totalDistanceMeters ?? 0,
    }),
    [allTimeStats],
  );

  // Period-based stats
  const { current, previous } = useMemo(() => {
    const now = Date.now();
    const cutoff = now - periodDays * 86_400_000;
    const prevCutoff = cutoff - periodDays * 86_400_000;
    return {
      current: computePeriodStats(history.filter((h) => h.completedAt >= cutoff)),
      previous: computePeriodStats(
        history.filter((h) => h.completedAt >= prevCutoff && h.completedAt < cutoff),
      ),
    };
  }, [history, periodDays]);

  const distChange = pctChange(current.distance, previous.distance);
  const runsChange = current.runs - previous.runs;
  const timeChange = pctChange(current.timeMs, previous.timeMs);
  const paceChange = useMemo(() => {
    if (current.avgPaceMinPerMile == null || previous.avgPaceMinPerMile == null) return null;
    return Math.round((previous.avgPaceMinPerMile - current.avgPaceMinPerMile) * 60);
  }, [current.avgPaceMinPerMile, previous.avgPaceMinPerMile]);

  const handleShareRecord = useCallback(
    (record: PersonalRecord) => {
      openShare({
        kind: 'achievement',
        workout: null,
        workoutName: record.workoutName,
        achievement: achievementFromRecord(record, totals, paceUnit),
        surface: 'stats_record',
      });
    },
    [openShare, totals, paceUnit],
  );

  const handleShareAward = useCallback(
    (award: AwardBadge) => {
      openShare({
        kind: 'achievement',
        workout: null,
        workoutName: award.label,
        achievement: achievementFromAward(award, totals, paceUnit),
        surface: 'stats_award',
      });
    },
    [openShare, totals, paceUnit],
  );

  const periodLabel = period.toLowerCase();
  const unitLabel = distanceUnitLabel(paceUnit);

  if (history.length === 0) {
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.emptyContainer}>
        <Ionicons name="stats-chart-outline" size={48} color={Colors.textMuted} />
        <Text style={styles.emptyTitle} maxFontSizeMultiplier={MaxFontScale.display}>
          No stats yet
        </Text>
        <Text style={styles.emptyText}>
          Complete some workouts to see your stats and progress.
        </Text>
      </ScrollView>
    );
  }

  return (
    <>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        {/* Period filter */}
        <View style={styles.filterRow}>
          {PERIODS.map((p) => (
            <TouchableOpacity
              key={p.key}
              style={[styles.filterChip, period === p.key && styles.filterChipActive]}
              onPress={() => setPeriod(p.key)}
              activeOpacity={0.7}
            >
              <Text style={[styles.filterChipText, period === p.key && styles.filterChipTextActive]}>
                {p.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Summary cards — 2×2 grid */}
        <View style={styles.cardGrid}>
          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Distance</Text>
            <Text style={styles.statValue}>
              {toDisplayDistance(current.distance, paceUnit).toFixed(1)} {unitLabel}
            </Text>
            {distChange != null && (
              <Text style={[styles.statChange, distChange >= 0 ? styles.changeUp : styles.changeDown]}>
                {distChange >= 0 ? '\u2191' : '\u2193'} {Math.abs(distChange)}% vs. prior {periodLabel}
              </Text>
            )}
          </View>

          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Runs</Text>
            <Text style={styles.statValue}>{current.runs}</Text>
            {runsChange !== 0 && (
              <Text style={[styles.statChange, runsChange > 0 ? styles.changeUp : styles.changeDown]}>
                {runsChange > 0 ? '\u2191' : '\u2193'} {Math.abs(runsChange)} vs. prior {periodLabel}
              </Text>
            )}
          </View>

          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Time</Text>
            <Text style={styles.statValue}>{formatDuration(current.timeMs)}</Text>
            {timeChange != null && (
              <Text style={[styles.statChange, timeChange >= 0 ? styles.changeUp : styles.changeDown]}>
                {timeChange >= 0 ? '\u2191' : '\u2193'} {Math.abs(timeChange)}% vs. prior {periodLabel}
              </Text>
            )}
          </View>

          <View style={styles.statCard}>
            <Text style={styles.statLabel}>Avg. pace</Text>
            <Text style={styles.statValue}>
              {formatPaceValue(current.avgPaceMinPerMile, paceUnit)} /{unitLabel}
            </Text>
            {paceChange != null && paceChange !== 0 && (
              <Text style={[styles.statChange, paceChange > 0 ? styles.changeUp : styles.changeDown]}>
                {paceChange > 0 ? '\u2193' : '\u2191'} {Math.abs(paceChange)}s vs. prior {periodLabel}
              </Text>
            )}
          </View>
        </View>

        {/* Weekly distance chart */}
        <WeeklyDistanceChart history={history} paceUnit={paceUnit} />

        {/* Personal bests */}
        {allTimeStats && (
          <>
            <RecordsGrid records={allTimeStats.records} onShareRecord={handleShareRecord} />
            <AwardsList awards={allTimeStats.awards} onShareAward={handleShareAward} />
          </>
        )}
      </ScrollView>
      {shareSheet}
    </>
  );
}

/* ── Styles ──────────────────────────────────────────────────────────── */

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    padding: Spacing.md,
    paddingBottom: Spacing.xxl * 2,
  },

  // Period filter
  filterRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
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

  // Summary cards
  cardGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  statCard: {
    flexBasis: '48%',
    flexGrow: 1,
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  statLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textMuted,
    marginBottom: Spacing.xs,
  },
  statValue: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  statChange: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    marginTop: Spacing.xs,
  },
  changeUp: {
    color: Colors.primary,
  },
  changeDown: {
    color: Colors.danger,
  },

  // Empty
  emptyContainer: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.lg,
  },
  emptyTitle: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: FontSize.md,
    color: Colors.textMuted,
    textAlign: 'center',
    paddingHorizontal: Spacing.xl,
  },
});
