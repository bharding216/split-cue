/**
 * LibraryWorkoutCard — compact row for My Workouts.
 *
 * Shows name, configuration summary, type, recency, and a pinned indicator.
 */

import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { WorkoutDefinition } from '../workout/workoutTypes';
import { libraryWorkoutSubtitle } from '../workout/libraryWorkoutDisplay';
import { classificationIcon } from '../workout/activityType';
import { classifyWorkout } from '../workout/segmentActivity';
import { formatLibraryRecencyLabel } from '../workout/libraryRecency';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';
import { useUnits } from '../hooks/useUnits';

interface LibraryWorkoutCardProps {
  workout: WorkoutDefinition;
  onPress: () => void;
  onTogglePin: () => void;
  onOverflow?: () => void;
}

export function LibraryWorkoutCard({
  workout,
  onPress,
  onTogglePin,
  onOverflow,
}: LibraryWorkoutCardProps) {
  const unit = useUnits();
  const subtitle = libraryWorkoutSubtitle(workout, unit);
  const recency = formatLibraryRecencyLabel(workout);

  return (
    <View style={styles.card}>
      <TouchableOpacity
        style={styles.mainPress}
        onPress={onPress}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${workout.name}, ${subtitle}, ${recency}${workout.isFavorite ? ', pinned' : ''}`}
      >
        <Ionicons
          name={classificationIcon(classifyWorkout(workout)) as any}
          size={18}
          color={Colors.textMuted}
        />
        <View style={styles.textCol}>
          <Text style={styles.name} numberOfLines={1}>
            {workout.name}
          </Text>
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
          <Text style={styles.recency} numberOfLines={1}>
            {recency}
          </Text>
        </View>
      </TouchableOpacity>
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
      {onOverflow ? (
        <TouchableOpacity
          onPress={onOverflow}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`More options for ${workout.name}`}
        >
          <Ionicons name="ellipsis-horizontal" size={20} color={Colors.textMuted} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    gap: Spacing.md,
  },
  mainPress: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  textCol: {
    flex: 1,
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
  recency: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: 2,
  },
});
