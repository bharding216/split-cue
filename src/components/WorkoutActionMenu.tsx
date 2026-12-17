/**
 * WorkoutActionSheet — native-style bottom action sheet for workout actions.
 *
 * Uses grouped rounded cards mimicking the iOS UIAlertController action sheet:
 *  - Top group: workout header + main actions
 *  - Middle group: destructive action (Delete)
 *  - Bottom group: Cancel
 *
 * Also exports `WorkoutActionMenu` as an alias for backward compat.
 */

import React, { useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  BackHandler,
} from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  WorkoutDefinition,
  totalWorkoutSeconds,
  totalWorkoutDistanceMeters,
  formatDistanceShort,
  hasDistanceFeature,
  formatTime,
} from '../workout/workoutTypes';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';
import { useUnits } from '../hooks/useUnits';

export type WorkoutAction = 'start' | 'edit' | 'schedule' | 'duplicate' | 'share' | 'delete';

interface WorkoutActionSheetProps {
  workout: WorkoutDefinition | null;
  visible: boolean;
  onAction: (action: WorkoutAction, workout: WorkoutDefinition) => void;
  onClose: () => void;
}

function formatMenuSubtitle(workout: WorkoutDefinition, unit: 'minPerMile' | 'minPerKm'): string {
  const totalSec = totalWorkoutSeconds(workout);
  const parts: string[] = [];

  if (totalSec > 0) {
    const mins = Math.round(totalSec / 60);
    parts.push(`${mins} min`);
  }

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
      if (target.type === 'time' && target.durationSeconds) {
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
  }

  const isDistance = hasDistanceFeature(workout);
  const distMeters = totalWorkoutDistanceMeters(workout);
  if (isDistance && distMeters) {
    parts.push(formatDistanceShort(distMeters, unit));
  }

  return parts.join(' \u00b7 ');
}

const MAIN_ACTIONS: {
  key: WorkoutAction;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
}[] = [
  { key: 'start', label: 'Start workout', icon: 'play-circle-outline', color: Colors.primary },
  { key: 'edit', label: 'Edit workout', icon: 'create-outline', color: Colors.textPrimary },
  { key: 'schedule', label: 'Schedule workout', icon: 'calendar-outline', color: Colors.textPrimary },
  { key: 'duplicate', label: 'Duplicate workout', icon: 'copy-outline', color: Colors.textPrimary },
];

const TIMING = { duration: 250, easing: Easing.out(Easing.cubic) };

export function WorkoutActionSheet({
  workout,
  visible,
  onAction,
  onClose,
}: WorkoutActionSheetProps) {
  const unit = useUnits();
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(visible ? 1 : 0, TIMING);
  }, [visible, progress]);

  useEffect(() => {
    if (!visible) return;
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => handler.remove();
  }, [visible, onClose]);

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: progress.value * 0.55,
    pointerEvents: progress.value > 0 ? 'auto' as const : 'none' as const,
  }));

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * 500 }],
    opacity: progress.value,
  }));

  if (!workout && !visible) return null;
  const w = workout;

  const handleAction = (action: WorkoutAction) => {
    if (!w) return;
    if (action === 'delete') {
      Alert.alert(
        'Delete workout',
        `Delete \u201c${w.name}\u201d? This can\u2019t be undone.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => {
              onClose();
              onAction('delete', w);
            },
          },
        ],
      );
      return;
    }
    onClose();
    onAction(action, w);
  };

  const subtitle = w ? formatMenuSubtitle(w, unit) : '';

  return (
    <View style={styles.overlay} pointerEvents={visible ? 'auto' : 'none'}>
      <Animated.View style={[styles.backdrop, overlayStyle]}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          activeOpacity={1}
          accessibilityLabel="Close"
        />
      </Animated.View>

      <Animated.View style={[styles.sheetContainer, sheetStyle]}>
        {/* Main group: header + actions */}
        <View style={styles.cardGroup}>
          {w && (
            <View style={styles.header}>
              <Text style={styles.headerTitle} numberOfLines={1}>
                {w.name}
              </Text>
              {subtitle ? (
                <Text style={styles.headerSubtitle}>{subtitle}</Text>
              ) : null}
            </View>
          )}

          {MAIN_ACTIONS.map((action, index) => (
            <React.Fragment key={action.key}>
              <View style={styles.separator} />
              <TouchableOpacity
                style={styles.actionRow}
                onPress={() => handleAction(action.key)}
                activeOpacity={0.6}
                accessibilityRole="button"
                accessibilityLabel={action.label}
              >
                <Ionicons name={action.icon} size={22} color={action.color} />
                <Text style={[styles.actionLabel, { color: action.color }]}>
                  {action.label}
                </Text>
              </TouchableOpacity>
            </React.Fragment>
          ))}
        </View>

        {/* Destructive group: Delete */}
        <View style={styles.cardGroup}>
          <TouchableOpacity
            style={styles.actionRow}
            onPress={() => handleAction('delete')}
            activeOpacity={0.6}
            accessibilityRole="button"
            accessibilityLabel="Delete workout"
          >
            <Ionicons name="trash-outline" size={22} color={Colors.danger} />
            <Text style={[styles.actionLabel, styles.destructiveLabel]}>
              Delete workout
            </Text>
          </TouchableOpacity>
        </View>

        {/* Cancel group */}
        <View style={styles.cardGroup}>
          <TouchableOpacity
            style={styles.cancelRow}
            onPress={onClose}
            activeOpacity={0.6}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
          >
            <Text style={styles.cancelLabel}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </Animated.View>
    </View>
  );
}

/** Backward-compatible alias used by the library screen. */
export const WorkoutActionMenu = WorkoutActionSheet;

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'flex-end',
    zIndex: 100,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.black,
  },
  sheetContainer: {
    paddingHorizontal: Spacing.sm + 2,
    paddingBottom: Spacing.xxl,
    gap: Spacing.sm,
  },

  cardGroup: {
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
  },

  header: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  headerTitle: {
    fontSize: FontSize.md,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  headerSubtitle: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },

  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.surfaceLight,
    marginHorizontal: Spacing.md,
  },

  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
  actionLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  destructiveLabel: {
    color: Colors.danger,
  },

  cancelRow: {
    alignItems: 'center',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
  cancelLabel: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
});
