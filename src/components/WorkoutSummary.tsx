/**
 * WorkoutSummary — duration, repetitions, and a compact structure bar.
 * Used at the top of the Quick Start sheet.
 */

import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import type { WorkoutDefinition } from '../workout/workoutTypes';
import { workoutDurationDisplay } from '../workout/workoutTypes';
import { workoutSummaryModel } from '../workout/workoutSummary';
import { Colors, Spacing, FontSize, MaxFontScale } from '../constants/theme';
import { useLargeText } from '../hooks/useLargeText';
import type { PaceUnit } from '../pace/paceTypes';

const BAR_MAX = 36;

interface Props {
  workout: WorkoutDefinition;
  paceUnit?: PaceUnit;
}

export function WorkoutSummary({ workout, paceUnit = 'minPerMile' }: Props) {
  const large = useLargeText();
  const summary = useMemo(() => workoutSummaryModel(workout), [workout]);
  const duration = useMemo(() => workoutDurationDisplay(workout, paceUnit), [workout, paceUnit]);
  const showPacePrint = summary.bars.length > 1;

  const a11y = summary.repetitions
    ? `${duration.label} ${duration.value}. ${summary.repetitions} repetitions.`
    : `${duration.label} ${duration.value}.`;

  return (
    <View style={styles.wrap} accessible accessibilityLabel={a11y}>
      <View style={[styles.stats, showPacePrint && styles.statsWithPrint, large && styles.statsLarge]}>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>{duration.label}</Text>
          <Text
            style={styles.durationValue}
            maxFontSizeMultiplier={MaxFontScale.display}
          >
            {duration.value}
          </Text>
          {duration.subtitle != null && (
            <Text style={styles.subtitleText}>{duration.subtitle}</Text>
          )}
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
  subtitleText: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    marginTop: 2,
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
