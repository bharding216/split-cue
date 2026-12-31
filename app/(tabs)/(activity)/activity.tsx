/**
 * Activity tab — History, My workouts, and Calendar under a single tab
 * with a segmented control at the top. Stats is a dedicated screen.
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Colors, Spacing, FontSize, BorderRadius } from '../../../src/constants/theme';
import { WorkoutLibrary } from '../../../src/components/WorkoutLibrary';
import { CalendarPanel } from '../../../src/components/CalendarPanel';
import { ActivityHistoryPanel } from '../../../src/components/ActivityHistoryPanel';
import { trackViewChanged } from '../../../src/analytics/tabTracking';
import { activityStatsHref } from '../../../src/navigation/activityRoutes';

type Segment = 'history' | 'workouts' | 'calendar';

const SEGMENTS: { key: Segment; label: string }[] = [
  { key: 'history', label: 'History' },
  { key: 'workouts', label: 'My workouts' },
  { key: 'calendar', label: 'Calendar' },
];

const VIEW_NAMES: Record<Segment, string> = {
  history: 'history',
  workouts: 'my_workouts',
  calendar: 'calendar',
};

export default function ActivityScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    view?: string;
    filter?: string;
    date?: string;
    highlight?: string;
  }>();
  const [segment, setSegment] = useState<Segment>('history');
  const trackedInitialView = useRef(false);

  const switchTo = useCallback((next: Segment) => {
    setSegment(next);
    trackViewChanged(VIEW_NAMES[next]);
  }, []);

  useEffect(() => {
    if (trackedInitialView.current) return;
    trackedInitialView.current = true;
    if (params.view || params.date || params.highlight || params.filter) return;
    trackViewChanged(VIEW_NAMES.history);
  }, [params.view, params.date, params.highlight, params.filter]);

  useEffect(() => {
    const wantsCalendar =
      params.view === 'calendar' || !!params.date || !!params.highlight;
    if (wantsCalendar) {
      setSegment('calendar');
      trackViewChanged('calendar');
      if (params.view) router.setParams({ view: undefined });
      return;
    }
    if (params.view === 'stats') {
      router.setParams({ view: undefined });
      router.push(activityStatsHref() as any);
      return;
    }
    if (params.view === 'history') {
      setSegment('history');
      trackViewChanged('history');
      router.setParams({ view: undefined });
      return;
    }
    if (params.view !== 'workouts') return;
    setSegment('workouts');
    trackViewChanged('my_workouts');
    router.setParams({ view: undefined });
  }, [params.view, params.date, params.highlight, router]);

  useEffect(() => {
    if (params.filter !== 'pinned' && params.filter !== 'all') return;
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

      <View style={segment === 'history' ? styles.panel : styles.panelHidden}>
        <ActivityHistoryPanel isActive={segment === 'history'} />
      </View>
      {segment === 'workouts' ? <WorkoutLibrary /> : null}
      {segment === 'calendar' ? <CalendarPanel isActive /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  panel: {
    flex: 1,
  },
  panelHidden: {
    display: 'none',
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
