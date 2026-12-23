/**
 * ScheduleWorkoutModal — lightweight date picker to schedule a workout
 * onto the training calendar.
 */

import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Platform,
} from 'react-native';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';
import { SheetContainer } from './SheetContainer';

interface ScheduleWorkoutModalProps {
  visible: boolean;
  workoutName: string;
  onSchedule: (date: string) => void;
  onClose: () => void;
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function ScheduleWorkoutModal({
  visible,
  workoutName,
  onSchedule,
  onClose,
}: ScheduleWorkoutModalProps) {
  const [selectedDate, setSelectedDate] = useState(todayKey());
  const dateObj = useMemo(() => new Date(selectedDate + 'T12:00:00'), [selectedDate]);

  const handleDateChange = (_event: DateTimePickerEvent, selected?: Date) => {
    if (selected) {
      const y = selected.getFullYear();
      const m = String(selected.getMonth() + 1).padStart(2, '0');
      const d = String(selected.getDate()).padStart(2, '0');
      setSelectedDate(`${y}-${m}-${d}`);
    }
  };

  const formattedDate = useMemo(() => {
    const d = new Date(selectedDate + 'T12:00:00');
    return d.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });
  }, [selectedDate]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <TouchableOpacity
          style={styles.backdrop}
          onPress={onClose}
          activeOpacity={1}
          accessibilityLabel="Close"
        />
        <SheetContainer style={styles.sheet} onDismiss={onClose}>
          <View style={styles.header}>
            <Text style={styles.headerTitle}>Schedule workout</Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {workoutName}
            </Text>
          </View>

          <View style={styles.pickerContainer}>
            <DateTimePicker
              value={dateObj}
              mode="date"
              display={Platform.OS === 'ios' ? 'inline' : 'calendar'}
              onChange={handleDateChange}
              minimumDate={new Date()}
              themeVariant="dark"
            />
          </View>

          <View style={styles.footer}>
            <Text style={styles.selectedDate}>{formattedDate}</Text>
            <TouchableOpacity
              style={styles.scheduleBtn}
              onPress={() => onSchedule(selectedDate)}
              activeOpacity={0.8}
            >
              <Ionicons name="calendar" size={18} color={Colors.black} />
              <Text style={styles.scheduleBtnText}>Schedule</Text>
            </TouchableOpacity>
          </View>
        </SheetContainer>
      </View>
    </Modal>
  );
}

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
    backgroundColor: 'transparent',
  },
  sheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
    paddingBottom: Spacing.xxl,
  },
  header: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  headerTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  headerSubtitle: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  pickerContainer: {
    paddingHorizontal: Spacing.lg,
  },
  footer: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    gap: Spacing.md,
  },
  selectedDate: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  scheduleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.md,
  },
  scheduleBtnText: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.black,
  },
});
