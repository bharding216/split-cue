/**
 * WorkoutSummary — duration, repetitions, and a compact structure bar.
 * Used at the top of the Quick Start sheet.
 */

import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import type { WorkoutDefinition } from '../workout/workoutTypes';
import { formatTime } from '../workout/workoutTypes';
import { workoutSummaryModel } from '../workout/workoutSummary';
import { Colors, Spacing, FontSize, MaxFontScale } from '../constants/theme';
import { useLargeText } from '../hooks/useLargeText';

const BAR_MAX = 36;

export function WorkoutSummary({ workout }: { workout: WorkoutDefinition }) {
  const large = useLargeText();
  const summary = useMemo(() => workoutSummaryModel(workout), [workout]);
  const showPacePrint = summary.bars.length > 1;
  const durationLabel = formatTime(summary.durationSeconds);
  const a11y = summary.repetitions
    ? `Total duration ${durationLabel}. ${summary.repetitions} repetitions.`
    : `Total duration ${durationLabel}.`;

  return (
    <View style={styles.wrap} accessible accessibilityLabel={a11y}>
      <View style={[styles.stats, showPacePrint && styles.statsWithPrint, large && styles.statsLarge]}>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>Total duration</Text>
          <Text
            style={styles.durationValue}
            maxFontSizeMultiplier={MaxFontScale.display}
          >
            {durationLabel}
          </Text>
        </View>
        {summary.repetitions != null && (
          <View style={[styles.stat, !large && styles.statEnd]}>
            <Text style={styles.statLabel}>Repetitions</Text>
            <Text
              style={styles.repsValue}
              maxFontSizeMultiplier={MaxFontScale.display}
            >
              {summary.repetitions}×
            </Text>
          </View>
        )}
      </View>

      {showPacePrint && (
        <View style={styles.barRow} importantForAccessibility="no-hide-descendants">
          {summary.bars.map((bar, i) => (
            <View
              key={i}
              style={[
                styles.bar,
                {
                  flex: bar.weight,
                  height: Math.max(8, Math.round(bar.height * BAR_MAX)),
                  backgroundColor: bar.color,
                },
              ]}
            />
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginBottom: Spacing.lg,
  },
  stats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: Spacing.md,
  },
  statsWithPrint: {
    marginBottom: Spacing.md,
  },
  statsLarge: {
    flexDirection: 'column',
    alignItems: 'flex-start',
  },
  stat: {
    flexShrink: 1,
  },
  statEnd: {
    alignItems: 'flex-end',
  },
  statLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  durationValue: {
    fontSize: FontSize.xxl,
    fontWeight: '800',
    color: Colors.primary,
    fontVariant: ['tabular-nums'],
  },
  repsValue: {
    fontSize: FontSize.xxl,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 5,
    minHeight: BAR_MAX,
  },
  bar: {
    minWidth: 6,
    borderRadius: 6,
  },
});
