/**
 * ScheduleWorkoutModal — date and optional recurrence for a calendar workout.
 *
 * Repeat defaults to Never so one-time scheduling stays a single confirmation.
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Platform,
  ScrollView,
  TextInput,
} from 'react-native';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';
import { SheetContainer } from './SheetContainer';
import {
  dateFromKey,
  formatDateLong,
  formatMonthDay,
  isDateKey,
  todayDateKey,
  weekdayFromDateKey,
} from '../workout/calendarDate';
import {
  applyPreset,
  defaultDraft,
  draftFromRule,
  draftValidationError,
  firstOccurrenceHint,
  formatRecurrenceSummary,
  formatRepeatOnValue,
  formatRepeatValue,
  ruleFromDraft,
  uniqueSortedWeekdays,
  type RecurrenceDraft,
  type RecurrencePreset,
  type RecurrenceRule,
} from '../workout/workoutRecurrence';

export interface ScheduleWorkoutResult {
  date: string;
  rule: RecurrenceRule | null;
}

interface ScheduleWorkoutModalProps {
  visible: boolean;
  workoutName: string;
  onSchedule: (date: string, rule?: RecurrenceRule | null) => void;
  onClose: () => void;
  initialDate?: string;
  initialRule?: RecurrenceRule | null;
  title?: string;
  confirmLabel?: string;
  /** Recurrence-rule edits apply to this and future occurrences. */
  recurrenceLockedToFuture?: boolean;
}

type SheetView = 'main' | 'start' | 'repeat' | 'weekdays' | 'custom' | 'end';

const REPEAT_OPTIONS: { preset: RecurrencePreset; label: string }[] = [
  { preset: 'never', label: 'Never' },
  { preset: 'daily', label: 'Every day' },
  { preset: 'weekly', label: 'Every week' },
  { preset: 'biweekly', label: 'Every 2 weeks' },
  { preset: 'custom', label: 'Custom' },
];

const WEEKDAY_BUTTONS = [0, 1, 2, 3, 4, 5, 6];
const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

function dateKeyFromPicker(selected: Date): string {
  return `${selected.getFullYear()}-${String(selected.getMonth() + 1).padStart(2, '0')}-${String(selected.getDate()).padStart(2, '0')}`;
}

export function ScheduleWorkoutModal({
  visible,
  workoutName,
  onSchedule,
  onClose,
  initialDate,
  initialRule,
  title = 'Schedule workout',
  confirmLabel = 'Schedule',
  recurrenceLockedToFuture = false,
}: ScheduleWorkoutModalProps) {
  const [draft, setDraft] = useState<RecurrenceDraft>(defaultDraft(todayDateKey()));
  const [view, setView] = useState<SheetView>('main');
  const [intervalText, setIntervalText] = useState('1');

  useEffect(() => {
    if (!visible) return;
    const startDate = initialDate && isDateKey(initialDate) ? initialDate : todayDateKey();
    const next = initialRule ? draftFromRule(initialRule, startDate) : defaultDraft(startDate);
    if (initialRule) next.startDate = startDate;
    setDraft(next);
    setIntervalText(String(next.interval));
    setView('main');
  }, [visible, initialDate, initialRule]);

  const rule = useMemo(() => ruleFromDraft(draft), [draft]);
  const summary = formatRecurrenceSummary(rule);
  const firstHint = firstOccurrenceHint(draft);
  const validationError = draftValidationError(draft);
  const showRepeatOn = draft.preset === 'weekly' || draft.preset === 'biweekly' || (draft.preset === 'custom' && draft.frequency === 'weekly');
  const showCustom = draft.preset === 'custom';
  const showEnds = draft.preset !== 'never';

  const updateStartDate = (dateKey: string) => {
    setDraft((prev) => {
      const previousWeekday = weekdayFromDateKey(prev.startDate);
      const nextWeekday = weekdayFromDateKey(dateKey);
      const weekdays =
        prev.weekdays.length === 1 && prev.weekdays[0] === previousWeekday
          ? [nextWeekday]
          : prev.weekdays.length === 0
            ? [nextWeekday]
            : prev.weekdays;
      return { ...prev, startDate: dateKey, weekdays };
    });
  };

  const handleDateChange = (setter: (dateKey: string) => void) => (
    _event: DateTimePickerEvent,
    selected?: Date,
  ) => {
    if (!selected) return;
    setter(dateKeyFromPicker(selected));
    if (Platform.OS !== 'ios') setView('main');
  };

  const toggleWeekday = (day: number) => {
    setDraft((prev) => {
      const selected = new Set(prev.weekdays);
      if (selected.has(day)) selected.delete(day);
      else selected.add(day);
      return { ...prev, weekdays: uniqueSortedWeekdays([...selected]), preset: prev.preset === 'never' ? 'weekly' : prev.preset };
    });
  };

  const confirm = () => {
    if (validationError) return;
    onSchedule(draft.startDate, rule);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={styles.backdrop} onPress={onClose} activeOpacity={1} accessibilityLabel="Close" />
        <SheetContainer style={styles.sheet} onDismiss={onClose}>
          <View style={styles.header}>
            <Text style={styles.headerTitle}>{title}</Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {workoutName}
            </Text>
          </View>

          {view === 'main' && (
            <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
              <View style={styles.group}>
                <SettingRow
                  label="Starts"
                  value={formatDateLong(draft.startDate)}
                  onPress={() => setView('start')}
                />
                <SettingRow
                  label="Repeat"
                  value={formatRepeatValue(draft)}
                  onPress={() => setView('repeat')}
                />
                {showCustom && (
                  <SettingRow
                    label="Every"
                    value={
                      draft.frequency === 'daily'
                        ? `${draft.interval} ${draft.interval === 1 ? 'day' : 'days'}`
                        : `${draft.interval} ${draft.interval === 1 ? 'week' : 'weeks'}`
                    }
                    onPress={() => setView('custom')}
                  />
                )}
                {showRepeatOn && (
                  <SettingRow
                    label="Repeat on"
                    value={formatRepeatOnValue(draft.weekdays)}
                    onPress={() => setView('weekdays')}
                  />
                )}
                {showEnds && (
                  <SettingRow
                    label="Ends"
                    value={draft.endDate ? formatMonthDay(draft.endDate) : 'Never'}
                    onPress={() => setView('end')}
                    last
                  />
                )}
              </View>

              {rule && (
                <Text style={styles.summary}>{summary}</Text>
              )}
              {firstHint && <Text style={styles.hint}>{firstHint}</Text>}
              {validationError && <Text style={styles.error}>{validationError}</Text>}
              {recurrenceLockedToFuture && rule && (
                <Text style={styles.hint}>This change applies to this workout and future workouts.</Text>
              )}
            </ScrollView>
          )}

          {view === 'repeat' && (
            <View style={styles.body}>
              <View style={styles.group}>
                {REPEAT_OPTIONS.map((option, index) => (
                  <TouchableOpacity
                    key={option.preset}
                    style={[styles.optionRow, index === REPEAT_OPTIONS.length - 1 && styles.optionRowLast]}
                    onPress={() => {
                      setDraft((prev) => applyPreset(prev, option.preset));
                      setView(option.preset === 'custom' ? 'custom' : 'main');
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: draft.preset === option.preset }}
                  >
                    <Text style={styles.optionLabel}>{option.label}</Text>
                    {draft.preset === option.preset && (
                      <Ionicons name="checkmark" size={18} color={Colors.primary} />
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}

          {view === 'weekdays' && (
            <View style={styles.body}>
              <View style={styles.weekdayRow}>
                {WEEKDAY_BUTTONS.map((day) => {
                  const selected = draft.weekdays.includes(day);
                  return (
                    <TouchableOpacity
                      key={day}
                      style={[styles.weekdayBtn, selected && styles.weekdayBtnSelected]}
                      onPress={() => toggleWeekday(day)}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][day]}
                    >
                      <Text style={[styles.weekdayLetter, selected && styles.weekdayLetterSelected]}>
                        {WEEKDAY_LETTERS[day]}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {draft.weekdays.length === 0 && (
                <Text style={styles.error}>Select at least one day.</Text>
              )}
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => setView('main')}>
                <Text style={styles.secondaryBtnText}>Done</Text>
              </TouchableOpacity>
            </View>
          )}

          {view === 'custom' && (
            <View style={styles.body}>
              <View style={styles.customRow}>
                <Text style={styles.settingLabel}>Repeat every</Text>
                <TextInput
                  value={intervalText}
                  onChangeText={(value) => {
                    const digits = value.replace(/[^\d]/g, '');
                    setIntervalText(digits);
                    const parsed = Math.max(1, parseInt(digits || '1', 10));
                    setDraft((prev) => ({ ...prev, interval: parsed, preset: 'custom' }));
                  }}
                  keyboardType="number-pad"
                  style={styles.intervalInput}
                  accessibilityLabel="Repeat interval"
                />
              </View>
              <View style={styles.unitRow}>
                {(['daily', 'weekly'] as const).map((frequency) => (
                  <TouchableOpacity
                    key={frequency}
                    style={[styles.unitBtn, draft.frequency === frequency && styles.unitBtnSelected]}
                    onPress={() =>
                      setDraft((prev) => ({
                        ...prev,
                        preset: 'custom',
                        frequency,
                        weekdays: frequency === 'weekly'
                          ? (prev.weekdays.length ? prev.weekdays : [weekdayFromDateKey(prev.startDate)])
                          : prev.weekdays,
                      }))
                    }
                  >
                    <Text style={[styles.unitBtnText, draft.frequency === frequency && styles.unitBtnTextSelected]}>
                      {frequency === 'daily' ? 'Days' : 'Weeks'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => setView(draft.frequency === 'weekly' ? 'weekdays' : 'main')}>
                <Text style={styles.secondaryBtnText}>Done</Text>
              </TouchableOpacity>
            </View>
          )}

          {(view === 'start' || view === 'end') && (
            <View style={styles.pickerContainer}>
              <DateTimePicker
                value={dateFromKey(view === 'end' ? (draft.endDate ?? draft.startDate) : draft.startDate)}
                mode="date"
                display={Platform.OS === 'ios' ? 'inline' : 'calendar'}
                onChange={handleDateChange(view === 'end' ? (dateKey) => setDraft((prev) => ({ ...prev, endDate: dateKey })) : updateStartDate)}
                minimumDate={view === 'end' ? dateFromKey(draft.startDate) : undefined}
                themeVariant="dark"
              />
              {view === 'end' && (
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => {
                    setDraft((prev) => ({ ...prev, endDate: undefined }));
                    setView('main');
                  }}
                >
                  <Text style={styles.secondaryBtnText}>Never</Text>
                </TouchableOpacity>
              )}
              {Platform.OS === 'ios' && (
                <TouchableOpacity style={styles.secondaryBtn} onPress={() => setView('main')}>
                  <Text style={styles.secondaryBtnText}>Done</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {view === 'main' && (
            <View style={styles.footer}>
              <TouchableOpacity
                style={[styles.scheduleBtn, !!validationError && styles.scheduleBtnDisabled]}
                onPress={confirm}
                activeOpacity={0.8}
                disabled={!!validationError}
              >
                <Ionicons name="calendar" size={18} color={Colors.black} />
                <Text style={styles.scheduleBtnText}>{confirmLabel}</Text>
              </TouchableOpacity>
            </View>
          )}
        </SheetContainer>
      </View>
    </Modal>
  );
}

function SettingRow({
  label,
  value,
  onPress,
  last,
}: {
  label: string;
  value: string;
  onPress: () => void;
  last?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.settingRow, last && styles.optionRowLast]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
    >
      <Text style={styles.settingLabel}>{label}</Text>
      <View style={styles.settingValueWrap}>
        <Text style={styles.settingValue} numberOfLines={1}>
          {value}
        </Text>
        <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
      </View>
    </TouchableOpacity>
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
    maxHeight: '92%',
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
  body: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.md,
  },
  group: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    overflow: 'hidden',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.surfaceLight,
    gap: Spacing.md,
  },
  settingLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  settingValueWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  settingValue: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    maxWidth: 220,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.surfaceLight,
  },
  optionRowLast: {
    borderBottomWidth: 0,
  },
  optionLabel: {
    fontSize: FontSize.md,
    color: Colors.textPrimary,
    fontWeight: '600',
  },
  summary: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  hint: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  error: {
    fontSize: FontSize.sm,
    color: Colors.danger,
    textAlign: 'center',
  },
  weekdayRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Spacing.xs,
  },
  weekdayBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  weekdayBtnSelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  weekdayLetter: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  weekdayLetterSelected: {
    color: Colors.black,
  },
  customRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  intervalInput: {
    minWidth: 64,
    textAlign: 'center',
    color: Colors.textPrimary,
    fontSize: FontSize.lg,
    fontWeight: '700',
    backgroundColor: Colors.surfaceLight,
    borderRadius: BorderRadius.sm,
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm,
  },
  unitRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  unitBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.sm + 2,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  unitBtnSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary + '22',
  },
  unitBtnText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  unitBtnTextSelected: {
    color: Colors.primary,
  },
  pickerContainer: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
  },
  footer: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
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
  scheduleBtnDisabled: {
    opacity: 0.45,
  },
  scheduleBtnText: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.black,
  },
  secondaryBtn: {
    alignItems: 'center',
    paddingVertical: Spacing.sm + 2,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceLight,
  },
  secondaryBtnText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
});
