/**
 * Activity tab — My workouts, Calendar, and Stats under a single tab
 * with a segmented control at the top.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Colors, Spacing, FontSize, BorderRadius } from '../../../src/constants/theme';
import { WorkoutLibrary } from '../../../src/components/WorkoutLibrary';
import { CalendarPanel } from '../../../src/components/CalendarPanel';
import { trackViewChanged } from '../../../src/analytics/tabTracking';
import StatsScreen from '../stats';

type Segment = 'workouts' | 'calendar' | 'stats';

const SEGMENTS: { key: Segment; label: string }[] = [
  { key: 'workouts', label: 'My workouts' },
  { key: 'calendar', label: 'Calendar' },
  { key: 'stats', label: 'Stats' },
];

const VIEW_NAMES: Record<Segment, string> = {
  workouts: 'my_workouts',
  calendar: 'calendar',
  stats: 'stats',
};

export default function ActivityScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    view?: string;
    filter?: string;
    date?: string;
    highlight?: string;
  }>();
  const [segment, setSegment] = useState<Segment>('workouts');

  const switchTo = useCallback((next: Segment) => {
    setSegment(next);
    trackViewChanged(VIEW_NAMES[next]);
  }, []);

  useEffect(() => {
    const wantsCalendar =
      params.view === 'calendar' || !!params.date || !!params.highlight;
    if (!wantsCalendar) return;
    setSegment('calendar');
    trackViewChanged('calendar');
    if (params.view) router.setParams({ view: undefined });
  }, [params.view, params.date, params.highlight, router]);

  useEffect(() => {
    if (params.filter !== 'pinned') return;
    setSegment('workouts');
    trackViewChanged('my_workouts');
  }, [params.filter]);

  return (
    <View style={styles.container}>
      <View style={styles.segmentRow}>
        {SEGMENTS.map((s) => (
          <TouchableOpacity
            key={s.key}
            style={[styles.segment, segment === s.key && styles.segmentActive]}
            onPress={() => switchTo(s.key)}
            activeOpacity={0.7}
            accessibilityRole="tab"
            accessibilityState={{ selected: segment === s.key }}
          >
            <Text
              style={[styles.segmentLabel, segment === s.key && styles.segmentLabelActive]}
              numberOfLines={1}
            >
              {s.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {segment === 'workouts' ? (
        <WorkoutLibrary />
      ) : segment === 'calendar' ? (
        <CalendarPanel isActive />
      ) : (
        <StatsScreen />
      )}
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
    paddingHorizontal: Spacing.xs,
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
