/**
 * Inline readiness issue. Warnings and blockers get more attention than
 * healthy statuses. Status is communicated with icon, title, and text.
 */

import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';
import { hapticTap } from '../audio/haptics';
import type { ReadinessIssue } from '../readiness/types';

export function ReadinessIssueCard({
  issue,
  onAction,
}: {
  issue: ReadinessIssue;
  onAction?: (issue: ReadinessIssue) => void;
}) {
  const blocking = issue.severity === 'blocking';
  const warning = issue.severity === 'warning';
  const color = blocking ? Colors.danger : warning ? Colors.warning : Colors.accent;
  const icon = blocking ? 'alert-circle' : warning ? 'warning' : 'information-circle-outline';

  return (
    <View
      style={[styles.card, { borderColor: color + '55' }]}
      accessibilityRole="summary"
      accessibilityLabel={`${issue.title}. ${issue.description}`}
    >
      <View style={styles.header}>
        <Ionicons name={icon} size={18} color={color} />
        <Text style={styles.title}>{issue.title}</Text>
      </View>
      <Text style={styles.body}>{issue.description}</Text>
      {issue.actionLabel && issue.actionType && onAction ? (
        <TouchableOpacity
          style={styles.action}
          onPress={() => {
            hapticTap();
            onAction(issue);
          }}
          accessibilityRole="button"
          accessibilityLabel={issue.actionLabel}
          hitSlop={8}
        >
          <Text style={[styles.actionText, { color }]}>{issue.actionLabel}</Text>
          <Ionicons name="chevron-forward" size={16} color={color} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    borderWidth: 1,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  title: {
    flex: 1,
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  body: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    lineHeight: 20,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    minHeight: 44,
    gap: 4,
  },
  actionText: {
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
});
