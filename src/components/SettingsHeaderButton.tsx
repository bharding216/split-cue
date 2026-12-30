/**
 * Header gear that opens the Settings hub from a tab screen.
 */

import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useRouter, useSegments } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { hapticTap } from '../audio/haptics';
import { trackTabFocused } from '../analytics/tabTracking';
import { Colors } from '../constants/theme';
import { settingsHref } from '../navigation/settingsRoutes';

export function SettingsHeaderButton() {
  const router = useRouter();
  const segments = useSegments();

  return (
    <Pressable
      onPress={() => {
        hapticTap();
        trackTabFocused('settings');
        router.push(settingsHref(segments) as any);
      }}
      hitSlop={8}
      style={styles.pressable}
      accessibilityRole="button"
      accessibilityLabel="Settings"
    >
      <Ionicons name="settings-outline" size={22} color={Colors.textSecondary} />
    </Pressable>
  );
}

/** Header options that keep the gear visible without the iOS shared background. */
export function settingsHeaderButtonOptions() {
  return {
    headerRight: () => <SettingsHeaderButton />,
    unstable_headerRightItems: () => [
      {
        type: 'custom' as const,
        element: <SettingsHeaderButton />,
        hidesSharedBackground: true,
      },
    ],
  };
}

const styles = StyleSheet.create({
  pressable: {
    padding: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
