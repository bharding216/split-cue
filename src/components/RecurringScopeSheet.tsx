/**
 * Native-style action sheet for applying a change to a recurring workout.
 */

import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Colors, FontSize, Spacing } from '../constants/theme';

export type RecurringScope = 'single' | 'future';

interface RecurringScopeSheetProps {
  visible: boolean;
  title: string;
  message?: string;
  singleLabel?: string;
  futureLabel: string;
  destructive?: boolean;
  /** When true, hide the single-occurrence option. */
  futureOnly?: boolean;
  onSelect: (scope: RecurringScope) => void;
  onClose: () => void;
}

const TIMING = { duration: 250, easing: Easing.out(Easing.cubic) };

export function RecurringScopeSheet({
  visible,
  title,
  message,
  singleLabel = 'This workout only',
  futureLabel,
  destructive = false,
  futureOnly = false,
  onSelect,
  onClose,
}: RecurringScopeSheetProps) {
  const insets = useSafeAreaInsets();
  const progress = useSharedValue(0);
  const [modalVisible, setModalVisible] = useState(false);

  useEffect(() => {
    if (visible) {
      setModalVisible(true);
      progress.value = withTiming(1, TIMING);
    } else {
      progress.value = withTiming(0, TIMING);
      const timer = setTimeout(() => setModalVisible(false), TIMING.duration);
      return () => clearTimeout(timer);
    }
  }, [visible, progress]);

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: progress.value * 0.55,
    pointerEvents: progress.value > 0 ? 'auto' as const : 'none' as const,
  }));

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * 420 }],
    opacity: progress.value,
  }));

  if (!visible && !modalVisible) return null;

  return (
    <Modal visible={modalVisible} transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Animated.View style={[styles.backdrop, overlayStyle]}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            activeOpacity={1}
            accessibilityLabel="Close"
          />
        </Animated.View>
        <Animated.View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.sm }, sheetStyle]}>
          <View style={styles.card}>
            <View style={styles.header}>
              <Text style={styles.title}>{title}</Text>
              {message ? <Text style={styles.message}>{message}</Text> : null}
            </View>
            {!futureOnly && (
              <>
                <View style={styles.separator} />
                <TouchableOpacity
                  style={styles.row}
                  onPress={() => onSelect('single')}
                  activeOpacity={0.6}
                  accessibilityRole="button"
                  accessibilityLabel={singleLabel}
                >
                  <Text style={[styles.rowLabel, destructive && styles.destructive]}>{singleLabel}</Text>
                </TouchableOpacity>
              </>
            )}
            <View style={styles.separator} />
            <TouchableOpacity
              style={styles.row}
              onPress={() => onSelect('future')}
              activeOpacity={0.6}
              accessibilityRole="button"
              accessibilityLabel={futureLabel}
            >
              <Text style={[styles.rowLabel, destructive && styles.destructive]}>{futureLabel}</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.card}>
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
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.black,
  },
  sheet: {
    paddingHorizontal: Spacing.sm,
    gap: Spacing.sm,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    overflow: 'hidden',
  },
  header: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    alignItems: 'center',
    gap: 4,
  },
  title: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  message: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    textAlign: 'center',
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.surfaceLight,
  },
  row: {
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
  },
  rowLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.accent,
  },
  destructive: {
    color: Colors.danger,
  },
  cancelRow: {
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelLabel: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.accent,
  },
});
