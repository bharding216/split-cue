/**
 * Configure Workout screen — session-mode editor.
 *
 * Reuses WorkoutEditorForm but does NOT auto-save to the library.
 * Primary action: Start Workout (session-only, no library write).
 * Secondary: Save to My Workouts (new) or, for an existing saved workout,
 * update it / save as a new workout.
 *
 * Query params:
 *   - id: workout id (loaded from library or temp cache)
 *   - quickStart: QuickStartType — when present, produces a factory draft
 */

import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Stack, useGlobalSearchParams, useRouter, useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  WorkoutDefinition,
  generateId,
  withResolvedCategory,
} from '../../../src/workout/workoutTypes';
import { saveWorkout } from '../../../src/workout/workoutStorage';
import { setTempWorkout } from '../../../src/workout/tempWorkoutCache';
import { WorkoutEditorForm } from '../../../src/components/WorkoutEditorForm';
import { saveQuickStartDefault, fallbackQuickStartName } from '../../../src/workout/quickStartDefaults';
import { Colors, Spacing, FontSize, BorderRadius, MaxFontScale } from '../../../src/constants/theme';
import { track } from '../../../src/analytics/track';
import {
  markConfigEntered,
  markConfigAbandoned,
  configAbandonProps,
} from '../../../src/analytics/sessionJourney';
import { hapticSuccess, hapticTap, hapticWarning } from '../../../src/audio/haptics';
import { useConfigureSession } from '../../../src/workout/configureSession';

export default function ConfigureWorkoutScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const search = useGlobalSearchParams<{ id?: string; quickStart?: string }>();
  const {
    workout,
    original,
    meta,
    setMeta,
    setOriginal,
    latestRef,
    newRunnerRef,
    quickStart,
    heading,
    compactActions,
    setWorkout,
  } = useConfigureSession();
  const [startBtnHeight, setStartBtnHeight] = useState<number>();
  const startedRef = useRef(false);

  // Track when the user enters and exits the configure screen.
  useEffect(() => {
    markConfigEntered();
    return () => {
      if (!startedRef.current && markConfigAbandoned()) {
        track('workout_config_abandoned', configAbandonProps());
      }
    };
  }, []);

  // Snapshot the workout when it first loads so we can detect unsaved edits.
  // State (not a ref) so that post-save updates invalidate the memo below.
  const [initialSnapshot, setInitialSnapshot] = useState<string | null>(null);
  useEffect(() => {
    if (workout && initialSnapshot === null) {
      setInitialSnapshot(JSON.stringify(stripMeta(workout)));
    }
  }, [workout, initialSnapshot]);

  const hasUnsavedEdits = useMemo(() => {
    if (!workout || initialSnapshot === null) return false;
    return JSON.stringify(stripMeta(workout)) !== initialSnapshot;
  }, [workout, initialSnapshot]);

  // Guard against losing unsaved edits on back-swipe / hardware back.
  // `guardBypass` is flipped to true when the user intentionally navigates
  // away (starting a workout or confirming discard). The pending navigation
  // is deferred to a useEffect so the guard is already lowered by the time
  // the navigator fires `beforeRemove` again — avoiding an infinite loop.
  const [guardBypass, setGuardBypass] = useState(false);
  const pendingNavRef = useRef<(() => void) | null>(null);

  usePreventRemove(hasUnsavedEdits && !guardBypass, ({ data }) => {
    Alert.alert(
      'Discard changes?',
      'Your edits to this workout haven\u2019t been saved.',
      [
        { text: 'Keep editing', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => {
            pendingNavRef.current = () => navigation.dispatch(data.action);
            setGuardBypass(true);
          },
        },
      ],
    );
  });

  useEffect(() => {
    if (guardBypass && pendingNavRef.current) {
      const nav = pendingNavRef.current;
      pendingNavRef.current = null;
      nav();
    }
  }, [guardBypass]);

  const handleChange = useCallback((updated: WorkoutDefinition) => {
    setWorkout(updated);
  }, [setWorkout]);

  const openBlock = useCallback((blockId: string) => {
    router.push({
      pathname: '/workout/configure/block/[blockId]',
      params: {
        blockId,
        ...(search.id ? { id: search.id } : {}),
        ...(quickStart ? { quickStart: search.quickStart } : {}),
      },
    } as any);
  }, [router, search.id, search.quickStart]);

  const handleStartWorkout = useCallback(() => {
    const w = latestRef.current ?? workout;
    if (!w) return;
    const named =
      !w.name.trim() && meta.quickStartType
        ? { ...w, name: fallbackQuickStartName(meta.quickStartType) }
        : w;
    setTempWorkout(named, meta);
    if (meta.quickStartType) {
      saveQuickStartDefault(meta.quickStartType, w).catch(() => {});
    }
    startedRef.current = true;
    // Bypass the unsaved-edits guard — the edits ARE the run configuration.
    pendingNavRef.current = () => router.replace(`/workout/run/${named.id}?autoStart=1`);
    setGuardBypass(true);
  }, [workout, meta, router, latestRef]);

  const saveAsNew = useCallback(async (w: WorkoutDefinition, isCopy: boolean) => {
    const newId = generateId();
    const now = Date.now();
    await saveWorkout({ ...withResolvedCategory(w), id: newId, createdAt: now, updatedAt: now });
    track('workout_saved', { workout_id: newId, is_copy: isCopy, trigger: 'user', screen: 'configure' });
    setMeta((prev) => ({ ...prev, templateId: newId }));
    setOriginal({ ...w, id: newId });
  }, [setMeta, setOriginal]);

  const runSave = useCallback(async (save: () => Promise<void>) => {
    try {
      await save();
      hapticSuccess();
      // Refresh the snapshot so the unsaved-edits guard no longer fires.
      const current = latestRef.current ?? workout;
      if (current) setInitialSnapshot(JSON.stringify(stripMeta(current)));
    } catch {
      hapticWarning();
      Alert.alert('Save Failed', 'Your workout could not be saved. Please try again.');
      return;
    }
    // Saving is often where a new runner stops, so offer the run right away.
    if (!newRunnerRef.current) return;
    track('save_start_prompt_shown', { screen: 'configure' });
    Alert.alert('Saved to My Workouts', 'Want to head out and run it now?', [
      {
        text: 'Later',
        style: 'cancel',
        onPress: () => track('save_start_prompt_answered', { screen: 'configure', start: false }),
      },
      {
        text: 'Start Now',
        onPress: () => {
          track('save_start_prompt_answered', { screen: 'configure', start: true });
          handleStartWorkout();
        },
      },
    ]);
  }, [handleStartWorkout, newRunnerRef]);

  const handleSaveChanges = useCallback(() => {
    const raw = latestRef.current ?? workout;
    if (!raw) return;
    const w =
      !raw.name.trim() && meta.quickStartType
        ? { ...raw, name: fallbackQuickStartName(meta.quickStartType) }
        : raw;
    if (!w.name.trim()) {
      hapticWarning();
      Alert.alert('Name Required', 'Give your workout a name before saving.');
      return;
    }

    // If a fallback name was applied, sync it to the workout state so
    // isModified won't flag a name-only difference after the save.
    if (w !== raw) setWorkout(w);

    if (meta.templateId && original) {
      hapticTap();
      Alert.alert(
        'Save to My Workouts',
        `Update your saved "${original.name}" workout, or keep it as is and save these settings as a new workout?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: `Update "${original.name}"`,
            onPress: () =>
              runSave(async () => {
                await saveWorkout({ ...w, id: meta.templateId!, updatedAt: Date.now() });
                track('workout_saved', { workout_id: meta.templateId!, is_copy: false, trigger: 'user', screen: 'configure' });
                setOriginal(w);
              }),
          },
          {
            text: 'Save as New Workout',
            onPress: () => runSave(() => saveAsNew(w, true)),
          },
        ],
      );
    } else {
      // Quick Start or plan workout without a library original — save as new
      runSave(() => saveAsNew(w, false));
    }
  }, [workout, meta, original, runSave, saveAsNew, latestRef, setOriginal, setWorkout]);

  const handleResetToSaved = useCallback(() => {
    if (original) {
      setWorkout({ ...original });
    }
  }, [original, setWorkout]);

  const isModified = useMemo(() => {
    if (!original || !workout) return false;
    const w = latestRef.current ?? workout;
    return JSON.stringify(stripMeta(w)) !== JSON.stringify(stripMeta(original));
  }, [workout, original, latestRef]);

  const isSaved = !!meta.templateId && !!original && !isModified;

  if (!workout) {
    return (
      <>
        <Stack.Screen
          options={{
            title: heading,
            headerRight: quickStart ? () => null : undefined,
          }}
        />
        <View style={styles.centered}>
          <ActivityIndicator color={Colors.primary} size="large" />
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: heading,
          headerRight: quickStart
            ? () => null
            : () => (
                <TouchableOpacity
                  onPress={() => router.back()}
                  activeOpacity={0.8}
                  style={styles.doneButton}
                >
                  <Text style={styles.doneButtonText}>Done</Text>
                </TouchableOpacity>
              ),
        }}
      />
      <View style={styles.container}>
        <WorkoutEditorForm
          initial={workout}
          autoSave={false}
          isPlanWorkout={!!meta.planWorkoutId}
          onSave={handleChange}
          onCancel={() => router.back()}
          sessionMode
          onSessionChange={handleChange}
          hideName={!!quickStart}
          showSummary={!!quickStart}
          pushBlockEditor
          onOpenBlock={openBlock}
          syncInitial
        />

        {/* Sticky bottom actions */}
        <View style={styles.bottomBar}>
          {isModified && original && (
            <Text style={styles.modifiedText}>Modified for this run</Text>
          )}

          <View style={styles.actionRow}>
            <TouchableOpacity
              style={[styles.actionBtn, styles.startBtn]}
              onPress={handleStartWorkout}
              activeOpacity={0.8}
              onLayout={
                compactActions
                  ? (e) => {
                      const next = Math.round(e.nativeEvent.layout.height);
                      setStartBtnHeight((prev) => (prev === next ? prev : next));
                    }
                  : undefined
              }
            >
              <Ionicons name="play" size={18} color={Colors.black} />
              <Text
                style={[styles.actionBtnText, styles.startBtnText]}
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={MaxFontScale.display}
              >
                Start Workout
              </Text>
            </TouchableOpacity>

            {isSaved ? (
              <View
                style={[
                  styles.actionBtn,
                  styles.saveBtn,
                  styles.saveBtnSaved,
                  compactActions && styles.saveBtnCompact,
                  compactActions && startBtnHeight != null && { width: startBtnHeight },
                ]}
                accessible
                accessibilityLabel="Saved in My Workouts"
              >
                <Ionicons name="checkmark-circle" size={18} color={Colors.primary} />
                {!compactActions && (
                  <Text
                    style={[styles.actionBtnText, styles.saveBtnText]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={MaxFontScale.display}
                  >
                    Saved
                  </Text>
                )}
              </View>
            ) : (
              <TouchableOpacity
                style={[
                  styles.actionBtn,
                  styles.saveBtn,
                  compactActions && styles.saveBtnCompact,
                  compactActions && startBtnHeight != null && { width: startBtnHeight },
                ]}
                onPress={handleSaveChanges}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={
                  original ? 'Save changes to My Workouts' : 'Save to My Workouts'
                }
              >
                <Ionicons name="bookmark" size={18} color={Colors.primary} />
                {!compactActions && (
                  <Text
                    style={[styles.actionBtnText, styles.saveBtnText]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    maxFontSizeMultiplier={MaxFontScale.display}
                  >
                    {original ? 'Save Changes' : 'Save Workout'}
                  </Text>
                )}
              </TouchableOpacity>
            )}
          </View>

          {isModified && original && (
            <View style={styles.secondaryRow}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={handleResetToSaved}
                activeOpacity={0.7}
              >
                <Ionicons name="arrow-undo-outline" size={16} color={Colors.textSecondary} />
                <Text style={styles.secondaryBtnText}>Reset</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </>
  );
}

function stripMeta(w: WorkoutDefinition) {
  const { id, createdAt, updatedAt, ...rest } = w;
  return rest;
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
    backgroundColor: Colors.background,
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
  bottomBar: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xl,
    borderTopWidth: 1,
    borderTopColor: Colors.surfaceLight,
    backgroundColor: Colors.background,
  },
  modifiedText: {
    fontSize: FontSize.xs,
    color: Colors.warning,
    fontWeight: '600',
    fontStyle: 'italic',
    textAlign: 'center',
    marginBottom: Spacing.sm,
  },
  actionRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    borderWidth: 2,
    paddingVertical: Spacing.md - 2,
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs + 2,
  },
  actionBtnText: {
    flexShrink: 1,
    fontSize: FontSize.md,
    fontWeight: '800',
  },
  startBtn: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  startBtnText: {
    color: Colors.black,
  },
  saveBtn: {
    borderColor: Colors.primary,
  },
  saveBtnCompact: {
    flex: 0,
    flexGrow: 0,
    width: 52,
    paddingHorizontal: 0,
  },
  saveBtnSaved: {
    borderColor: Colors.surfaceLight,
    backgroundColor: Colors.surface,
  },
  saveBtnText: {
    color: Colors.primary,
  },
  secondaryRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: Spacing.xs,
  },
  secondaryBtn: {
    flexDirection: 'row',
    flexShrink: 1,
    alignItems: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
  },
  secondaryBtnText: {
    flexShrink: 1,
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
});
