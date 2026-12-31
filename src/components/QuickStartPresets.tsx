/**
 * Optional preset chips for a Quick Start type.
 * Tapping a chip replaces the configure draft. Customized workouts ask
 * before a preset replaces those changes. Browsing presets does not
 * create a library workout.
 */

import React from 'react';
import { ScrollView, Text, TouchableOpacity, StyleSheet, View } from 'react-native';
import type { QuickStartType, WorkoutDefinition } from '../workout/workoutTypes';
import { matchingPresetId, presetsForType } from '../workout/quickStartPresets';
import type { PaceUnit } from '../pace/paceTypes';
import { hapticTap } from '../audio/haptics';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';

interface Props {
  type: QuickStartType;
  workout: WorkoutDefinition | null;
  paceUnit: PaceUnit;
  onSelect: (workout: WorkoutDefinition, presetId: string) => void;
}

export function QuickStartPresets({ type, workout, paceUnit, onSelect }: Props) {
  const presets = presetsForType(type);
  if (presets.length === 0) return null;

  const selectedId = matchingPresetId(type, workout, paceUnit);

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>Presets</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.row}
      >
        {presets.map((preset) => {
          const selected = preset.id === selectedId;
          return (
            <TouchableOpacity
              key={preset.id}
              style={[styles.chip, selected && styles.chipSelected]}
              onPress={() => {
                hapticTap();
                onSelect(preset.build(paceUnit), preset.id);
              }}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`Preset ${preset.label}`}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                {preset.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginBottom: Spacing.md,
  },
  label: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: Spacing.sm,
  },
  row: {
    gap: Spacing.sm,
    paddingRight: Spacing.md,
  },
  chip: {
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    backgroundColor: Colors.card,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  chipSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primary + '22',
  },
  chipText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  chipTextSelected: {
    color: Colors.primary,
  },
});
