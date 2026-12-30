/**
 * Reusable duration editor: contextual presets plus typed minutes and seconds.
 * Minutes may exceed 59 so a 73-minute run is entered as 73, not converted to hours.
 */

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  Keyboard,
  Platform,
  InputAccessoryView,
} from 'react-native';
import {
  Colors,
  Spacing,
  FontSize,
  BorderRadius,
  MaxFontScale,
} from '../constants/theme';
import { hapticTap } from '../audio/haptics';
import { useScaledSize } from '../hooks/useLargeText';
import {
  MINUTES_FIELD_MAX_LENGTH,
  SECONDS_FIELD_MAX_LENGTH,
  displayDurationFields,
  durationPresetsFor,
  durationSecondsFromFields,
  parseDurationFields,
  sanitizeDurationDigits,
  type DurationPresetOptions,
} from '../workout/durationInput';

interface Props extends DurationPresetOptions {
  seconds: number;
  onChange: (seconds: number) => void;
}

export function DurationInput({
  seconds,
  onChange,
  segmentType,
  category,
  quickStartType,
}: Props) {
  const accessoryId = `duration-input-${useId().replace(/:/g, '')}`;
  const presets = durationPresetsFor({ segmentType, category, quickStartType });
  const [minutesText, setMinutesText] = useState(() => displayDurationFields(seconds).minutesText);
  const [secondsText, setSecondsText] = useState(() => displayDurationFields(seconds).secondsText);
  const [focusedField, setFocusedField] = useState<'minutes' | 'seconds' | null>(null);
  const minutesRef = useRef(minutesText);
  const secondsRef = useRef(secondsText);
  const secondsValueRef = useRef(seconds);
  const focusedRef = useRef(focusedField);
  const onChangeRef = useRef(onChange);
  const minutesWidth = useScaledSize(72, MaxFontScale.display);
  const secondsWidth = useScaledSize(56, MaxFontScale.display);
  const inputHeight = useScaledSize(48, MaxFontScale.display);

  minutesRef.current = minutesText;
  secondsRef.current = secondsText;
  secondsValueRef.current = seconds;
  focusedRef.current = focusedField;
  onChangeRef.current = onChange;

  useEffect(() => {
    if (focusedRef.current) return;
    const next = displayDurationFields(seconds);
    setMinutesText(next.minutesText);
    setSecondsText(next.secondsText);
  }, [seconds]);

  const applyParsed = useCallback((nextMinutes: string, nextSeconds: string, commit: boolean) => {
    const parsed = parseDurationFields(nextMinutes, nextSeconds, secondsValueRef.current);
    setMinutesText(parsed.minutesText);
    setSecondsText(parsed.secondsText);
    if (commit && parsed.seconds != null && parsed.seconds !== secondsValueRef.current) {
      onChangeRef.current(parsed.seconds);
    }
    return parsed;
  }, []);

  const commitFields = useCallback(() => {
    applyParsed(minutesRef.current, secondsRef.current, true);
  }, [applyParsed]);

  useEffect(() => () => {
    const parsed = parseDurationFields(minutesRef.current, secondsRef.current, secondsValueRef.current);
    if (parsed.seconds != null && parsed.seconds !== secondsValueRef.current) {
      onChangeRef.current(parsed.seconds);
    }
  }, []);

  const dismissKeyboard = () => {
    commitFields();
    Keyboard.dismiss();
    setFocusedField(null);
  };

  const selectPreset = (presetSeconds: number) => {
    hapticTap();
    const next = displayDurationFields(presetSeconds);
    setMinutesText(next.minutesText);
    setSecondsText(next.secondsText);
    if (presetSeconds !== seconds) onChange(presetSeconds);
    Keyboard.dismiss();
    setFocusedField(null);
  };

  return (
    <View style={styles.card}>
      <View style={styles.presetRow}>
        {presets.map((preset) => {
          const active = seconds === preset.seconds;
          return (
            <TouchableOpacity
              key={preset.label}
              style={[styles.presetChip, active && styles.presetChipActive]}
              onPress={() => selectPreset(preset.seconds)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={preset.label}
            >
              <Text style={[styles.presetText, active && styles.presetTextActive]}>{preset.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.inputRow}>
        <View style={styles.field}>
          <TextInput
            style={[
              styles.input,
              { width: minutesWidth, height: inputHeight },
              focusedField === 'minutes' && styles.inputFocused,
            ]}
            value={minutesText}
            onChangeText={(text) => {
              const next = sanitizeDurationDigits(text, MINUTES_FIELD_MAX_LENGTH);
              minutesRef.current = next;
              setMinutesText(next);
              const total = durationSecondsFromFields(next, secondsRef.current);
              if (total != null && total !== secondsValueRef.current) onChange(total);
            }}
            onFocus={() => setFocusedField('minutes')}
            onBlur={() => {
              commitFields();
              setFocusedField((current) => (current === 'minutes' ? null : current));
            }}
            onSubmitEditing={dismissKeyboard}
            keyboardType="number-pad"
            returnKeyType="done"
            blurOnSubmit
            maxLength={MINUTES_FIELD_MAX_LENGTH}
            selectTextOnFocus
            inputAccessoryViewID={Platform.OS === 'ios' ? accessoryId : undefined}
            maxFontSizeMultiplier={MaxFontScale.display}
            accessibilityLabel="Minutes"
            placeholder="0"
            placeholderTextColor={Colors.textMuted}
          />
          <Text style={styles.unit}>min</Text>
        </View>

        <View style={styles.field}>
          <TextInput
            style={[
              styles.input,
              { width: secondsWidth, height: inputHeight },
              focusedField === 'seconds' && styles.inputFocused,
            ]}
            value={secondsText}
            onChangeText={(text) => {
              const next = sanitizeDurationDigits(text, SECONDS_FIELD_MAX_LENGTH);
              secondsRef.current = next;
              setSecondsText(next);
              const total = durationSecondsFromFields(minutesRef.current, next);
              if (total != null && total !== secondsValueRef.current) onChange(total);
            }}
            onFocus={() => setFocusedField('seconds')}
            onBlur={() => {
              commitFields();
              setFocusedField((current) => (current === 'seconds' ? null : current));
            }}
            onSubmitEditing={dismissKeyboard}
            keyboardType="number-pad"
            returnKeyType="done"
            blurOnSubmit
            maxLength={SECONDS_FIELD_MAX_LENGTH}
            selectTextOnFocus
            inputAccessoryViewID={Platform.OS === 'ios' ? accessoryId : undefined}
            maxFontSizeMultiplier={MaxFontScale.display}
            accessibilityLabel="Seconds"
            placeholder="00"
            placeholderTextColor={Colors.textMuted}
          />
          <Text style={styles.unit}>sec</Text>
        </View>

        {focusedField != null && (
          <TouchableOpacity
            onPress={dismissKeyboard}
            style={styles.doneBtn}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Done"
          >
            <Text style={styles.doneBtnText}>Done</Text>
          </TouchableOpacity>
        )}
      </View>

      {Platform.OS === 'ios' && (
        <InputAccessoryView nativeID={accessoryId}>
          <View style={styles.accessoryBar}>
            <TouchableOpacity
              onPress={dismissKeyboard}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Done"
            >
              <Text style={styles.accessoryDone}>Done</Text>
            </TouchableOpacity>
          </View>
        </InputAccessoryView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginBottom: Spacing.md,
  },
  presetChip: {
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm + 2,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceLight,
  },
  presetChipActive: {
    backgroundColor: Colors.primary + '22',
  },
  presetText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.textMuted,
  },
  presetTextActive: {
    color: Colors.primary,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
  },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  input: {
    backgroundColor: Colors.surfaceLight,
    color: Colors.textPrimary,
    fontSize: FontSize.xl,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    borderRadius: BorderRadius.sm,
    textAlign: 'center',
    padding: 0,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  inputFocused: {
    borderColor: Colors.accent,
  },
  unit: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  doneBtn: {
    paddingVertical: Spacing.xs,
    paddingHorizontal: Spacing.sm,
  },
  doneBtnText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.primary,
  },
  accessoryBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
  },
  accessoryDone: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.primary,
  },
});
