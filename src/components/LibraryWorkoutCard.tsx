/**
 * LibraryWorkoutCard — compact card for the workout library.
 *
 * Shows name, subtitle, proportional segment bars, pin toggle,
 * and a three-dot menu trigger.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {
  WorkoutDefinition,
  flattenWorkout,
  totalWorkoutSeconds,
  totalWorkoutDistanceMeters,
  formatTime,
  formatDistanceShort,
  hasDistanceFeature,
  segmentToIntervalType,
  workRepCount,
} from '../workout/workoutTypes';
import { Colors, Spacing, FontSize, BorderRadius, intervalColor } from '../constants/theme';
import { useUnits } from '../hooks/useUnits';

interface LibraryWorkoutCardProps {
  workout: WorkoutDefinition;
  onPress: () => void;
  onTogglePin: () => void;
  onMenu: () => void;
}

function buildSubtitle(workout: WorkoutDefinition, unit: 'minPerMile' | 'minPerKm'): string {
  const intervals = flattenWorkout(workout);
  const totalSec = totalWorkoutSeconds(workout);
  const distMeters = totalWorkoutDistanceMeters(workout);
  const isDistance = hasDistanceFeature(workout);
  const reps = workRepCount(workout);

  const parts: string[] = [];

  // Duration or distance
  if (isDistance && distMeters) {
    parts.push(formatDistanceShort(distMeters, unit));
  } else if (totalSec > 0) {
    const mins = Math.round(totalSec / 60);
    parts.push(`${mins} min`);
  }

  // Structure hint
  const repeatBlocks = workout.blocks.filter(
    (b) => b.blockType === 'repeat' && b.repetitions > 1,
  );
  if (repeatBlocks.length === 1 && repeatBlocks[0].blockType === 'repeat') {
    const rg = repeatBlocks[0];
    const runSeg = rg.blocks.find(
      (b) => b.blockType === 'segment' && b.segmentType === 'run',
    );
    const recSeg = rg.blocks.find(
      (b) =>
        b.blockType === 'segment' &&
        (b.segmentType === 'recovery' || b.segmentType === 'rest'),
    );
    if (runSeg && runSeg.blockType === 'segment') {
      const target = runSeg.target;
      if (target.type === 'distance' && target.distanceMeters) {
        parts.push(`${rg.repetitions} \u00d7 ${formatDistanceShort(target.distanceMeters, unit)}`);
      } else if (target.type === 'time' && target.durationSeconds) {
        parts.push(`${rg.repetitions} \u00d7 ${formatTime(target.durationSeconds)}`);
      }
    }
    if (recSeg && recSeg.blockType === 'segment') {
      const recTarget = recSeg.target;
      if (recTarget.type === 'time' && recTarget.durationSeconds) {
        const mins = Math.round(recTarget.durationSeconds / 60);
        parts.push(`${mins} min recovery`);
      }
    }
  } else if (intervals.length > 1) {
    parts.push(`${intervals.length} segments`);
  }

  // HR target hint
  const hrSeg = intervals.find((i) => i.targetHeartRate);
  if (hrSeg?.targetHeartRate) {
    const mode = workout.blocks
      .flatMap((b) => (b.blockType === 'segment' ? [b] : b.blocks.filter((s): s is import('../workout/workoutTypes').Segment => s.blockType === 'segment')))
      .find((s) => s.targetHeartRate)?.hrTargetMode;
    if (mode === 'below') {
      parts.push(`HR below ${hrSeg.targetHeartRate} bpm`);
    }
  }

  // Effort hint for simple workouts
  if (parts.length <= 1 && intervals.length === 1 && intervals[0].intensity) {
    const int = intervals[0].intensity;
    parts.push(`${int.charAt(0).toUpperCase()}${int.slice(1)} effort`);
  }

  return parts.join(' \u00b7 ');
}

/** Proportional segment bars matching the screenshot design. */
function SegmentBars({ workout }: { workout: WorkoutDefinition }) {
  const intervals = flattenWorkout(workout);
  if (intervals.length <= 1) return null;

  // Clamp to a reasonable number of visible bars
  const visible = intervals.slice(0, 30);
  const totalDur = visible.reduce((s, i) => s + Math.max(i.durationSeconds, 1), 0);

  return (
    <View style={barStyles.row}>
      {visible.map((interval, i) => {
        const color = intervalColor(
          segmentToIntervalType(interval.segmentType, interval.intensity),
        );
        const fraction = Math.max(interval.durationSeconds, 1) / totalDur;
        const minWidth = 6;

        return (
          <View
            key={i}
            style={[
              barStyles.bar,
              {
                backgroundColor: color,
                flex: fraction,
                minWidth,
              },
            ]}
          />
        );
      })}
    </View>
  );
}

export function LibraryWorkoutCard({
  workout,
  onPress,
  onTogglePin,
  onMenu,
}: LibraryWorkoutCardProps) {
  const unit = useUnits();
  const subtitle = buildSubtitle(workout, unit);

  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${workout.name}, ${subtitle}`}
    >
      <View style={styles.topRow}>
        <View style={styles.textCol}>
          <Text style={styles.name} numberOfLines={1}>
            {workout.name}
          </Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
        <View style={styles.actions}>
          <TouchableOpacity
            onPress={onTogglePin}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={
              workout.isFavorite ? `Unpin ${workout.name}` : `Pin ${workout.name}`
            }
          >
            <MaterialCommunityIcons
              name={workout.isFavorite ? 'pin' : 'pin-outline'}
              size={20}
              color={workout.isFavorite ? Colors.primary : Colors.textMuted}
            />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={onMenu}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`More options for ${workout.name}`}
          >
            <Ionicons name="ellipsis-horizontal" size={20} color={Colors.textMuted} />
          </TouchableOpacity>
        </View>
      </View>
      <SegmentBars workout={workout} />
    </TouchableOpacity>
  );
}

const barStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 3,
    marginTop: Spacing.sm,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  bar: {
    height: 6,
    borderRadius: 3,
  },
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  textCol: {
    flex: 1,
    marginRight: Spacing.md,
  },
  name: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  subtitle: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
});
