/**
 * Workout Preview — read-only overview of a saved workout.
 *
 * Shows the workout name, total duration, structure summary, segment bars,
 * full structure breakdown, and primary actions (Start / Schedule).
 * The three-dot menu opens a native-style action sheet.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  WorkoutDefinition,
  flattenWorkout,
  totalWorkoutSeconds,
  workoutDurationDisplay,
  segmentToIntervalType,
  categorizeWorkout,
} from '../../../src/workout/workoutTypes';
import { resolveActivityType } from '../../../src/workout/activityType';
import {
  loadWorkouts,
  deleteWorkout,
  duplicateWorkout,
} from '../../../src/workout/workoutStorage';
import { WorkoutStructure } from '../../../src/components/WorkoutStructure';
import { WorkoutActionSheet, type WorkoutAction } from '../../../src/components/WorkoutActionMenu';
import { ScheduleWorkoutModal } from '../../../src/components/ScheduleWorkoutModal';
import { useShareSheet } from '../../../src/components/ShareSheet';
import { prepareWorkoutAudio } from '../../../src/audio/prepareVoice';
import { hapticTap } from '../../../src/audio/haptics';
import { useAuth } from '../../../src/contexts/AuthContext';
import { useTrainingPlan } from '../../../src/contexts/TrainingPlanContext';
import { scheduleCalendarWorkout } from '../../../src/workout/scheduleCalendarWorkout';
import type { RecurrenceRule } from '../../../src/workout/workoutRecurrence';
import { track } from '../../../src/analytics/track';
import { useUnits } from '../../../src/hooks/useUnits';
import { Colors, Spacing, FontSize, BorderRadius, intervalColor } from '../../../src/constants/theme';

function buildSubtitle(workout: WorkoutDefinition, unit: 'minPerMile' | 'minPerKm'): string {
  const totalSec = totalWorkoutSeconds(workout);
  const parts: string[] = [];

  if (totalSec > 0) {
    const mins = Math.round(totalSec / 60);
    parts.push(`${mins} min`);
  }

  const repeatBlocks = workout.blocks.filter(
    (b) => b.blockType === 'repeat' && b.repetitions > 1,
  );
  if (repeatBlocks.length === 1 && repeatBlocks[0].blockType === 'repeat') {
    const rg = repeatBlocks[0];
    const runSeg = rg.blocks.find(
      (b) => b.blockType === 'segment' && b.segmentType === 'run',
    );
    const recSeg = rg.blocks.find(
      (b) =>
        b.blockType === 'segment' &&
        (b.segmentType === 'recovery' || b.segmentType === 'rest'),
    );
    if (runSeg && runSeg.blockType === 'segment') {
      const target = runSeg.target;
      if (target.type === 'time' && target.durationSeconds) {
        const mins = Math.floor(target.durationSeconds / 60);
        const secs = target.durationSeconds % 60;
        const timeStr = secs > 0 ? `${mins}:${secs.toString().padStart(2, '0')}` : `${mins}:00`;
        parts.push(`${rg.repetitions} \u00d7 ${timeStr}`);
      }
    }
    if (recSeg && recSeg.blockType === 'segment') {
      const recTarget = recSeg.target;
      if (recTarget.type === 'time' && recTarget.durationSeconds) {
        const mins = Math.round(recTarget.durationSeconds / 60);
        parts.push(`${mins} min recovery`);
      }
    }
  }

  return parts.join(' \u00b7 ');
}

function SegmentBars({ workout }: { workout: WorkoutDefinition }) {
  const intervals = flattenWorkout(workout);
  if (intervals.length <= 1) return null;

  const visible = intervals.slice(0, 30);
  const totalDur = visible.reduce((s, i) => s + Math.max(i.durationSeconds, 1), 0);

  return (
    <View style={barStyles.row}>
      {visible.map((interval, i) => {
        const color = intervalColor(
          segmentToIntervalType(interval.segmentType, interval.intensity),
        );
        const fraction = Math.max(interval.durationSeconds, 1) / totalDur;
        return (
          <View
            key={i}
            style={[
              barStyles.bar,
              {
                backgroundColor: color,
                flex: fraction,
                minWidth: 6,
              },
            ]}
          />
        );
      })}
    </View>
  );
}

export default function WorkoutPreviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const unit = useUnits();
  const { user } = useAuth();
  const { ensurePlan, refresh: refreshPlan } = useTrainingPlan();
  const { openShare, shareSheet } = useShareSheet();

  const [workout, setWorkout] = useState<WorkoutDefinition | null>(null);
  const [loading, setLoading] = useState(true);
  const [menuVisible, setMenuVisible] = useState(false);
  const [scheduleVisible, setScheduleVisible] = useState(false);
  const previewTracked = useRef(false);

  useEffect(() => {
    loadWorkouts().then((all) => {
      const found = all.find((w) => w.id === id);
      setWorkout(found ?? null);
      setLoading(false);
    });
  }, [id]);

  useEffect(() => {
    if (workout?.blocks?.length) prepareWorkoutAudio(workout);
  }, [workout]);

  useEffect(() => {
    if (!workout || previewTracked.current) return;
    previewTracked.current = true;
    track('workout_previewed', {
      workout_id: workout.id,
      workout_category: categorizeWorkout(workout),
      activity_type: resolveActivityType(workout.activityType),
    });
  }, [workout]);

  const duration = useMemo(() => {
    if (!workout) return null;
    return workoutDurationDisplay(workout, unit);
  }, [workout, unit]);

  const subtitle = useMemo(() => {
    if (!workout) return '';
    return buildSubtitle(workout, unit);
  }, [workout, unit]);

  const handleStart = useCallback(() => {
    if (!workout) return;
    track('workout_start_tapped', { workout_id: workout.id, source: 'preview' });
    router.push(`/workout/ready/${workout.id}`);
  }, [workout, router]);

  const handleEdit = useCallback(() => {
    if (!workout) return;
    router.push(`/workout/${workout.id}` as any);
  }, [workout, router]);

  const handleSchedule = useCallback(() => {
    if (!workout) return;
    setScheduleVisible(true);
  }, [workout]);

  const handleScheduleToDate = useCallback(async (date: string, rule?: RecurrenceRule | null) => {
    if (!workout || !user) return;
    try {
      const activePlan = await ensurePlan();
      await scheduleCalendarWorkout({
        planId: activePlan.id,
        userId: user.id,
        planStartDate: activePlan.start_date,
        date,
        workout,
        rule,
        screen: 'preview',
      });
      await refreshPlan();
    } catch (err) {
      console.warn('Failed to schedule workout:', err);
    }
    setScheduleVisible(false);
  }, [workout, user, ensurePlan, refreshPlan]);

  const handleDuplicate = useCallback(async () => {
    if (!workout) return;
    const copy = await duplicateWorkout(workout.id);
    if (!copy) return;
    hapticTap();
    track('workout_duplicated', { source_workout_id: workout.id, new_workout_id: copy.id });
    router.back();
  }, [workout, router]);

  const handleDelete = useCallback(async () => {
    if (!workout) return;
    track('workout_deleted', { workout_id: workout.id });
    await deleteWorkout(workout.id);
    router.back();
  }, [workout, router]);

  const handleAction = useCallback(
    (action: WorkoutAction, _w: WorkoutDefinition) => {
      if (!workout) return;
      switch (action) {
        case 'start':
          handleStart();
          break;
        case 'edit':
          handleEdit();
          break;
        case 'schedule':
          handleSchedule();
          break;
        case 'duplicate':
          handleDuplicate();
          break;
        case 'share':
          openShare({ kind: 'structure', workout, workoutName: workout.name, surface: 'preview' });
          break;
        case 'delete':
          handleDelete();
          break;
      }
    },
    [workout, handleStart, handleEdit, handleSchedule, handleDuplicate, handleDelete, openShare],
  );

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Workout Preview' }} />
        <View style={styles.centered}>
          <ActivityIndicator color={Colors.primary} size="large" />
        </View>
      </>
    );
  }

  if (!workout) {
    return (
      <>
        <Stack.Screen options={{ title: 'Workout Preview' }} />
        <View style={styles.centered}>
          <Ionicons name="alert-circle-outline" size={48} color={Colors.textMuted} />
          <Text style={styles.emptyTitle}>Workout not found</Text>
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Workout Preview',
          headerBackTitle: 'Activity',
          headerRight: () => (
            <TouchableOpacity
              onPress={() => setMenuVisible(true)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="More options"
            >
              <Ionicons name="ellipsis-horizontal" size={24} color={Colors.textPrimary} />
            </TouchableOpacity>
          ),
        }}
      />
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Workout name */}
        <Text style={styles.workoutName}>{workout.name}</Text>

        {/* Duration block */}
        {duration && (
          <View style={styles.durationBlock}>
            <Text style={styles.durationLabel}>{duration.label}</Text>
            <Text style={styles.durationValue}>{duration.value}</Text>
            {subtitle ? (
              <Text style={styles.durationSubtitle}>{subtitle}</Text>
            ) : null}
          </View>
        )}

        {/* Segment bars */}
        <SegmentBars workout={workout} />

        {/* Structure section */}
        <View style={styles.structureHeader}>
          <Text style={styles.structureTitle}>Workout structure</Text>
          <TouchableOpacity onPress={handleEdit} activeOpacity={0.7}>
            <Text style={styles.editLink}>Edit</Text>
          </TouchableOpacity>
        </View>

        <WorkoutStructure workout={workout} />

        {/* Action buttons */}
        <View style={styles.actions}>
          <TouchableOpacity
            style={styles.startBtn}
            onPress={handleStart}
            activeOpacity={0.8}
          >
            <Ionicons name="timer-outline" size={18} color={Colors.black} />
            <Text style={styles.startBtnText}>Start Workout</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.scheduleBtn}
            onPress={handleSchedule}
            activeOpacity={0.7}
          >
            <Ionicons name="calendar-outline" size={18} color={Colors.textPrimary} />
            <Text style={styles.scheduleBtnText}>Schedule Workout</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Action sheet */}
      <WorkoutActionSheet
        workout={workout}
        visible={menuVisible}
        onAction={handleAction}
        onClose={() => setMenuVisible(false)}
      />

      {/* Schedule modal */}
      <ScheduleWorkoutModal
        visible={scheduleVisible}
        workoutName={workout.name}
        onSchedule={handleScheduleToDate}
        onClose={() => setScheduleVisible(false)}
      />

      {shareSheet}
    </>
  );
}

const barStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 3,
    marginTop: Spacing.lg,
    marginBottom: Spacing.xl,
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  bar: {
    height: 8,
    borderRadius: 4,
  },
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl * 2,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
    gap: Spacing.md,
  },
  emptyTitle: {
    fontSize: FontSize.lg,
    fontWeight: '700',
    color: Colors.textPrimary,
  },

  workoutName: {
    fontSize: FontSize.xxl,
    fontWeight: '800',
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },

  durationBlock: {
    alignItems: 'center',
    marginBottom: Spacing.xs,
  },
  durationLabel: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginBottom: Spacing.xs,
  },
  durationValue: {
    fontSize: FontSize.xxl,
    fontWeight: '800',
    color: Colors.primary,
    fontVariant: ['tabular-nums'],
  },
  durationSubtitle: {
    fontSize: FontSize.sm,
    color: Colors.textMuted,
    marginTop: Spacing.xs,
  },

  structureHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  structureTitle: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  editLink: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.accent,
  },

  actions: {
    gap: Spacing.sm,
    marginTop: Spacing.md,
  },
  startBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.md + 2,
    gap: Spacing.sm,
  },
  startBtnText: {
    color: Colors.black,
    fontSize: FontSize.md,
    fontWeight: '800',
  },
  scheduleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: BorderRadius.lg,
    paddingVertical: Spacing.md + 2,
    gap: Spacing.sm,
    borderWidth: 1.5,
    borderColor: Colors.surfaceLight,
  },
  scheduleBtnText: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
});
