/**
 * Create a new workout — template picker.
 *
 * Shows a grid of workout templates matching the quick start design
 * on the Run tab. Picking a template navigates to the configure screen.
 * "Custom" opens a blank editor.
 *
 * When navigated with ?addToDate=YYYY-MM-DD the newly created workout
 * is also added to the user's training calendar on that date.
 */

import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { useRouter, useLocalSearchParams, Stack } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { QuickStartType } from '../../src/workout/workoutTypes';
import { hapticTap } from '../../src/audio/haptics';
import { track } from '../../src/analytics/track';
import { Colors, Spacing, FontSize, BorderRadius } from '../../src/constants/theme';

const TEMPLATES: {
  type: QuickStartType;
  label: string;
  subtitle: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
}[] = [
  { type: 'easy_run', label: 'Easy run', subtitle: 'Build endurance', icon: 'footsteps-outline', color: Colors.easy },
  { type: 'tempo', label: 'Tempo run', subtitle: 'Sustained effort', icon: 'flash-outline', color: Colors.warning },
  { type: 'intervals', label: 'Intervals', subtitle: 'Speed & recovery', icon: 'timer-outline', color: Colors.danger },
  { type: 'run_walk', label: 'Run / Walk', subtitle: 'Alternate pace', icon: 'walk-outline', color: Colors.accent },
  { type: 'distance', label: 'Distance run', subtitle: 'GPS-tracked goal', icon: 'navigate-outline', color: Colors.primary },
  { type: 'custom', label: 'Custom', subtitle: 'Build your own', icon: 'options-outline', color: Colors.textSecondary },
];

export default function NewWorkoutScreen() {
  const router = useRouter();
  const { addToDate } = useLocalSearchParams<{ addToDate?: string }>();

  const pickTemplate = (type: QuickStartType) => {
    hapticTap();
    track('new_workout_template_picked', { type, has_date: !!addToDate });
    router.replace({
      pathname: '/workout/configure' as any,
      params: {
        quickStart: type,
        ...(addToDate ? { addToDate } : {}),
      },
    });
  };

  return (
    <>
      <Stack.Screen options={{ title: addToDate ? 'New workout for plan' : 'New workout' }} />
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.heading}>Start with a template</Text>
        <Text style={styles.subheading}>
          Pick a structure, then adjust everything to your liking.
        </Text>

        <View style={styles.grid}>
          {TEMPLATES.map((t) => (
            <TouchableOpacity
              key={t.type}
              style={styles.card}
              onPress={() => pickTemplate(t.type)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`${t.label}: ${t.subtitle}`}
            >
              <Ionicons name={t.icon} size={24} color={t.color} style={styles.icon} />
              <Text style={styles.label}>{t.label}</Text>
              <Text style={styles.subtitle}>{t.subtitle}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    padding: Spacing.md,
    paddingBottom: Spacing.xxl,
  },
  heading: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    color: Colors.textPrimary,
    marginBottom: Spacing.xs,
  },
  subheading: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginBottom: Spacing.lg,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  card: {
    flexBasis: '48%',
    flexGrow: 1,
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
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
  },
});
