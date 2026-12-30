/**
 * Full-screen 3-2-1-GO overlay shown after Start workout.
 * Timing comes from wall-clock elapsed time, not animation completion.
 */

import React, { useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, FontSize, MaxFontScale, Spacing } from '../constants/theme';
import type { CountdownTick } from '../workout/workoutCountdown';

export function PreWorkoutCountdown({
  tick,
  onCancel,
}: {
  tick: Exclude<CountdownTick, 'done'>;
  onCancel: () => void;
}) {
  const insets = useSafeAreaInsets();
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  useEffect(() => {
    scale.value = 0.86;
    opacity.value = 0.4;
    scale.value = withTiming(1, { duration: 220, reduceMotion: ReduceMotion.System });
    opacity.value = withTiming(1, { duration: 180, reduceMotion: ReduceMotion.System });
  }, [tick, scale, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  const label = tick === 'go' ? 'GO' : String(tick);

  return (
    <View style={[styles.overlay, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <Animated.Text
        style={[styles.tick, animatedStyle]}
        maxFontSizeMultiplier={MaxFontScale.timer}
        accessibilityLiveRegion="assertive"
        accessibilityLabel={tick === 'go' ? 'Go' : String(tick)}
      >
        {label}
      </Animated.Text>
      {tick !== 'go' && (
        <TouchableOpacity
          onPress={onCancel}
          style={styles.cancel}
          accessibilityRole="button"
          accessibilityLabel="Cancel countdown"
        >
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
  tick: {
    color: Colors.primary,
    fontSize: 120,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: -2,
  },
  cancel: {
    position: 'absolute',
    bottom: 48,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
  cancelText: {
    color: Colors.textSecondary,
    fontSize: FontSize.md,
    fontWeight: '600',
  },
});
