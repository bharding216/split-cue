/**
 * Compact healthy readiness rows. Issues are rendered separately.
 */

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors, Spacing, FontSize } from '../constants/theme';

export function ReadinessStatusList({
  items,
}: {
  items: { key: string; label: string }[];
}) {
  if (items.length === 0) return null;
  return (
    <View style={styles.list}>
      {items.map((item) => (
        <View key={item.key} style={styles.row} accessibilityLabel={item.label}>
          <Ionicons name="checkmark" size={16} color={Colors.textSecondary} />
          <Text style={styles.label}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  label: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
});
