/**
 * Workouts hub — playlist-style library with animated Library ↔ Calendar toggle.
 *
 * Both panels are rendered side by side and swiped into view with Reanimated.
 * Library slides out left when Calendar activates; Calendar slides out right
 * when Library activates.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  LayoutAnimation,
  Platform,
  TextInput,
  UIManager,
  useWindowDimensions,
} from 'react-native';
import { FlatList } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { WorkoutDefinition } from '../../../src/workout/workoutTypes';
import {
  loadWorkouts,
  deleteWorkout,
  togglePin,
  duplicateWorkout,
  markWorkoutUsed,
} from '../../../src/workout/workoutStorage';
import { LibraryWorkoutCard } from '../../../src/components/LibraryWorkoutCard';
import { WorkoutActionMenu, type WorkoutAction } from '../../../src/components/WorkoutActionMenu';
import { ScheduleWorkoutModal } from '../../../src/components/ScheduleWorkoutModal';
import { CalendarPanel } from '../../../src/components/CalendarPanel';
import { useShareSheet } from '../../../src/components/ShareSheet';
import { hapticTap } from '../../../src/audio/haptics';
import { useAuth } from '../../../src/contexts/AuthContext';
import { useTrainingPlan } from '../../../src/contexts/TrainingPlanContext';
import { onSyncStatusChange } from '../../../src/sync/cloudSync';
import { addWorkoutToCalendar } from '../../../src/ai/planService';
import { track } from '../../../src/analytics/track';
import { trackViewChanged } from '../../../src/analytics/tabTracking';
import { Colors, Spacing, FontSize, BorderRadius } from '../../../src/constants/theme';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type ActiveView = 'library' | 'calendar';
type FilterTab = 'all' | 'pinned';
type SortMode = 'recent' | 'created';

const SORT_LABELS: Record<SortMode, string> = {
  recent: 'Recently used',
  created: 'Date created',
};

const SLIDE_TIMING = { duration: 280, easing: Easing.out(Easing.cubic) };

function matchesSearch(workout: WorkoutDefinition, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return workout.name.toLowerCase().includes(q);
}

function sortWorkouts(workouts: WorkoutDefinition[], mode: SortMode): WorkoutDefinition[] {
  const sorted = [...workouts];
  switch (mode) {
    case 'recent':
      sorted.sort((a, b) => (b.lastUsedAt ?? b.updatedAt) - (a.lastUsedAt ?? a.updatedAt));
      break;
    case 'created':
      sorted.sort((a, b) => b.createdAt - a.createdAt);
      break;
  }
  return sorted;
}

export default function WorkoutsHubScreen() {
  const router = useRouter();
  const { width: screenWidth } = useWindowDimensions();
  const { user } = useAuth();
  const { ensurePlan, refresh: refreshPlan } = useTrainingPlan();
  const { openShare, shareSheet } = useShareSheet();

  // ── View toggle ──
  const [activeView, setActiveView] = useState<ActiveView>('library');
  const slideX = useSharedValue(0);

  const switchTo = useCallback(
    (view: ActiveView) => {
      setActiveView(view);
      slideX.value = withTiming(view === 'library' ? 0 : -screenWidth, SLIDE_TIMING);
      track('workouts_view_switched', { view });
      trackViewChanged(view);
    },
    [slideX, screenWidth],
  );

  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: slideX.value }],
  }));

  // Handle deep links with view=calendar
  const params = useLocalSearchParams<{ view?: string }>();
  useEffect(() => {
    if (params.view === 'calendar' && activeView !== 'calendar') {
      switchTo('calendar');
      router.setParams({ view: undefined });
    }
  }, [params.view]);

  // ── Library state ──
  const [workouts, setWorkouts] = useState<WorkoutDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [sort, setSort] = useState<SortMode>('recent');
  const [search, setSearch] = useState('');
  const [menuWorkout, setMenuWorkout] = useState<WorkoutDefinition | null>(null);
  const [scheduleWorkout, setScheduleWorkout] = useState<WorkoutDefinition | null>(null);
  const searchRef = useRef<TextInput>(null);

  const reload = useCallback(async () => {
    const data = await loadWorkouts();
    setWorkouts(data);
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      reload();
    }, [user?.id, reload]),
  );

  useEffect(() => {
    return onSyncStatusChange((status) => {
      if (status === 'success') reload();
    });
  }, [reload]);

  const displayedWorkouts = useMemo(() => {
    let list = workouts;
    if (filter === 'pinned') {
      list = list.filter((w) => w.isFavorite);
    }
    if (search.trim()) {
      list = list.filter((w) => matchesSearch(w, search));
    }
    return sortWorkouts(list, sort);
  }, [workouts, filter, sort, search]);

  // ── Library handlers ──

  const handleTogglePin = useCallback(async (id: string) => {
    hapticTap();
    const next = await togglePin(id);
    track('workout_favorite_toggled', { workout_id: id, is_favorite: next });
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setWorkouts((prev) =>
      prev.map((w) => (w.id === id ? { ...w, isFavorite: next, updatedAt: Date.now() } : w)),
    );
  }, []);

  const handleDelete = useCallback(async (id: string) => {
    track('workout_deleted', { workout_id: id });
    await deleteWorkout(id);
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setWorkouts((prev) => prev.filter((w) => w.id !== id));
  }, []);

  const handleDuplicate = useCallback(async (id: string) => {
    const copy = await duplicateWorkout(id);
    if (!copy) return;
    hapticTap();
    track('workout_duplicated', { source_workout_id: id, new_workout_id: copy.id });
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setWorkouts((prev) => [copy, ...prev]);
  }, []);

  const handleSchedule = useCallback((workout: WorkoutDefinition) => {
    if (!user) {
      switchTo('calendar');
      return;
    }
    setScheduleWorkout(workout);
  }, [user, switchTo]);

  const handleScheduleToDate = useCallback(async (date: string) => {
    if (!scheduleWorkout || !user) return;
    try {
      const activePlan = await ensurePlan();
      await addWorkoutToCalendar(activePlan.id, user.id, date, scheduleWorkout, activePlan.start_date);
      track('workout_scheduled', {
        workout_id: scheduleWorkout.id,
        workout_name: scheduleWorkout.name,
        date,
      });
      await refreshPlan();
    } catch (err) {
      console.warn('Failed to schedule workout:', err);
    }
    setScheduleWorkout(null);
  }, [scheduleWorkout, user, ensurePlan, refreshPlan]);

  const handleAction = useCallback(
    (action: WorkoutAction, workout: WorkoutDefinition) => {
      switch (action) {
        case 'start':
          track('workout_start_tapped', { workout_id: workout.id, source: 'library_menu' });
          markWorkoutUsed(workout.id);
          router.push(`/workout/run/${workout.id}?autoStart=1`);
          break;
        case 'edit':
          router.push({ pathname: '/workout/configure' as any, params: { id: workout.id } });
          break;
        case 'schedule':
          handleSchedule(workout);
          break;
        case 'duplicate':
          handleDuplicate(workout.id);
          break;
        case 'share':
          openShare({ kind: 'structure', workout, workoutName: workout.name, surface: 'library' });
          break;
        case 'delete':
          handleDelete(workout.id);
          break;
      }
    },
    [router, handleSchedule, handleDuplicate, handleDelete, openShare],
  );

  const handleCardPress = useCallback(
    (workout: WorkoutDefinition) => {
      router.push(`/workout/preview/${workout.id}` as any);
    },
    [router],
  );

  const cycleSortMode = useCallback(() => {
    hapticTap();
    setSort((prev) => {
      const modes: SortMode[] = ['recent', 'created'];
      const idx = modes.indexOf(prev);
      return modes[(idx + 1) % modes.length];
    });
  }, []);

  // ── Render ──

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={Colors.primary} size="large" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* ── View toggle: Library / Calendar ── */}
      <View style={styles.topBar}>
        <View style={styles.viewToggle}>
          <TouchableOpacity
            style={[styles.viewTab, activeView === 'library' && styles.viewTabActive]}
            onPress={() => switchTo('library')}
            activeOpacity={0.8}
          >
            <Text style={[styles.viewTabText, activeView === 'library' && styles.viewTabTextActive]}>
              Library
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.viewTab, activeView === 'calendar' && styles.viewTabActive]}
            onPress={() => switchTo('calendar')}
            activeOpacity={0.8}
          >
            <Text style={[styles.viewTabText, activeView === 'calendar' && styles.viewTabTextActive]}>
              Calendar
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Horizontal panel container ── */}
      <Animated.View style={[styles.panelRow, { width: screenWidth * 2 }, panelStyle]}>
        {/* ── Panel 1: Library ── */}
        <View style={[styles.panel, { width: screenWidth }]}>
          {/* Search */}
          <View style={styles.searchContainer}>
            <View style={styles.searchBar}>
              <Ionicons name="search" size={18} color={Colors.textMuted} />
              <TextInput
                ref={searchRef}
                style={styles.searchInput}
                placeholder="Search workouts"
                placeholderTextColor={Colors.textMuted}
                value={search}
                onChangeText={setSearch}
                returnKeyType="search"
                autoCorrect={false}
                autoCapitalize="none"
              />
              {search.length > 0 && (
                <TouchableOpacity
                  onPress={() => setSearch('')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="close-circle" size={18} color={Colors.textMuted} />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* Filter chips */}
          <View style={styles.filterRow}>
            {(['all', 'pinned'] as const).map((tab) => {
              const active = filter === tab;
              return (
                <TouchableOpacity
                  key={tab}
                  style={[styles.filterChip, active && styles.filterChipActive]}
                  onPress={() => setFilter(tab)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                    {tab === 'all' ? 'All' : 'Pinned'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Section header with sort */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>My workouts</Text>
            <TouchableOpacity
              style={styles.sortBtn}
              onPress={cycleSortMode}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.sortLabel}>{SORT_LABELS[sort]}</Text>
              <Ionicons name="swap-vertical" size={16} color={Colors.textMuted} />
            </TouchableOpacity>
          </View>

          {/* Workout list */}
          <FlatList
            data={displayedWorkouts}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <View style={styles.emptyBlock}>
                {filter === 'pinned' ? (
                  <>
                    <MaterialCommunityIcons name="pin-outline" size={48} color={Colors.textMuted} />
                    <Text style={styles.emptyTitle}>No pinned workouts yet</Text>
                    <Text style={styles.emptyText}>
                      Tap the pin on any workout to add it here.
                    </Text>
                  </>
                ) : search.trim() ? (
                  <>
                    <Ionicons name="search-outline" size={48} color={Colors.textMuted} />
                    <Text style={styles.emptyTitle}>No matches</Text>
                    <Text style={styles.emptyText}>
                      Try a different search term.
                    </Text>
                  </>
                ) : (
                  <>
                    <Ionicons name="musical-notes-outline" size={48} color={Colors.textMuted} />
                    <Text style={styles.emptyTitle}>Every running story starts somewhere</Text>
                    <Text style={styles.emptyText}>
                      Create your first workout and it will live here — ready to run, repeat, or schedule whenever you want.
                    </Text>
                  </>
                )}
              </View>
            }
            renderItem={({ item }) => (
              <LibraryWorkoutCard
                workout={item}
                onPress={() => handleCardPress(item)}
                onTogglePin={() => handleTogglePin(item.id)}
                onMenu={() => setMenuWorkout(item)}
              />
            )}
            ListFooterComponent={
              <TouchableOpacity
                style={styles.createBtn}
                onPress={() => router.push('/workout/new' as any)}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Ionicons name="add" size={20} color={Colors.primary} />
                <Text style={styles.createBtnText}>Create workout</Text>
              </TouchableOpacity>
            }
          />
        </View>

        {/* ── Panel 2: Calendar ── */}
        <View style={[styles.panel, { width: screenWidth }]}>
          <CalendarPanel isActive={activeView === 'calendar'} />
        </View>
      </Animated.View>

      {/* ── Overlays (positioned above both panels) ── */}
      <WorkoutActionMenu
        workout={menuWorkout}
        visible={menuWorkout !== null}
        onAction={handleAction}
        onClose={() => setMenuWorkout(null)}
      />

      <ScheduleWorkoutModal
        visible={scheduleWorkout !== null}
        workoutName={scheduleWorkout?.name ?? ''}
        onSchedule={handleScheduleToDate}
        onClose={() => setScheduleWorkout(null)}
      />

      {shareSheet}
    </View>
  );
}

function todayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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

  // ── Top bar ──
  topBar: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
    zIndex: 1,
  },
  viewToggle: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    padding: 3,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  viewTab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    borderRadius: BorderRadius.sm,
  },
  viewTabActive: {
    backgroundColor: Colors.surfaceLight,
  },
  viewTabText: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textMuted,
  },
  viewTabTextActive: {
    color: Colors.textPrimary,
  },

  // ── Panel layout ──
  panelRow: {
    flex: 1,
    flexDirection: 'row',
  },
  panel: {
    flex: 1,
  },

  // ── Search ──
  searchContainer: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Platform.OS === 'ios' ? Spacing.sm + 2 : 0,
    gap: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.surfaceLight,
  },
  searchInput: {
    flex: 1,
    fontSize: FontSize.sm,
    color: Colors.textPrimary,
    paddingVertical: Spacing.sm,
  },

  // ── Filter chips ──
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    gap: Spacing.sm,
  },
  filterChip: {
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

  // ── Section header ──
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.sm,
  },
  sectionTitle: {
    fontSize: FontSize.lg,
    fontWeight: '800',
    color: Colors.textPrimary,
  },
  sortBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  sortLabel: {
    fontSize: FontSize.sm,
    fontWeight: '600',
    color: Colors.textMuted,
  },

  // ── List ──
  list: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.xxl * 2,
  },

  // ── Empty ──
  emptyBlock: {
    alignItems: 'center',
    marginTop: Spacing.xxl,
    marginBottom: Spacing.lg,
    paddingHorizontal: Spacing.xl,
  },
  emptyTitle: {
    fontSize: FontSize.lg,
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

  // ── Create button ──
  createBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.lg,
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
    borderRadius: BorderRadius.lg,
    borderWidth: 1.5,
    borderColor: Colors.surfaceLight,
    borderStyle: 'dashed',
  },
  createBtnText: {
    fontSize: FontSize.md,
    fontWeight: '700',
    color: Colors.primary,
  },
});
