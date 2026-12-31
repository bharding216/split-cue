/**
 * Tappable distance field plus a reusable bottom-sheet picker.
 * The current picker value is committed when the sheet is dismissed.
 */

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  Modal,
  ScrollView,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  InputAccessoryView,
  Animated,
  Dimensions,
  Easing,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { PaceUnit } from '../pace/paceTypes';
import {
  Colors,
  Spacing,
  FontSize,
  BorderRadius,
  MaxFontScale,
} from '../constants/theme';
import { hapticTap } from '../audio/haptics';
import { useLargeText } from '../hooks/useLargeText';
import { SheetContainer } from './SheetContainer';
import {
  RACE_DISTANCE_PRESETS,
  adjustDistanceMeters,
  clampDistanceMeters,
  distanceUnitLabel,
  distanceUnitName,
  formatConfiguredDistance,
  formatDistanceAmount,
  inferDistanceUnit,
  keyboardTypeForUnit,
  localeDecimalSeparator,
  matchingPreset,
  metersFromManualEntry,
  quickPresetsFor,
  sanitizeDistanceInput,
  shouldCommitDistance,
  type DistancePickerContext,
  type DistancePreset,
  type DistanceUnit,
} from '../workout/distancePicker';

const HOLD_DELAY_MS = 380;
const HOLD_INTERVAL_MS = 80;
const SHEET_SLIDE_MS = 220;
const SWIPE_SLOP = 10;
const SCREEN_HEIGHT = Dimensions.get('window').height;
const UNITS: DistanceUnit[] = ['m', 'km', 'mi'];

/**
 * Touch target that does not claim the JS responder.
 * Stepper buttons and the distance value were keeping the responder, which
 * blocked swipe-to-dismiss on the sheet. Touch events still fire here so taps
 * and press-and-hold keep working.
 */
function SheetTapTarget({
  onTap,
  onPressIn,
  onPressOut,
  disabled = false,
  style,
  children,
  accessibilityLabel,
  accessibilityHint,
}: {
  onTap: () => void;
  onPressIn?: () => void;
  onPressOut?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  accessibilityLabel: string;
  accessibilityHint?: string;
}) {
  const startRef = useRef({ x: 0, y: 0 });
  const movedRef = useRef(false);

  const finishPress = (tapped: boolean) => {
    onPressOut?.();
    if (tapped && !movedRef.current && !disabled) onTap();
  };

  return (
    <View
      collapsable={false}
      pointerEvents={disabled ? 'none' : 'auto'}
      style={style}
      onTouchStart={(event) => {
        startRef.current = {
          x: event.nativeEvent.pageX,
          y: event.nativeEvent.pageY,
        };
        movedRef.current = false;
        if (!disabled) onPressIn?.();
      }}
      onTouchMove={(event) => {
        const dx = event.nativeEvent.pageX - startRef.current.x;
        const dy = event.nativeEvent.pageY - startRef.current.y;
        if (Math.abs(dx) > SWIPE_SLOP || Math.abs(dy) > SWIPE_SLOP) {
          if (!movedRef.current) {
            movedRef.current = true;
            onPressOut?.();
          }
        }
      }}
      onTouchEnd={() => finishPress(true)}
      onTouchCancel={() => {
        movedRef.current = true;
        finishPress(false);
      }}
      accessible
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      onAccessibilityTap={() => {
        if (!disabled) onTap();
      }}
    >
      {children}
    </View>
  );
}

export interface DistancePickerSheetProps {
  visible: boolean;
  valueMeters: number;
  context: DistancePickerContext;
  preferredUnit: PaceUnit;
  allowEmpty?: boolean;
  onConfirm: (meters: number) => void;
  onDismiss: () => void;
}

export function DistanceField({
  meters,
  context,
  preferredUnit,
  allowEmpty = false,
  onChange,
  accessibilityLabel = 'Distance',
}: {
  meters: number;
  context: DistancePickerContext;
  preferredUnit: PaceUnit;
  allowEmpty?: boolean;
  onChange: (meters: number) => void;
  accessibilityLabel?: string;
}) {
  const [visible, setVisible] = useState(false);
  const decimalSeparator = localeDecimalSeparator();
  const label = allowEmpty && !(meters > 0)
    ? 'No target'
    : formatConfiguredDistance(meters, preferredUnit, decimalSeparator);

  return (
    <>
      <TouchableOpacity
        style={styles.field}
        onPress={() => {
          hapticTap();
          setVisible(true);
        }}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${accessibilityLabel}, ${label}`}
        accessibilityHint="Opens the distance picker"
      >
        <Text style={styles.fieldValue} maxFontSizeMultiplier={MaxFontScale.display}>
          {label}
        </Text>
        <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
      </TouchableOpacity>
      <DistancePickerSheet
        visible={visible}
        valueMeters={meters}
        context={context}
        preferredUnit={preferredUnit}
        allowEmpty={allowEmpty}
        onConfirm={(next) => {
          setVisible(false);
          if (shouldCommitDistance(meters, next)) onChange(next);
        }}
        onDismiss={() => setVisible(false)}
      />
    </>
  );
}

export function DistancePickerSheet({
  visible,
  valueMeters,
  context,
  preferredUnit,
  allowEmpty = false,
  onConfirm,
  onDismiss,
}: DistancePickerSheetProps) {
  const insets = useSafeAreaInsets();
  const large = useLargeText();
  const accessoryId = `distance-picker-${useId().replace(/:/g, '')}`;
  const decimalSeparator = useMemo(() => localeDecimalSeparator(), []);
  const inputRef = useRef<TextInput>(null);
  const holdTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const draftMetersRef = useRef(valueMeters);
  const unitRef = useRef<DistanceUnit>('m');
  const editingRef = useRef(false);
  const editTextRef = useRef('');

  const [unit, setUnit] = useState<DistanceUnit>(() => inferDistanceUnit(valueMeters, preferredUnit, context));
  const [draftMeters, setDraftMeters] = useState(valueMeters);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState('');
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [presented, setPresented] = useState(visible);
  const presentedRef = useRef(presented);
  const closingRef = useRef(false);
  const progress = useRef(new Animated.Value(visible ? 1 : 0)).current;
  presentedRef.current = presented;
  const sheetTranslateY = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [SCREEN_HEIGHT, 0],
  });

  draftMetersRef.current = draftMeters;
  unitRef.current = unit;
  editingRef.current = editing;
  editTextRef.current = editText;

  const quickPresets = useMemo(
    () => quickPresetsFor(context, preferredUnit),
    [context, preferredUnit],
  );

  const stopHold = useCallback(() => {
    if (holdTimeoutRef.current) {
      clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (holdIntervalRef.current) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  }, []);

  const resetFromValue = useCallback(() => {
    const nextUnit = inferDistanceUnit(valueMeters, preferredUnit, context);
    setUnit(nextUnit);
    setDraftMeters(valueMeters);
    setEditing(false);
    setEditText('');
    setKeyboardHeight(0);
    stopHold();
  }, [context, preferredUnit, stopHold, valueMeters]);

  const closeSheet = useCallback((afterClose?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    stopHold();
    progress.stopAnimation();
    Animated.timing(progress, {
      toValue: 0,
      duration: SHEET_SLIDE_MS,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      closingRef.current = false;
      if (!finished) return;
      Keyboard.dismiss();
      setPresented(false);
      afterClose?.();
    });
  }, [progress, stopHold]);

  useEffect(() => {
    if (visible) {
      closingRef.current = false;
      resetFromValue();
      setPresented(true);
      progress.stopAnimation();
      progress.setValue(0);
      Animated.timing(progress, {
        toValue: 1,
        duration: SHEET_SLIDE_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      return;
    }

    if (!presentedRef.current || closingRef.current) return;
    closeSheet();
  }, [visible, resetFromValue, progress, closeSheet]);

  useEffect(() => () => stopHold(), [stopHold]);

  useEffect(() => {
    if (!visible) return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (event) => {
      setKeyboardHeight(event.endCoordinates.height);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => setKeyboardHeight(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [visible]);

  const applyMeters = useCallback((meters: number, nextUnit?: DistanceUnit) => {
    const clamped = clampDistanceMeters(meters, { allowEmpty });
    setDraftMeters(clamped);
    if (nextUnit) setUnit(nextUnit);
  }, [allowEmpty]);

  const dismissKeyboard = useCallback(() => {
    if (!editingRef.current) {
      Keyboard.dismiss();
      return;
    }
    const parsed = metersFromManualEntry(editTextRef.current, unitRef.current, { allowEmpty });
    if (parsed != null) applyMeters(parsed);
    setEditing(false);
    setEditText('');
    Keyboard.dismiss();
  }, [allowEmpty, applyMeters]);

  const dismissSheet = useCallback(() => {
    let next = draftMetersRef.current;
    if (editingRef.current) {
      const parsed = metersFromManualEntry(editTextRef.current, unitRef.current, { allowEmpty });
      if (parsed != null) next = parsed;
    }
    setEditing(false);
    closeSheet(() => {
      onConfirm(clampDistanceMeters(next, { allowEmpty }));
      onDismiss();
    });
  }, [allowEmpty, closeSheet, onConfirm, onDismiss]);

  const handleBackdropPress = useCallback(() => {
    if (keyboardHeight > 0 || editingRef.current) {
      dismissKeyboard();
      return;
    }
    dismissSheet();
  }, [dismissKeyboard, dismissSheet, keyboardHeight]);

  const selectUnit = (next: DistanceUnit) => {
    hapticTap();
    dismissKeyboard();
    setUnit(next);
  };

  const selectPreset = (preset: DistancePreset) => {
    hapticTap();
    Keyboard.dismiss();
    setEditing(false);
    setEditText('');
    applyMeters(preset.meters, preset.unit);
  };

  const startManualEntry = () => {
    hapticTap();
    const text = formatDistanceAmount(draftMeters, unit, decimalSeparator);
    setEditText(text);
    setEditing(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const stepBy = useCallback((direction: 1 | -1) => {
    dismissKeyboard();
    const current = draftMetersRef.current;
    if (allowEmpty && current <= 0 && direction < 0) return;
    const next = current <= 0 && direction > 0
      ? clampDistanceMeters(
          adjustDistanceMeters(0, unitRef.current, context, 1, { allowEmpty }),
          { allowEmpty },
        )
      : adjustDistanceMeters(current, unitRef.current, context, direction, { allowEmpty });
    if (shouldCommitDistance(current, next) || (allowEmpty && current <= 0 && next > 0)) {
      hapticTap();
      applyMeters(next);
    }
  }, [allowEmpty, applyMeters, context, dismissKeyboard]);

  const stepperHeldRef = useRef(false);

  const startHold = (direction: 1 | -1) => {
    stepperHeldRef.current = false;
    holdTimeoutRef.current = setTimeout(() => {
      stepperHeldRef.current = true;
      stepBy(direction);
      holdIntervalRef.current = setInterval(() => stepBy(direction), HOLD_INTERVAL_MS);
    }, HOLD_DELAY_MS);
  };

  const displayAmount = editing
    ? editText
    : formatDistanceAmount(draftMeters, unit, decimalSeparator);
  const selectedQuick = matchingPreset(draftMeters, quickPresets);
  const selectedRace = matchingPreset(draftMeters, RACE_DISTANCE_PRESETS);
  const canDecrease = allowEmpty ? draftMeters > 0 : draftMeters > 1;

  return (
    <Modal
      visible={presented}
      animationType="none"
      transparent
      onRequestClose={dismissSheet}
    >
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Animated.View style={[styles.backdrop, { opacity: progress }]}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            onPress={handleBackdropPress}
            activeOpacity={1}
            accessibilityRole="button"
            accessibilityLabel="Dismiss distance picker"
          />
        </Animated.View>
        <Animated.View style={{ transform: [{ translateY: sheetTranslateY }] }}>
          <SheetContainer
            key={presented ? 'open' : 'closed'}
            immediateDismiss
            dragAnywhere
            onDismiss={dismissSheet}
            style={[
              styles.sheet,
              large && styles.sheetLarge,
              { paddingBottom: Math.max(insets.bottom, Spacing.md) + (Platform.OS === 'android' ? keyboardHeight : 0) },
            ]}
          >
            <View style={styles.header}>
              <Text style={styles.headerTitle} maxFontSizeMultiplier={MaxFontScale.display}>
                Distance
              </Text>
            </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            bounces={false}
            contentContainerStyle={styles.content}
          >
            <View style={styles.unitRow} accessibilityRole="tablist">
              {UNITS.map((option) => {
                const active = unit === option;
                return (
                  <TouchableOpacity
                    key={option}
                    style={[styles.unitChip, active && styles.unitChipActive]}
                    onPress={() => selectUnit(option)}
                    activeOpacity={0.7}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={distanceUnitName(option)}
                  >
                    <Text style={[styles.unitChipText, active && styles.unitChipTextActive]}>
                      {distanceUnitName(option)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.stepperRow}>
              <SheetTapTarget
                style={[styles.stepperBtn, !canDecrease && styles.stepperBtnDisabled]}
                onTap={() => {
                  if (!stepperHeldRef.current && canDecrease) stepBy(-1);
                }}
                onPressIn={() => canDecrease && startHold(-1)}
                onPressOut={stopHold}
                disabled={!canDecrease}
                accessibilityLabel="Decrease distance"
              >
                <Ionicons name="remove" size={22} color={canDecrease ? Colors.textPrimary : Colors.textMuted} pointerEvents="none" />
              </SheetTapTarget>

              {editing ? (
                <View style={styles.valueBlock}>
                  <TextInput
                    ref={inputRef}
                    style={styles.valueInput}
                    value={editText}
                    onChangeText={(text) => {
                      const next = sanitizeDistanceInput(text, decimalSeparator);
                      setEditText(next);
                      const parsed = metersFromManualEntry(next, unit, { allowEmpty });
                      if (parsed != null) setDraftMeters(parsed);
                    }}
                    onSubmitEditing={dismissKeyboard}
                    keyboardType={keyboardTypeForUnit(unit)}
                    selectTextOnFocus
                    autoFocus
                    returnKeyType="done"
                    inputAccessoryViewID={Platform.OS === 'ios' ? accessoryId : undefined}
                    maxFontSizeMultiplier={MaxFontScale.display}
                    accessibilityLabel={`Distance in ${distanceUnitName(unit)}`}
                  />
                  <Text style={styles.valueUnit}>{distanceUnitLabel(unit)}</Text>
                </View>
              ) : (
                <SheetTapTarget
                  style={styles.valueBlock}
                  onTap={startManualEntry}
                  accessibilityLabel={`${displayAmount} ${distanceUnitLabel(unit)}`}
                  accessibilityHint="Tap to enter a custom distance"
                >
                  <Text style={styles.valueText} maxFontSizeMultiplier={MaxFontScale.display} pointerEvents="none">
                    {displayAmount}
                  </Text>
                  <Text style={styles.valueUnit} pointerEvents="none">{distanceUnitLabel(unit)}</Text>
                </SheetTapTarget>
              )}

              <SheetTapTarget
                style={styles.stepperBtn}
                onTap={() => {
                  if (!stepperHeldRef.current) stepBy(1);
                }}
                onPressIn={() => startHold(1)}
                onPressOut={stopHold}
                accessibilityLabel="Increase distance"
              >
                <Ionicons name="add" size={22} color={Colors.textPrimary} pointerEvents="none" />
              </SheetTapTarget>
            </View>

            <Text style={styles.sectionLabel}>Quick select</Text>
            <View style={styles.grid}>
              {quickPresets.map((preset) => {
                const active = selectedQuick?.id === preset.id;
                return (
                  <TouchableOpacity
                    key={preset.id}
                    style={[styles.presetChip, styles.presetChipQuarter, active && styles.presetChipActive]}
                    onPress={() => selectPreset(preset)}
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

            <Text style={styles.sectionLabel}>Race distances</Text>
            <View style={styles.grid}>
              {RACE_DISTANCE_PRESETS.map((preset) => {
                const active = selectedRace?.id === preset.id;
                return (
                  <TouchableOpacity
                    key={preset.id}
                    style={[styles.presetChip, styles.presetChipHalf, active && styles.presetChipActive]}
                    onPress={() => selectPreset(preset)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={preset.label}
                  >
                    <Text
                      style={[styles.presetText, active && styles.presetTextActive]}
                      numberOfLines={1}
                    >
                      {preset.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {allowEmpty && (
              <TouchableOpacity
                style={[styles.clearBtn, draftMeters <= 0 && styles.presetChipActive]}
                onPress={() => {
                  hapticTap();
                  dismissKeyboard();
                  applyMeters(0);
                }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ selected: draftMeters <= 0 }}
                accessibilityLabel="No target"
              >
                <Text style={[styles.presetText, draftMeters <= 0 && styles.presetTextActive]}>No target</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
          </SheetContainer>
        </Animated.View>
      </KeyboardAvoidingView>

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
    </Modal>
  );
}

const styles = StyleSheet.create({
  field: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
  },
  fieldValue: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    minHeight: '74%',
    maxHeight: '96%',
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
  },
  sheetLarge: {
    minHeight: '82%',
    maxHeight: '98%',
  },
  header: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  headerTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  content: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.md,
  },
  unitRow: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: 3,
    marginBottom: Spacing.md,
  },
  unitChip: {
    flex: 1,
    paddingVertical: Spacing.sm + 2,
    alignItems: 'center',
    borderRadius: BorderRadius.sm,
  },
  unitChipActive: {
    backgroundColor: Colors.primary,
  },
  unitChipText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.textMuted,
  },
  unitChipTextActive: {
    color: Colors.background,
    fontWeight: '800',
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.md,
    marginBottom: Spacing.md,
  },
  stepperBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.surfaceLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepperBtnDisabled: {
    opacity: 0.45,
  },
  valueBlock: {
    minWidth: 120,
    alignItems: 'center',
  },
  valueText: {
    fontSize: FontSize.xxl,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  valueInput: {
    minWidth: 120,
    fontSize: FontSize.xxl,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
    padding: 0,
    borderBottomWidth: 2,
    borderBottomColor: Colors.accent,
  },
  valueUnit: {
    marginTop: 2,
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  sectionLabel: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.textSecondary,
    letterSpacing: 0.4,
    marginBottom: Spacing.xs,
    marginTop: Spacing.xs,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  presetChip: {
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceLight,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
  },
  presetChipQuarter: {
    width: '23.5%',
    flexGrow: 1,
  },
  presetChipHalf: {
    width: '48%',
    flexGrow: 1,
  },
  presetChipActive: {
    backgroundColor: Colors.primary + '22',
  },
  presetText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.textMuted,
    textAlign: 'center',
  },
  presetTextActive: {
    color: Colors.primary,
  },
  clearBtn: {
    alignSelf: 'flex-start',
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.md,
    backgroundColor: Colors.surfaceLight,
    marginBottom: Spacing.sm,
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
