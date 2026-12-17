/**
 * WorkoutPickerModal — simplified bottom sheet to pick a saved workout
 * for a specific calendar date.
 *
 * Shows the user's workout library (same card style as the Library view)
 * with an option to create a new workout. No tabs, no category chips.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  FlatList,
  ActivityIndicator,
  Platform,
} from 'react-native';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import Ionicons from '@expo/vector-icons/Ionicons';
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
import { loadWorkouts } from '../workout/workoutStorage';
import { Colors, Spacing, FontSize, BorderRadius, intervalColor } from '../constants/theme';
import { SheetContainer } from './SheetContainer';
import { useLargeText } from '../hooks/useLargeText';
import { useUnits } from '../hooks/useUnits';
import { track } from '../analytics/track';

interface WorkoutPickerModalProps {
  visible: boolean;
  date: string;
  onSelect: (workout: WorkoutDefinition) => void;
  onCreateNew: () => void;
  onDateChange?: (newDate: string) => void;
  onClose: () => void;
}

function formatDateDisplay(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

// ── Subtitle builder (mirrors LibraryWorkoutCard) ────────────

function buildSubtitle(workout: WorkoutDefinition, unit: 'minPerMile' | 'minPerKm'): string {
  const intervals = flattenWorkout(workout);
  const totalSec = totalWorkoutSeconds(workout);
  const distMeters = totalWorkoutDistanceMeters(workout);
  const isDistance = hasDistanceFeature(workout);

  const parts: string[] = [];

  if (isDistance && distMeters) {
    parts.push(formatDistanceShort(distMeters, unit));
  } else if (totalSec > 0) {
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
    if (runSeg && runSeg.blockType === 'segment') {
      const target = runSeg.target;
      if (target.type === 'distance' && target.distanceMeters) {
        parts.push(`${rg.repetitions} \u00d7 ${formatDistanceShort(target.distanceMeters, unit)}`);
      } else if (target.type === 'time' && target.durationSeconds) {
        parts.push(`${rg.repetitions} \u00d7 ${formatTime(target.durationSeconds)}`);
      }
    }
  } else if (intervals.length > 1) {
    parts.push(`${intervals.length} segments`);
  }

  if (parts.length <= 1 && intervals.length === 1 && intervals[0].intensity) {
    const int = intervals[0].intensity;
    parts.push(`${int.charAt(0).toUpperCase()}${int.slice(1)} effort`);
  }

  return parts.join(' \u00b7 ');
}

// ── Proportional segment bars ────────────────────────────────

function SegmentBars({ workout }: { workout: WorkoutDefinition }) {
  const intervals = flattenWorkout(workout);
  if (intervals.length <= 1) return null;

  const visible = intervals.slice(0, 30);
  const totalDur = visible.reduce((s, i) => s + Math.max(i.durationSeconds, 1), 0);

  return (
    <View style={barStyles.row}>
      {visible.map((interval, i) => {
        const color = intervalColor(
          segmentToIntervalType(interval.segmentType, interval.intensity),
        );
        const fraction = Math.max(interval.durationSeconds, 1) / totalDur;
        return (
          <View
            key={i}
            style={[
              barStyles.bar,
              { backgroundColor: color, flex: fraction, minWidth: 6 },
            ]}
          />
        );
      })}
    </View>
  );
}

// ── Workout card for the picker list ─────────────────────────

function PickerCard({
  workout,
  subtitle,
  onPress,
}: {
  workout: WorkoutDefinition;
  subtitle: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={styles.card}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`Add ${workout.name}`}
    >
      <View style={styles.cardTopRow}>
        <View style={styles.cardTextCol}>
          <Text style={styles.cardName} numberOfLines={1}>{workout.name}</Text>
          <Text style={styles.cardSubtitle} numberOfLines={1}>{subtitle}</Text>
        </View>
        <Ionicons name="add-circle" size={24} color={Colors.primary} />
      </View>
      <SegmentBars workout={workout} />
    </TouchableOpacity>
  );
}

// ── Component ────────────────────────────────────────────────

export function WorkoutPickerModal({
  visible,
  date,
  onSelect,
  onCreateNew,
  onDateChange,
  onClose,
}: WorkoutPickerModalProps) {
  const [workouts, setWorkouts] = useState<WorkoutDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const large = useLargeText();
  const unit = useUnits();

  const dateObj = useMemo(() => new Date(date + 'T12:00:00'), [date]);

  const handleDateChange = (_event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === 'android') setShowDatePicker(false);
    if (selected && onDateChange) {
      const y = selected.getFullYear();
      const m = String(selected.getMonth() + 1).padStart(2, '0');
      const d = String(selected.getDate()).padStart(2, '0');
      onDateChange(`${y}-${m}-${d}`);
    }
  };

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    setShowDatePicker(false);
    loadWorkouts()
      .catch(() => [] as WorkoutDefinition[])
      .then((data) => {
        setWorkouts(data);
        track('workout_picker_opened', { workout_count: data.length });
      })
      .finally(() => setLoading(false));
  }, [visible]);

  const handleDismiss = useCallback(() => {
    onClose();
  }, [onClose]);

  const handleSelect = useCallback(
    (workout: WorkoutDefinition) => {
      onSelect(workout);
    },
    [onSelect],
  );

  const handleCreateNew = useCallback(() => {
    onCreateNew();
  }, [onCreateNew]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={handleDismiss}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={styles.backdrop}
          onPress={handleDismiss}
          activeOpacity={1}
          accessibilityLabel="Close"
        />
        <SheetContainer style={[styles.sheet, large && styles.sheetLarge]} onDismiss={handleDismiss}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle}>Add workout</Text>
              <TouchableOpacity
                style={styles.datePickerBtn}
                onPress={() => setShowDatePicker((prev) => !prev)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityHint="Changes the date"
              >
                <Ionicons name="calendar-outline" size={14} color={Colors.primary} />
                <Text style={styles.headerDate}>{formatDateDisplay(date)}</Text>
                <Ionicons name="chevron-down" size={12} color={Colors.primary} />
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              onPress={handleDismiss}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={24} color={Colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {/* Inline date picker */}
          {showDatePicker && (
            <View style={styles.datePickerContainer}>
              <DateTimePicker
                value={dateObj}
                mode="date"
                display={Platform.OS === 'ios' ? 'inline' : 'calendar'}
                onChange={handleDateChange}
                themeVariant="dark"
              />
              {Platform.OS === 'ios' && (
                <TouchableOpacity
                  style={styles.datePickerDone}
                  onPress={() => setShowDatePicker(false)}
                  activeOpacity={0.7}
                >
                  <Text style={styles.datePickerDoneText}>Done</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* Body */}
          {large && showDatePicker && Platform.OS === 'ios' ? null : loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator color={Colors.primary} size="large" />
            </View>
          ) : (
            <FlatList
              data={workouts}
              keyExtractor={(item) => item.id}
              style={styles.list}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <Ionicons name="musical-notes-outline" size={40} color={Colors.textMuted} />
                  <Text style={styles.emptyTitle}>Every running story starts somewhere</Text>
                  <Text style={styles.emptyText}>
                    Create your first workout and it will appear here.
                  </Text>
                </View>
              }
              renderItem={({ item }) => (
                <PickerCard
                  workout={item}
                  subtitle={buildSubtitle(item, unit)}
                  onPress={() => handleSelect(item)}
                />
              )}
              ListFooterComponent={
                <TouchableOpacity
                  style={styles.createBtn}
                  onPress={handleCreateNew}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                >
                  <Ionicons name="add" size={20} color={Colors.primary} />
                  <Text style={styles.createBtnText}>Create workout</Text>
                </TouchableOpacity>
              }
            />
          )}
        </SheetContainer>
      </View>
    </Modal>
  );
}

// ── Styles ───────────────────────────────────────────────────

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
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  sheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    height: '80%',
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
  },
  sheetLarge: {
    height: '94%',
  },

  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  headerTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  datePickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginTop: 4,
    alignSelf: 'flex-start',
  },
  headerDate: {
    flexShrink: 1,
    fontSize: FontSize.sm,
    color: Colors.primary,
    fontWeight: '600',
  },
  datePickerContainer: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  datePickerDone: {
    alignSelf: 'flex-end',
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.md,
  },
  datePickerDoneText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.primary,
  },

  // Loading
  loadingContainer: {
    padding: Spacing.xxl,
    alignItems: 'center',
  },

  // List
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },

  // Workout card
  card: {
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardTextCol: {
    flex: 1,
    marginRight: Spacing.md,
  },
  cardName: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  cardSubtitle: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },

  // Empty state
  emptyContainer: {
    alignItems: 'center',
    marginTop: Spacing.xxl,
    paddingHorizontal: Spacing.xl,
  },
  emptyTitle: {
    fontSize: FontSize.lg,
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
  },

  // Create button
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.lg,
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
    borderRadius: BorderRadius.lg,
    borderWidth: 1.5,
    borderColor: Colors.surfaceLight,
    borderStyle: 'dashed',
  },
  createBtnText: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.primary,
  },
});
