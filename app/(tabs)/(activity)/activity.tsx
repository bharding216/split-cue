/**
 * Activity tab — History and Stats combined under a single tab
 * with a segmented control at the top.
 */

import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors, Spacing, FontSize, BorderRadius } from '../../../src/constants/theme';
import HistoryScreen from '../history';
import StatsScreen from '../stats';

type Segment = 'history' | 'stats';

const SEGMENTS: { key: Segment; label: string }[] = [
  { key: 'history', label: 'History' },
  { key: 'stats', label: 'Stats' },
];

export default function ActivityScreen() {
  const [segment, setSegment] = useState<Segment>('history');

  return (
    <View style={styles.container}>
      <View style={styles.segmentRow}>
        {SEGMENTS.map((s) => (
          <TouchableOpacity
            key={s.key}
            style={[styles.segment, segment === s.key && styles.segmentActive]}
            onPress={() => setSegment(s.key)}
            activeOpacity={0.7}
            accessibilityRole="tab"
            accessibilityState={{ selected: segment === s.key }}
          >
            <Text style={[styles.segmentLabel, segment === s.key && styles.segmentLabelActive]}>
              {s.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {segment === 'history' ? <HistoryScreen /> : <StatsScreen />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  segmentRow: {
    flexDirection: 'row',
    marginHorizontal: Spacing.md,
    marginTop: Spacing.sm,
    marginBottom: Spacing.xs,
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: 3,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.md - 2,
  },
  segmentActive: {
    backgroundColor: Colors.surfaceLight,
  },
  segmentLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  segmentLabelActive: {
    color: Colors.textPrimary,
  },
});
