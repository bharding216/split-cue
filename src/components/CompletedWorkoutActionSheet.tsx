/**
 * Native-style action sheet for a completed workout.
 * Delete is grouped separately, matching the saved-workout menu.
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
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';

interface CompletedWorkoutActionSheetProps {
  visible: boolean;
  onDelete: () => void;
  onClose: () => void;
}

const TIMING = { duration: 250, easing: Easing.out(Easing.cubic) };

export function CompletedWorkoutActionSheet({
  visible,
  onDelete,
  onClose,
}: CompletedWorkoutActionSheetProps) {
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
    pointerEvents: progress.value > 0 ? ('auto' as const) : ('none' as const),
  }));

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * 500 }],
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

        <Animated.View
          style={[styles.sheetContainer, { paddingBottom: insets.bottom + Spacing.sm }, sheetStyle]}
        >
          <View style={styles.cardGroup}>
            <TouchableOpacity
              style={styles.actionRow}
              onPress={onDelete}
              activeOpacity={0.6}
              accessibilityRole="button"
              accessibilityLabel="Delete Workout"
            >
              <Ionicons name="trash-outline" size={22} color={Colors.danger} />
              <Text style={styles.destructiveLabel}>Delete Workout</Text>
            </TouchableOpacity>
          </View>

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
    backgroundColor: Colors.black,
  },
  sheetContainer: {
    paddingHorizontal: Spacing.sm + 2,
    gap: Spacing.sm,
  },
  cardGroup: {
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
  destructiveLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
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
