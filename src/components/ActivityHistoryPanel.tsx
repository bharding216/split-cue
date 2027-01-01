/**
 * History — compact training summary plus a chronological feed of
 * completed activities. The summary period does not filter the feed.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  SectionList,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  Pressable,
} from 'react-native';
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { useTrainingPlan } from '../contexts/TrainingPlanContext';
import { onSyncStatusChange } from '../sync/cloudSync';
import { useUnits } from '../hooks/useUnits';
import { useLargeText } from '../hooks/useLargeText';
import { track } from '../analytics/track';
import { classificationIcon } from '../workout/activityType';
import {
  buildHistoryFeed,
  historyActivityMetrics,
  historyActivityName,
  type HistoryFeedItem,
} from '../workout/activityHistory';
import {
  HISTORY_PERIODS,
  buildVolumeChart,
  computeHistorySummary,
  entriesInPeriod,
  formatSummaryDuration,
  periodEmptyLabel,
  type HistoryPeriod,
} from '../stats/historySummary';
import { activityStatsHref } from '../navigation/activityRoutes';
import { runDetailsHref } from '../navigation/runRoutes';
import { distanceUnitLabel, toDisplayDistance } from '../units/format';
import { Colors, Spacing, FontSize, BorderRadius, MaxFontScale } from '../constants/theme';
import { hapticTap } from '../audio/haptics';
import { useDeleteCompletedWorkout } from '../hooks/useDeleteCompletedWorkout';

function HistoryVolumeChart({
  buckets,
}: {
  buckets: { key: string; label: string; durationMs: number }[];
}) {
  const maxDuration = Math.max(...buckets.map((bucket) => bucket.durationMs), 1);
  const showLabels = buckets.length <= 12;

  return (
    <View style={styles.chart} accessibilityRole="image" accessibilityLabel="Training volume">
      {buckets.map((bucket) => {
        const height = bucket.durationMs > 0 ? Math.max(6, (bucket.durationMs / maxDuration) * 44) : 4;
        return (
          <View key={bucket.key} style={styles.barCol}>
            <View style={styles.barTrack}>
              <View
                style={[
                  styles.bar,
                  { height },
                  bucket.durationMs > 0 && styles.barFilled,
                ]}
              />
            </View>
            {showLabels ? (
              <Text style={styles.barLabel} numberOfLines={1}>
                {bucket.label}
              </Text>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function DeleteAction({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={onPress}
      style={styles.deleteAction}
      accessibilityRole="button"
      accessibilityLabel="Delete"
    >
      <Ionicons name="trash-outline" size={22} color={Colors.white} />
      <Text style={styles.deleteActionText}>Delete</Text>
    </TouchableOpacity>
  );
}

function HistoryActivityRow({
  item,
  onPress,
}: {
  item: HistoryFeedItem;
  onPress: () => void;
}) {
  const paceUnit = useUnits();
  const name = historyActivityName(item);
  const metrics = historyActivityMetrics(item, paceUnit);

  return (
    <TouchableOpacity
      style={styles.row}
      onPress={onPress}
      activeOpacity={1}
      accessibilityRole="button"
      accessibilityLabel={metrics ? `${name}, ${metrics}` : name}
    >
      <View style={styles.rowIcon}>
        <Ionicons name={classificationIcon(item.activityType) as any} size={18} color={Colors.textSecondary} />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowName} numberOfLines={1}>
          {name}
        </Text>
        {metrics ? (
          <Text style={styles.rowMeta} numberOfLines={1}>
            {metrics}
          </Text>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />
    </TouchableOpacity>
  );
}

export function ActivityHistoryPanel({ isActive }: { isActive: boolean }) {
  const router = useRouter();
  const { user } = useAuth();
  const { history, refresh, loading: planLoading } = useTrainingPlan();
  const paceUnit = useUnits();
  const largeText = useLargeText();
  const [period, setPeriod] = useState<HistoryPeriod>('week');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [ready, setReady] = useState(!planLoading);
  const [error, setError] = useState(false);
  const viewedRef = useRef(false);
  const swipeableRefs = useRef<Map<string, SwipeableMethods>>(new Map());
  const openSwipeId = useRef<string | null>(null);
  const { requestDelete } = useDeleteCompletedWorkout();

  const reload = useCallback(async () => {
    try {
      setError(false);
      await refresh();
    } catch {
      setError(true);
    } finally {
      setReady(true);
    }
  }, [refresh]);

  useFocusEffect(
    useCallback(() => {
      if (!isActive) return;
      reload();
    }, [isActive, user?.id, reload]),
  );

  useEffect(() => {
    if (isActive) reload();
  }, [isActive, user?.id, reload]);

  useEffect(() => {
    if (!isActive || viewedRef.current || !ready) return;
    viewedRef.current = true;
    track('history_viewed', { activity_count: history.length, period });
  }, [isActive, ready, history.length, period]);

  useEffect(() => {
    if (!isActive) viewedRef.current = false;
  }, [isActive]);

  useEffect(() => {
    return onSyncStatusChange((status) => {
      if (status === 'success') reload();
    });
  }, [reload]);

  const sections = useMemo(() => buildHistoryFeed(history), [history]);
  const periodEntries = useMemo(() => entriesInPeriod(history, period), [history, period]);
  const summary = useMemo(() => computeHistorySummary(periodEntries), [periodEntries]);
  const buckets = useMemo(() => buildVolumeChart(history, period), [history, period]);
  const unitLabel = distanceUnitLabel(paceUnit);
  const periodLabel = HISTORY_PERIODS.find((item) => item.key === period)?.label ?? 'This week';
  const hasHistory = history.length > 0;
  const periodHasWorkouts = periodEntries.length > 0;

  const closeSwipe = useCallback((id: string) => {
    swipeableRefs.current.get(id)?.close();
    if (openSwipeId.current === id) openSwipeId.current = null;
  }, []);

  const openActivity = useCallback(
    (item: HistoryFeedItem) => {
      if (openSwipeId.current) {
        closeSwipe(openSwipeId.current);
        return;
      }
      hapticTap();
      track('history_activity_opened', {
        entry_id: item.id,
        activity_type: item.activityType,
      });
      router.push(runDetailsHref(item.id, historyActivityName(item)) as any);
    },
    [closeSwipe, router],
  );

  const handleDelete = useCallback(
    (item: HistoryFeedItem) => {
      requestDelete(item.id, {
        onDeleted: () => closeSwipe(item.id),
        onCancel: () => closeSwipe(item.id),
      });
    },
    [closeSwipe, requestDelete],
  );

  const changePeriod = (next: HistoryPeriod) => {
    setPickerOpen(false);
    if (next === period) return;
    setPeriod(next);
    track('history_stats_period_changed', { period: next, previous_period: period });
  };

  const openStats = () => {
    hapticTap();
    track('history_view_stats_pressed', { period });
    router.push(activityStatsHref({ period }) as any);
  };

  const startWorkout = () => {
    hapticTap();
    track('history_start_workout_tapped');
    router.navigate('/' as any);
  };

  if (!ready && !hasHistory) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={Colors.primary} size="large" />
      </View>
    );
  }

  if (error && !hasHistory) {
    return (
      <View style={styles.centered}>
        <Text style={styles.emptyTitle}>Couldn't load history</Text>
        <Text style={styles.emptyText}>Try again to see your completed activities.</Text>
        <TouchableOpacity style={styles.emptyAction} onPress={reload} activeOpacity={0.8}>
          <Text style={styles.emptyActionText}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!hasHistory) {
    return (
      <View style={styles.emptyWrap}>
        <Ionicons name="footsteps-outline" size={40} color={Colors.textMuted} />
        <Text style={styles.emptyTitle} maxFontSizeMultiplier={MaxFontScale.display}>
          Your history starts here
        </Text>
        <Text style={styles.emptyText}>
          Complete your first workout to see your activities and track your progress.
        </Text>
        <TouchableOpacity
          style={styles.emptyAction}
          onPress={startWorkout}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <Text style={styles.emptyActionText}>Start a workout</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const summaryHeader = (
    <View style={styles.summary}>
      <View style={styles.summaryTop}>
        <TouchableOpacity
          style={styles.periodBtn}
          onPress={() => setPickerOpen(true)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Statistics period, ${periodLabel}`}
        >
          <Text style={styles.periodLabel}>{periodLabel}</Text>
          <Ionicons name="chevron-down" size={16} color={Colors.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.viewStatsBtn}
          onPress={openStats}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="View stats"
        >
          <Text style={styles.viewStatsText}>View stats</Text>
          <Ionicons name="chevron-forward" size={14} color={Colors.primary} />
        </TouchableOpacity>
      </View>

      {periodHasWorkouts ? (
        <>
          <View style={[styles.metricsRow, largeText && styles.metricsRowStacked]}>
            <View style={styles.metric}>
              <Text style={styles.metricValue}>
                {toDisplayDistance(summary.distanceMeters, paceUnit).toFixed(1)} {unitLabel}
              </Text>
              <Text style={styles.metricLabel}>Distance</Text>
            </View>
            <View style={styles.metric}>
              <Text style={styles.metricValue}>{formatSummaryDuration(summary.durationMs)}</Text>
              <Text style={styles.metricLabel}>Time</Text>
            </View>
            <View style={styles.metric}>
              <Text style={styles.metricValue}>{summary.workoutCount}</Text>
              <Text style={styles.metricLabel}>Workouts</Text>
            </View>
          </View>
          <HistoryVolumeChart buckets={buckets} />
        </>
      ) : (
        <Text style={styles.periodEmpty}>{periodEmptyLabel(period)}</Text>
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        extraData={`${period}-${paceUnit}`}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        stickySectionHeadersEnabled={false}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={7}
        ListHeaderComponent={summaryHeader}
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionTitle}>{section.title}</Text>
        )}
        renderItem={({ item }) => (
          <ReanimatedSwipeable
            ref={(ref) => {
              if (ref) swipeableRefs.current.set(item.id, ref);
              else swipeableRefs.current.delete(item.id);
            }}
            friction={2}
            rightThreshold={40}
            overshootRight={false}
            onSwipeableOpen={() => {
              if (openSwipeId.current && openSwipeId.current !== item.id) {
                closeSwipe(openSwipeId.current);
              }
              openSwipeId.current = item.id;
            }}
            onSwipeableClose={() => {
              if (openSwipeId.current === item.id) openSwipeId.current = null;
            }}
            renderRightActions={() => (
              <DeleteAction onPress={() => handleDelete(item)} />
            )}
            containerStyle={styles.swipeableContainer}
            childrenContainerStyle={styles.swipeableChild}
          >
            <HistoryActivityRow item={item} onPress={() => openActivity(item)} />
          </ReanimatedSwipeable>
        )}
      />

      <Modal
        visible={pickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPickerOpen(false)}
      >
        <Pressable style={styles.pickerBackdrop} onPress={() => setPickerOpen(false)}>
          <View style={styles.pickerCard}>
            {HISTORY_PERIODS.map((item) => {
              const selected = item.key === period;
              return (
                <TouchableOpacity
                  key={item.key}
                  style={styles.pickerRow}
                  onPress={() => changePeriod(item.key)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.pickerLabel, selected && styles.pickerLabelSelected]}>
                    {item.label}
                  </Text>
                  {selected ? <Ionicons name="checkmark" size={18} color={Colors.primary} /> : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    backgroundColor: Colors.background,
  },
  list: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.xxl * 2,
  },
  summary: {
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
  },
  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.md,
  },
  periodBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  periodLabel: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  viewStatsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  viewStatsText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.primary,
  },
  metricsRow: {
    flexDirection: 'row',
    marginBottom: Spacing.sm,
  },
  metricsRowStacked: {
    flexWrap: 'wrap',
    rowGap: Spacing.sm,
  },
  metric: {
    flex: 1,
  },
  metricValue: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  metricLabel: {
    fontSize: FontSize.xs,
    fontWeight: '600',
    color: Colors.textMuted,
    marginTop: 2,
  },
  periodEmpty: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    marginBottom: Spacing.sm,
  },
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 62,
    gap: 4,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
  },
  barTrack: {
    height: 44,
    width: '100%',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  bar: {
    width: '72%',
    borderRadius: 3,
    backgroundColor: Colors.surfaceLight,
    minHeight: 4,
  },
  barFilled: {
    backgroundColor: Colors.primary,
  },
  barLabel: {
    fontSize: 10,
    color: Colors.textMuted,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: FontSize.sm,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
  },
  swipeableContainer: {
    marginBottom: Spacing.sm,
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
    backgroundColor: Colors.card,
  },
  swipeableChild: {
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
  },
  deleteAction: {
    width: 80,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.danger,
    gap: 2,
  },
  deleteActionText: {
    fontSize: FontSize.xs,
    fontWeight: '700',
    color: Colors.white,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.card,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    gap: Spacing.sm,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: {
    flex: 1,
  },
  rowName: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  rowMeta: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    marginTop: 2,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
  },
  emptyTitle: {
    fontSize: FontSize.xl,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginTop: Spacing.md,
    marginBottom: Spacing.sm,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: FontSize.md,
    color: Colors.textMuted,
    textAlign: 'center',
  },
  emptyAction: {
    marginTop: Spacing.lg,
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.full,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.lg,
  },
  emptyActionText: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.black,
  },
  pickerBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
  },
  pickerCard: {
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.xs,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
  pickerLabel: {
    fontSize: FontSize.md,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  pickerLabelSelected: {
    color: Colors.primary,
  },
});
