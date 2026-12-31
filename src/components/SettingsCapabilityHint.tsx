/**
 * Distinguishes a settings preference from what the device currently allows.
 */

import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';
import { hapticTap } from '../audio/haptics';

export function SettingsCapabilityHint({
  kind,
  title,
  description,
  actionLabel,
  onAction,
}: {
  kind: 'healthy' | 'limited' | 'unavailable' | 'checking';
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  if (kind === 'checking' || !title) return null;

  if (kind === 'healthy') {
    return (
      <View style={styles.healthy} accessibilityLabel={title}>
        <Ionicons name="checkmark" size={14} color={Colors.textMuted} />
        <Text style={styles.healthyText}>{title}</Text>
      </View>
    );
  }

  const color = kind === 'unavailable' ? Colors.danger : Colors.warning;
  const icon = kind === 'unavailable' ? 'alert-circle' : 'warning';

  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <Ionicons name={icon} size={16} color={color} />
        <Text style={[styles.title, { color }]}>{title}</Text>
      </View>
      {description ? <Text style={styles.body}>{description}</Text> : null}
      {actionLabel && onAction ? (
        <TouchableOpacity
          onPress={() => {
            hapticTap();
            onAction();
          }}
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          hitSlop={8}
          style={styles.action}
        >
          <Text style={[styles.actionText, { color }]}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  healthy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    marginTop: Spacing.xs,
    marginBottom: Spacing.sm,
    paddingHorizontal: Spacing.xs,
  },
  healthyText: {
    fontSize: FontSize.xs,
    color: Colors.textMuted,
  },
  box: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: Spacing.md,
    marginBottom: Spacing.sm,
    gap: Spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  title: {
    flex: 1,
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  body: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  action: {
    minHeight: 44,
    justifyContent: 'center',
  },
  actionText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
});
