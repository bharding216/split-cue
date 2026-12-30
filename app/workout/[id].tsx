/**
 * Workout editor — edit an existing workout.
 * Shared component with the "new" screen via WorkoutEditorForm.
 */

import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, StyleSheet, Alert } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShareSheet } from '../../src/components/ShareSheet';
import { WorkoutDefinition, generateId, withResolvedCategory } from '../../src/workout/workoutTypes';
import { loadWorkouts, saveWorkout } from '../../src/workout/workoutStorage';
import { withEditedAttribution } from '../../src/sharing/shareWorkout';
import { getTempWorkout, getTempWorkoutMeta, clearTempWorkout } from '../../src/workout/tempWorkoutCache';
import { WorkoutEditorForm } from '../../src/components/WorkoutEditorForm';
import { VoiceEditSheet } from '../../src/components/VoiceEditSheet';
import { applyPlanModifications, type PlanModification } from '../../src/ai/planService';
import { scheduleCalendarWorkout } from '../../src/workout/scheduleCalendarWorkout';
import { isRecurringOccurrenceId, type RecurrenceRule } from '../../src/workout/workoutRecurrence';
import { RecurringScopeSheet, type RecurringScope } from '../../src/components/RecurringScopeSheet';
import { ScheduleWorkoutModal } from '../../src/components/ScheduleWorkoutModal';
import { hasMeaningfulConfigurationChange } from '../../src/workout/configurePersistence';
import { useTrainingPlan } from '../../src/contexts/TrainingPlanContext';
import { useAuth } from '../../src/contexts/AuthContext';
import { Colors, Spacing, FontSize, BorderRadius } from '../../src/constants/theme';
import { track } from '../../src/analytics/track';

function tomorrowDateKey(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function EditWorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const { plans, planWorkouts, refresh, ensurePlan, updateWorkoutData, updateRecurringSeries } = useTrainingPlan();
  const [editScopeVisible, setEditScopeVisible] = useState(false);
  const pendingSaveRef = useRef<WorkoutDefinition | null>(null);
  const [workout, setWorkout] = useState<WorkoutDefinition | null>(null);
  const [fromPlan, setFromPlan] = useState(false);
  const [planWorkoutId, setPlanWorkoutId] = useState<string | undefined>();
  const [aiEditOpen, setAiEditOpen] = useState(false);
  const [calendarPickerOpen, setCalendarPickerOpen] = useState(false);
  const [calendarDate, setCalendarDate] = useState(tomorrowDateKey());
  const planWorkout = planWorkoutId ? planWorkouts.find((w) => w.id === planWorkoutId) : undefined;
  const ownerPlan = planWorkout ? plans.find((p) => p.id === planWorkout.plan_id) : undefined;
  const canAiEdit = !!user && !!planWorkout && !!ownerPlan && planWorkout.status === 'planned';
  /** The latest autosaved version, so sharing picks up edits. */
  const latest = useRef<WorkoutDefinition | null>(null);
  const permanentlyEditedTracked = useRef(false);
  const { openShare, shareSheet } = useShareSheet();

  useEffect(() => {
    const cached = getTempWorkout(id!);
    if (cached) {
      setPlanWorkoutId(getTempWorkoutMeta(id!)?.planWorkoutId);
      clearTempWorkout(id!);
      setWorkout(cached);
      setFromPlan(true);
    } else {
      loadWorkouts().then((all) => {
        const found = all.find((w) => w.id === id);
        if (found) setWorkout(found);
      });
    }
  }, [id]);

  const handleAddToCalendar = async (date: string, rule?: RecurrenceRule | null) => {
    if (!user) {
      Alert.alert('Sign in required', 'Sign in to add workouts to your training calendar.');
      return;
    }
    const current = latest.current ?? workout;
    if (!current) return;
    try {
      const activePlan = await ensurePlan();
      const added = await scheduleCalendarWorkout({
        planId: activePlan.id,
        userId: user.id,
        planStartDate: activePlan.start_date,
        date,
        workout: current,
        rule,
        screen: 'editor',
      });
      track('workout_added_to_plan', {
        workout_id: current.id,
        workout_name: current.name,
        date: added.date,
        source: 'editor',
      });
      await refresh();
      setCalendarPickerOpen(false);
    } catch (e) {
      Alert.alert('Couldn\u2019t schedule', e instanceof Error ? e.message : 'Could not add workout to calendar.');
    }
  };

  const savePlanWorkout = async (updated: WorkoutDefinition, scope: RecurringScope) => {
    if (!planWorkoutId) return;
    const result = await updateWorkoutData(planWorkoutId, updated, scope);
    if (result.unmappedCount > 0 && scope === 'future') {
      const drop = await new Promise<boolean>((resolve) => {
        Alert.alert(
          'Some workouts no longer match',
          'A few individually changed workouts no longer fit this schedule. Continue and remove those changes?',
          [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Continue', onPress: () => resolve(true) },
          ],
        );
      });
      if (!drop) return;
      await updateRecurringSeries(planWorkoutId, { workout: updated }, true);
    }
    if (isRecurringOccurrenceId(planWorkoutId)) {
      track('recurring_workout_edited', { edit_scope: scope });
    }
    router.back();
  };

  if (!workout) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={Colors.primary} size="large" />
      </View>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={styles.headerActions}>
              {!fromPlan && (
                <TouchableOpacity
                  onPress={() => {
                    setCalendarDate(tomorrowDateKey());
                    setCalendarPickerOpen(true);
                  }}
                  hitSlop={8}
                  style={styles.shareButton}
                  accessibilityRole="button"
                  accessibilityLabel="Add to training calendar"
                >
                  <Ionicons name="calendar-outline" size={22} color={Colors.textPrimary} />
                </TouchableOpacity>
              )}
              {!fromPlan && (
                <TouchableOpacity
                  onPress={() => {
                    const current = latest.current ?? workout;
                    openShare({ kind: 'structure', workout: current, workoutName: current.name, surface: 'editor' });
                  }}
                  hitSlop={8}
                  style={styles.shareButton}
                  accessibilityRole="button"
                  accessibilityLabel={`Share ${workout.name}`}
                >
                  <Ionicons name="share-outline" size={22} color={Colors.textPrimary} />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={() => router.back()}
                activeOpacity={0.8}
                style={styles.doneButton}
              >
                <Text style={styles.doneButtonText}>Done</Text>
              </TouchableOpacity>
            </View>
          ),
        }}
      />
      <WorkoutEditorForm
        initial={workout}
        autoSave={!fromPlan}
        isPlanWorkout={fromPlan}
        onAiEdit={canAiEdit ? () => setAiEditOpen(true) : undefined}
        onSave={async (updated) => {
          if (planWorkoutId) {
            try {
              if (isRecurringOccurrenceId(planWorkoutId) && hasMeaningfulConfigurationChange(updated, workout)) {
                pendingSaveRef.current = updated;
                setEditScopeVisible(true);
                return;
              }
              await savePlanWorkout(updated, 'single');
            } catch (e) {
              Alert.alert('Save Failed', e instanceof Error ? e.message : 'Could not update this workout.');
              return;
            }
            return;
          }
          const attributed = withEditedAttribution(workout, updated);
          latest.current = attributed;
          await saveWorkout({ ...attributed, updatedAt: Date.now() });
          track('workout_saved', {
            workout_id: updated.id,
            workout_name: updated.name,
            is_copy: false,
            trigger: 'user',
            screen: 'editor',
          });
          if (!permanentlyEditedTracked.current) {
            permanentlyEditedTracked.current = true;
            track('workout_permanently_edited', {
              workout_id: updated.id,
              workout_name: updated.name,
              is_favorite: !!updated.isFavorite,
            });
          }
          if (fromPlan) router.back();
        }}
        onSaveAsNew={async (updated) => {
          const now = Date.now();
          const newId = generateId();
          const name = planWorkoutId
            ? updated.name
            : updated.name.replace(/\s*\(copy\)$/i, '') + ' (Copy)';
          await saveWorkout({
            ...withResolvedCategory(withEditedAttribution(workout, updated)),
            id: newId,
            name,
            createdAt: now,
            updatedAt: now,
          });
          track('workout_saved', {
            workout_id: newId,
            workout_name: updated.name,
            is_copy: true,
            trigger: 'user',
            screen: 'editor',
          });
          if (planWorkoutId) {
            Alert.alert('Saved to My Workouts', `"${name}" was added to My Workouts.`);
            return;
          }
          router.back();
        }}
        onCancel={() => router.back()}
      />
      {/* Mounted only while open so the native recorder isn't created with the editor */}
      {aiEditOpen && planWorkout && ownerPlan && (
        <VoiceEditSheet
          visible
          workout={planWorkout}
          plan={ownerPlan}
          planWorkouts={planWorkouts.filter((w) => w.plan_id === ownerPlan.id)}
          onApply={async (modifications: PlanModification[]) => {
            await applyPlanModifications(ownerPlan.id, modifications);
            setAiEditOpen(false);
            await refresh();
            router.back();
          }}
          onClose={() => setAiEditOpen(false)}
        />
      )}
      {shareSheet}

      <ScheduleWorkoutModal
        visible={calendarPickerOpen}
        workoutName={workout.name}
        initialDate={calendarDate}
        title="Schedule workout"
        confirmLabel="Schedule"
        onSchedule={handleAddToCalendar}
        onClose={() => setCalendarPickerOpen(false)}
      />
      <RecurringScopeSheet
        visible={editScopeVisible}
        title="Edit Recurring Workout"
        message="How would you like to apply these changes?"
        futureLabel="This and all future workouts"
        onSelect={async (scope) => {
          const updated = pendingSaveRef.current;
          pendingSaveRef.current = null;
          setEditScopeVisible(false);
          if (!updated) return;
          try {
            await savePlanWorkout(updated, scope);
          } catch (e) {
            Alert.alert('Save Failed', e instanceof Error ? e.message : 'Could not update this workout.');
          }
        }}
        onClose={() => {
          pendingSaveRef.current = null;
          setEditScopeVisible(false);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Colors.background,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  shareButton: {
    padding: Spacing.xs,
  },
  doneButton: {
    paddingVertical: Spacing.xs + 2,
    paddingHorizontal: Spacing.sm,
  },
  doneButtonText: {
    color: Colors.black,
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  // Add to Calendar modal
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  modalSheet: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: BorderRadius.xl,
    borderTopRightRadius: BorderRadius.xl,
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xxl,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
  },
  modalHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.textMuted,
    alignSelf: 'center',
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: Spacing.sm,
  },
  modalTitle: {
    fontSize: FontSize.xl,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  modalSubtitle: {
    fontSize: FontSize.sm,
    color: Colors.textSecondary,
    marginBottom: Spacing.md,
  },
  datePickerWrapper: {
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  addToCalendarBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    paddingVertical: Spacing.md,
    borderRadius: BorderRadius.lg,
    gap: Spacing.sm,
  },
  addToCalendarBtnText: {
    color: Colors.black,
    fontSize: FontSize.md,
    fontWeight: '800',
  },
});
