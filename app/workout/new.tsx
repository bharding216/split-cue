/**
 * Create a new workout — workout type picker.
 *
 * Shows the same eight workout types as New Run. Picking a type opens
 * the configure screen. When navigated with ?addToDate=YYYY-MM-DD the
 * workout can be scheduled for that date.
 */

import React from 'react';
import {
  Text,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { useRouter, useLocalSearchParams, Stack } from 'expo-router';
import type { QuickStartType } from '../../src/workout/workoutTypes';
import { WorkoutTypeGrid } from '../../src/components/WorkoutTypeGrid';
import { MoreActivitiesSection } from '../../src/components/MoreActivitiesSection';
import { track } from '../../src/analytics/track';
import { templateAnalyticsProps } from '../../src/workout/moreActivitiesCatalog';
import { Colors, Spacing, FontSize } from '../../src/constants/theme';

export default function NewWorkoutScreen() {
  const router = useRouter();
  const { addToDate } = useLocalSearchParams<{ addToDate?: string }>();

  const pickTemplate = (type: QuickStartType) => {
    const templateProps = templateAnalyticsProps(type);
    track('new_workout_template_picked', { type, has_date: !!addToDate, ...templateProps });
    track('workout_type_selected', { type, source: addToDate ? 'calendar' : 'library', ...templateProps });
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
        <Text style={styles.heading}>Choose a workout</Text>
        <Text style={styles.subheading}>
          Pick a starting point, then adjust it to your liking.
        </Text>

        <WorkoutTypeGrid onSelect={pickTemplate} />
        <MoreActivitiesSection onSelect={pickTemplate} />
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
});
