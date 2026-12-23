/**
 * GPS signal quality indicator for the pre-run screen.
 *
 * Shows the GPS chipset warm-up progress so the runner knows when to start.
 * Renders a compact bar with signal strength and a brief status message.
 */

import React from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { GpsReadinessStatus } from '../hooks/useGpsReadiness';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';

interface Props {
  status: GpsReadinessStatus;
  accuracy: number | null;
  hasSpeed: boolean;
}

/** Map accuracy radius to a signal level (0–3). */
function signalLevel(accuracy: number | null): 0 | 1 | 2 | 3 {
  if (accuracy == null) return 0;
  if (accuracy <= 8) return 3;
  if (accuracy <= 20) return 2;
  if (accuracy <= 50) return 1;
  return 0;
}

const STATUS_LABEL: Record<GpsReadinessStatus, string> = {
  off: '',
  waiting: 'Acquiring GPS signal',
  acquiring: 'Acquiring GPS signal',
  ready: 'GPS ready',
};

export function GpsReadinessIndicator({ status, accuracy, hasSpeed }: Props) {
  if (status === 'off') return null;

  const level = status === 'ready' ? 3 : signalLevel(accuracy);
  const isReady = status === 'ready';
  const accentColor = isReady ? Colors.primary : Colors.textMuted;

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        {status === 'acquiring' || status === 'waiting' ? (
          <ActivityIndicator size="small" color={Colors.textMuted} style={styles.spinner} />
        ) : (
          <Ionicons
            name={isReady ? 'navigate' : 'navigate-outline'}
            size={16}
            color={accentColor}
          />
        )}
        <Text style={[styles.label, isReady && styles.labelReady]}>
          {STATUS_LABEL[status]}
        </Text>
        <View style={styles.bars}>
          {[1, 2, 3].map((i) => (
            <View
              key={i}
              style={[
                styles.bar,
                { height: 6 + i * 4 },
                i <= level ? { backgroundColor: accentColor } : styles.barInactive,
              ]}
            />
          ))}
        </View>
      </View>
      {!isReady && accuracy != null && (
        <Text style={styles.detail}>
          Accuracy: ±{Math.round(accuracy)}m
          {hasSpeed ? '' : ' · waiting for speed'}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    marginBottom: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  spinner: {
    width: 16,
    height: 16,
  },
  label: {
    flex: 1,
    fontSize: FontSize.sm,
    color: Colors.textMuted,
  },
  labelReady: {
    color: Colors.primary,
    fontWeight: '600',
  },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
  },
  bar: {
    width: 4,
    borderRadius: 1,
    backgroundColor: Colors.primary,
  },
  barInactive: {
    backgroundColor: Colors.surfaceLight,
  },
  detail: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
    marginTop: 2,
  },
});
