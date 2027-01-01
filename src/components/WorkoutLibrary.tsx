/**
 * My Workouts — reusable configurations sorted by recency.
 * Shown on the Activity My workouts tab.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { FlatList } from 'react-native-gesture-handler';
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { WorkoutDefinition, generateId } from '../workout/workoutTypes';
import {
  loadHistory,
  loadWorkouts,
  deleteWorkout,
  duplicateWorkout,
  onHistorySaved,
  onWorkoutsSaved,
  togglePin,
} from '../workout/workoutStorage';
import { WorkoutActionSheet, type WorkoutAction } from './WorkoutActionMenu';
import { ScheduleWorkoutModal } from './ScheduleWorkoutModal';
import { useShareSheet } from './ShareSheet';
import { useTrainingPlan } from '../contexts/TrainingPlanContext';
import { scheduleCalendarWorkout } from '../workout/scheduleCalendarWorkout';
import type { RecurrenceRule } from '../workout/workoutRecurrence';
import { requestCalendarDate } from '../navigation/calendarFocus';
import { activityCalendarHref } from '../navigation/activityRoutes';
import {
  applyResolvedLastUsed,
  filterLibraryWorkouts,
  sortWorkoutsByRecency,
  type LibraryFilter,
} from '../workout/libraryRecency';
import { setTempWorkout } from '../workout/tempWorkoutCache';
import { LibraryWorkoutCard } from './LibraryWorkoutCard';
import { useAuth } from '../contexts/AuthContext';
import { onSyncStatusChange } from '../sync/cloudSync';
import { track } from '../analytics/track';
import {
  markMyWorkoutsOpened,
  markMyWorkoutsWorkoutSelected,
} from '../analytics/myWorkoutsTracking';
import { hapticTap } from '../audio/haptics';
import { Colors, Spacing, FontSize, BorderRadius } from '../constants/theme';

function DeleteAction({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={onPress}
      style={styles.deleteAction}
      accessibilityRole="button"
      accessibilityLabel="Delete workout"
    >
      <Ionicons name="trash-outline" size={22} color={Colors.white} />
      <Text style={styles.deleteActionText}>Delete</Text>
    </TouchableOpacity>
  );
}

export function WorkoutLibrary() {
  const router = useRouter();
  const { user } = useAuth();
  const { ensurePlan, refresh: refreshPlan } = useTrainingPlan();
  const { openShare, shareSheet } = useShareSheet();
  const params = useLocalSearchParams<{ filter?: string }>();

  const [workouts, setWorkouts] = useState<WorkoutDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const filter: LibraryFilter = pinnedOnly ? 'pinned' : 'all';
  const [menuWorkout, setMenuWorkout] = useState<WorkoutDefinition | null>(null);
  const [scheduleWorkout, setScheduleWorkout] = useState<WorkoutDefinition | null>(null);
  const filterRef = useRef(filter);
  filterRef.current = filter;
  const swipeableRefs = useRef<Map<string, SwipeableMethods>>(new Map());
  const openSwipeId = useRef<string | null>(null);

  const closeSwipe = useCallback((id: string) => {
    swipeableRefs.current.get(id)?.close();
    if (openSwipeId.current === id) openSwipeId.current = null;
  }, []);

  const closeOpenSwipe = useCallback(() => {
    if (!openSwipeId.current) return false;
    closeSwipe(openSwipeId.current);
    return true;
  }, [closeSwipe]);

  useEffect(() => {
    if (params.filter !== 'pinned' && params.filter !== 'all') return;
    setPinnedOnly(params.filter === 'pinned');
    router.setParams({ filter: undefined });
  }, [params.filter, router]);

  const reload = useCallback(async () => {
    const [data, history] = await Promise.all([loadWorkouts(), loadHistory()]);
    setWorkouts(applyResolvedLastUsed(data, history));
    setLoading(false);
    return data;
  }, []);

  useFocusEffect(
    useCallback(() => {
      markMyWorkoutsOpened();
      reload().then((data) => {
        track('my_workouts_viewed', {
          filter: filterRef.current,
          workout_count: data.length,
          pinned_count: data.filter((workout) => workout.isFavorite).length,
        });
      });
    }, [user?.id, reload]),
  );

  useEffect(() => {
    return onSyncStatusChange((status) => {
      if (status === 'success') reload();
    });
  }, [reload]);

  useEffect(() => {
    return onWorkoutsSaved(() => {
      reload();
    });
  }, [reload]);

  useEffect(() => {
    return onHistorySaved(() => {
      reload();
    });
  }, [reload]);

  const displayedWorkouts = useMemo(() => {
    return sortWorkoutsByRecency(filterLibraryWorkouts(workouts, filter));
  }, [workouts, filter]);

  const togglePinnedOnly = useCallback(() => {
    hapticTap();
    closeOpenSwipe();
    setPinnedOnly((prev) => {
      const next = !prev;
      track('my_workouts_filter_changed', { filter: next ? 'pinned' : 'all' });
      return next;
    });
  }, [closeOpenSwipe]);

  const handleTogglePin = useCallback(async (id: string) => {
    hapticTap();
    if (openSwipeId.current) {
      closeSwipe(openSwipeId.current);
    }
    const next = await togglePin(id);
    track('workout_favorite_toggled', { workout_id: id, is_favorite: next });
    const now = Date.now();
    setWorkouts((prev) =>
      prev.map((workout) =>
        workout.id === id
          ? { ...workout, isFavorite: next, pinnedAt: next ? now : undefined, updatedAt: now }
          : workout,
      ),
    );
  }, [closeSwipe]);

  const openConfigure = useCallback(
    (workout: WorkoutDefinition) => {
      const draft = { ...workout, id: generateId(), updatedAt: Date.now() };
      setTempWorkout(draft, {
        source: 'saved_template',
        templateId: workout.id,
        templateCreatedAt: workout.createdAt,
      });
      router.push({ pathname: '/workout/configure' as any, params: { id: draft.id } });
    },
    [router],
  );

  const handleCardPress = useCallback(
    (workout: WorkoutDefinition) => {
      if (closeOpenSwipe()) return;
      hapticTap();
      markMyWorkoutsWorkoutSelected();
      track('my_workouts_workout_selected', {
        workout_id: workout.id,
        filter,
        is_pinned: !!workout.isFavorite,
        reused: !!workout.lastUsedAt,
      });
      openConfigure(workout);
    },
    [closeOpenSwipe, filter, openConfigure],
  );

  const confirmDelete = useCallback((workout: WorkoutDefinition) => {
    Alert.alert(
      'Delete workout',
      `Delete \u201c${workout.name}\u201d? This can\u2019t be undone.`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
          onPress: () => closeSwipe(workout.id),
        },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            track('workout_deleted', { workout_id: workout.id });
            await deleteWorkout(workout.id);
            closeSwipe(workout.id);
            await reload();
          },
        },
      ],
      { cancelable: true, onDismiss: () => closeSwipe(workout.id) },
    );
  }, [closeSwipe, reload]);

  const openNewRun = useCallback(() => {
    hapticTap();
    track('my_workouts_new_run_tapped');
    router.push('/(run)/templates' as any);
  }, [router]);

  const handleMenuAction = useCallback(
    async (action: WorkoutAction, workout: WorkoutDefinition) => {
      switch (action) {
        case 'start': {
          hapticTap();
          const draft = { ...workout, id: generateId(), updatedAt: Date.now() };
          setTempWorkout(draft, {
            source: 'saved_template',
            templateId: workout.id,
            templateCreatedAt: workout.createdAt,
          });
          router.push(`/workout/ready/${draft.id}` as any);
          break;
        }
        case 'edit':
          hapticTap();
          openConfigure(workout);
          break;
        case 'schedule':
          hapticTap();
          setScheduleWorkout(workout);
          break;
        case 'duplicate': {
          const copy = await duplicateWorkout(workout.id);
          if (!copy) return;
          hapticTap();
          track('workout_duplicated', { source_workout_id: workout.id, new_workout_id: copy.id });
          await reload();
          break;
        }
        case 'share':
          openShare({ kind: 'structure', workout, workoutName: workout.name, surface: 'library' });
          break;
        case 'delete':
          track('workout_deleted', { workout_id: workout.id });
          await deleteWorkout(workout.id);
          await reload();
          break;
      }
    },
    [openConfigure, openShare, reload, router],
  );

  const handleScheduleToDate = useCallback(async (date: string, rule?: RecurrenceRule | null) => {
    if (!scheduleWorkout) return;
    if (!user) {
      setScheduleWorkout(null);
      Alert.alert('Sign in required', 'Sign in to add workouts to your training calendar.');
      return;
    }
    try {
      const activePlan = await ensurePlan();
      const added = await scheduleCalendarWorkout({
        planId: activePlan.id,
        userId: user.id,
        planStartDate: activePlan.start_date,
        date,
        workout: scheduleWorkout,
        rule,
        screen: 'my_workouts',
      });
      await refreshPlan();
      requestCalendarDate(added.date, added.id, 'home');
      router.navigate(activityCalendarHref({ date: added.date }) as any);
    } catch {
      Alert.alert('Couldn\u2019t schedule', 'This workout could not be scheduled. Try again.');
    }
    setScheduleWorkout(null);
  }, [scheduleWorkout, user, ensurePlan, refreshPlan, router]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={Colors.primary} size="large" />
      </View>
    );
  }

  const showFilters = workouts.length > 0;

  return (
    <View style={styles.container}>
      {showFilters && (
        <View style={styles.filterRow}>
          <TouchableOpacity
            style={[styles.filterChip, pinnedOnly && styles.filterChipActive]}
            onPress={togglePinnedOnly}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ selected: pinnedOnly }}
            accessibilityLabel="Pinned"
          >
            <MaterialCommunityIcons
              name={pinnedOnly ? 'pin' : 'pin-outline'}
              size={14}
              color={pinnedOnly ? Colors.primary : Colors.textMuted}
            />
            <Text style={[styles.filterChipText, pinnedOnly && styles.filterChipTextActive]}>
              Pinned
            </Text>
          </TouchableOpacity>
        </View>
      )}

      <FlatList
        data={displayedWorkouts}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyBlock}>
            {pinnedOnly && workouts.length > 0 ? (
              <>
                <MaterialCommunityIcons name="pin-outline" size={48} color={Colors.textMuted} />
                <Text style={styles.emptyText}>
                  Pin your go-to workouts to keep them within easy reach.
                </Text>
                <TouchableOpacity
                  style={styles.emptyAction}
                  onPress={togglePinnedOnly}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                >
                  <Text style={styles.emptyActionText}>See all workouts</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Ionicons name="musical-notes-outline" size={48} color={Colors.textMuted} />
                <Text style={styles.emptyText}>
                  Your workouts will appear here automatically as you create and run them.
                </Text>
                <TouchableOpacity
                  style={styles.emptyAction}
                  onPress={openNewRun}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                >
                  <Text style={styles.emptyActionText}>New run</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        }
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
              <DeleteAction onPress={() => confirmDelete(item)} />
            )}
            containerStyle={styles.swipeableContainer}
            childrenContainerStyle={styles.swipeableChild}
          >
            <LibraryWorkoutCard
              workout={item}
              onPress={() => handleCardPress(item)}
              onTogglePin={() => handleTogglePin(item.id)}
              onOverflow={() => {
                if (openSwipeId.current) closeSwipe(openSwipeId.current);
                hapticTap();
                setMenuWorkout(item);
              }}
            />
          </ReanimatedSwipeable>
        )}
      />
      <WorkoutActionSheet
        workout={menuWorkout}
        visible={!!menuWorkout}
        onAction={(action, workout) => {
          setMenuWorkout(null);
          handleMenuAction(action, workout);
        }}
        onClose={() => setMenuWorkout(null)}
      />
      <ScheduleWorkoutModal
        visible={!!scheduleWorkout}
        workoutName={scheduleWorkout?.name ?? ''}
        onSchedule={handleScheduleToDate}
        onClose={() => setScheduleWorkout(null)}
      />
      {shareSheet}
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
    backgroundColor: Colors.background,
  },
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    gap: Spacing.sm,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs + 2,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
    backgroundColor: Colors.surface,
  },
  filterChipActive: {
    backgroundColor: Colors.primary + '22',
    borderColor: Colors.primary,
  },
  filterChipText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  filterChipTextActive: {
    color: Colors.primary,
  },
  list: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xxl * 2,
    flexGrow: 1,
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
  emptyBlock: {
    alignItems: 'center',
    marginTop: Spacing.xxl,
    marginBottom: Spacing.lg,
    paddingHorizontal: Spacing.xl,
  },
  emptyText: {
    fontSize: FontSize.md,
    color: Colors.textMuted,
    textAlign: 'center',
    marginTop: Spacing.md,
  },
  emptyAction: {
    marginTop: Spacing.lg,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.lg,
    borderRadius: BorderRadius.lg,
    backgroundColor: Colors.primary,
  },
  emptyActionText: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.black,
  },
});
