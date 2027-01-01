/**
 * New Run — workout type picker opened from the Run tab.
 *
 * Eight user-facing entry points. Picking a type opens the existing
 * configure sheet with defaults or the last-used configuration.
 */

import React from 'react';
import {
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import type { QuickStartType } from '../../../src/workout/workoutTypes';
import { WorkoutTypeGrid } from '../../../src/components/WorkoutTypeGrid';
import { MoreActivitiesSection } from '../../../src/components/MoreActivitiesSection';
import { track } from '../../../src/analytics/track';
import { templateAnalyticsProps } from '../../../src/workout/moreActivitiesCatalog';
import { Colors, Spacing, FontSize } from '../../../src/constants/theme';

export default function NewRunScreen() {
  const router = useRouter();

  const openQuickStart = (type: QuickStartType) => {
    const templateProps = templateAnalyticsProps(type);
    track('home_template_tapped', { type, ...templateProps });
    track('workout_type_selected', { type, source: 'new_run', ...templateProps });
    router.push({ pathname: '/workout/configure' as any, params: { quickStart: type } });
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.scroll}
      showsVerticalScrollIndicator={false}
    >
      <WorkoutTypeGrid onSelect={openQuickStart} />
      <MoreActivitiesSection onSelect={openQuickStart} />

      <TouchableOpacity
        onPress={() => router.push('/workout-types' as any)}
        activeOpacity={0.7}
        hitSlop={{ top: 16, bottom: 16, left: 24, right: 24 }}
        style={styles.typesLink}
      >
        <Text style={styles.typesLinkText}>What's the difference, anyway?</Text>
      </TouchableOpacity>
    </ScrollView>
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
  typesLink: {
    marginTop: Spacing.md,
    alignSelf: 'center',
  },
  typesLinkText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.primary,
  },
});
