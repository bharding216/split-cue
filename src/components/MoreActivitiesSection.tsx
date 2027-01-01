/**
 * Subtle additional-activity picker shown beneath the running workout types.
 */

import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { QuickStartType } from '../workout/workoutTypes';
import { MORE_ACTIVITY_OPTIONS } from '../workout/moreActivitiesCatalog';
import { hapticTap } from '../audio/haptics';
import { useLargeText } from '../hooks/useLargeText';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';

interface Props {
  onSelect: (type: QuickStartType) => void;
}

export function MoreActivitiesSection({ onSelect }: Props) {
  const stacked = useLargeText();

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>More activities</Text>
      <View style={[styles.grid, stacked && styles.gridStacked]}>
        {MORE_ACTIVITY_OPTIONS.map((option) => (
          <TouchableOpacity
            key={option.type}
            style={[styles.card, stacked && styles.cardStacked]}
            onPress={() => {
              hapticTap();
              onSelect(option.type);
            }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`${option.label}: ${option.subtitle}`}
          >
            <Ionicons name={option.icon} size={22} color={option.color} style={styles.icon} />
            <Text style={styles.label}>{option.label}</Text>
            <Text style={styles.subtitle}>{option.subtitle}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginTop: Spacing.xl,
  },
  heading: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textMuted,
    marginBottom: Spacing.sm,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  gridStacked: {
    flexDirection: 'column',
  },
  card: {
    flexBasis: '48%',
    flexGrow: 1,
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
    padding: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    minHeight: 112,
  },
  cardStacked: {
    flexBasis: '100%',
    minHeight: 0,
  },
  icon: {
    marginBottom: Spacing.sm,
  },
  label: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    lineHeight: 18,
  },
});
