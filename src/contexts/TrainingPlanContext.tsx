/**
 * Training Plan context — manages the active plan, workouts by date,
 * and merges plan workouts with completed run history for unified
 * calendar/list views.
 */

import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from './AuthContext';
import type { TrainingPlan, PlanWorkout } from '../types/database';
import type { CompletedWorkout, WorkoutDefinition } from '../workout/workoutTypes';
import {
  loadActivePlans,
  loadArchivedPlans,
  loadDeletedPlans,
  loadUserPlanWorkouts,
  ensureCustomPlan,
  removePlanWorkout as removePlanWorkoutApi,
  movePlanWorkout as movePlanWorkoutApi,
  completePlanWorkout as completePlanWorkoutApi,
  updatePlanWorkoutData as updatePlanWorkoutDataApi,
  archivePlan as archivePlanApi,
  restorePlan as restorePlanApi,
  deletePlan as deletePlanApi,
  restoreDeletedPlan as restoreDeletedPlanApi,
  updateTrainingPlan as updateTrainingPlanApi,
  ensureUpcomingWorkoutsDetailed,
  loadCoachContext,
  reviewCompletedRun,
  reviewStandaloneRun,
  applyPlanModifications,
  type WorkoutAnalysis,
  type PlanModification,
} from '../ai/planService';
import { loadHistory, onHistorySaved } from '../workout/workoutStorage';
import { processPendingScheduleUnlinks } from '../workout/scheduleCompletionCleanup';
import { cancelRunReminder, rescheduleRunReminder } from '../notifications/runReminders';
import {
  loadRecurrenceState,
  readRecurrenceCache,
  saveCancelledFuture,
  saveCancelledOccurrence,
  saveCompletedOccurrence,
  saveModifiedOccurrence,
  saveSplitSeries,
  writeRecurrenceCache,
} from '../ai/recurrenceService';
import {
  expandRecurrencesToPlanWorkouts,
  mergeScheduledWorkouts,
  occurrenceFromPlanWorkout,
  type RecurrenceState,
} from '../workout/workoutRecurrenceEdits';
import type { RecurrenceRule, WorkoutOccurrenceException, WorkoutRecurrence } from '../workout/workoutRecurrence';
import { ruleFromRecurrence, uniqueSortedWeekdays } from '../workout/workoutRecurrence';
import { weekdayFromDateKey } from '../workout/calendarDate';

// ── Types ────────────────────────────────────────────────────

/** A unified entry for a single day, containing both plan and history data. */
export interface DayEntry {
  date: string; // YYYY-MM-DD
  planWorkouts: PlanWorkout[];
  completedRuns: CompletedWorkout[];
}

/** AI coach review of the most recently finished plan run (or standalone run). */
export interface RunReview {
  planId: string | null;
  planWorkoutId: string | null;
  status: 'loading' | 'ready' | 'error';
  analysis: WorkoutAnalysis | null;
  adjustments: PlanModification[];
  /** The runner's response to the proposed changes; null when none were proposed. */
  decision: 'pending' | 'applied' | 'declined' | null;
  /** True when no plan was involved — show feedback only, no plan-change UI. */
  standalone?: boolean;
}

/** Tracks workouts that were just filled in by the rolling planner this session. */
export interface DetailFillResult {
  /** Number of workouts that were filled in. */
  count: number;
  /** IDs of the workouts that were newly detailed. */
  workoutIds: Set<string>;
}

interface TrainingPlanContextType {
  /** All active plans */
  plans: TrainingPlan[];
  /** Archived plans */
  archivedPlans: TrainingPlan[];
  /** Deleted plans still inside the recovery window */
  deletedPlans: TrainingPlan[];
  /** Primary active plan (first non-custom, for backward compat) */
  plan: TrainingPlan | null;
  planWorkouts: PlanWorkout[];
  history: CompletedWorkout[];
  /** Map of YYYY-MM-DD → DayEntry for calendar rendering */
  dayEntries: Record<string, DayEntry>;
  loading: boolean;
  /** True while showing cached data and waiting for fresh network data */
  refreshing: boolean;
  /** Workouts freshly detailed by the rolling planner this session. Null when nothing happened yet. */
  detailFill: DetailFillResult | null;
  /** Dismiss the detail-fill banner. */
  dismissDetailFill: () => void;
  /** Reload plan + history data */
  refresh: () => Promise<void>;
  /** Ensure a custom plan exists (for manual workout additions), then refresh. */
  ensurePlan: () => Promise<TrainingPlan>;
  recurrences: WorkoutRecurrence[];
  occurrenceExceptions: WorkoutOccurrenceException[];
  /** Remove a planned workout from the calendar entirely */
  removeWorkout: (workoutId: string, scope?: 'single' | 'future') => Promise<void>;
  /** Move a planned workout to a different date */
  moveWorkout: (workoutId: string, newDate: string, scope?: 'single' | 'future') => Promise<void>;
  /**
   * Mark a planned workout as completed. The run review is NOT started automatically;
   * call `startRunReview` after the runner selects a feel tag.
   */
  completeWorkout: (workoutId: string, completedWorkoutId: string) => Promise<void>;
  /**
   * Start the AI coach review for a completed run.
   * Called from the finished screen after the feel tag is selected.
   * When `plannedWorkout` is null, runs a standalone (no-plan) review.
   */
  startRunReview: (plannedWorkout: PlanWorkout | null, completedRun: CompletedWorkout, feelTag?: string) => void;
  runReview: RunReview | null;
  /** Apply the selected proposed changes from the run review. */
  applyRunReviewChanges: (modifications: PlanModification[]) => Promise<void>;
  /** Decline the proposed changes from the run review. */
  dismissRunReview: () => void;
  /** Replace the intervals/details of a planned workout */
  updateWorkoutData: (
    workoutId: string,
    workout: WorkoutDefinition,
    scope?: 'single' | 'future',
  ) => Promise<{ unmappedCount: number }>;
  /** Apply a recurrence-rule change to this occurrence and all future ones. */
  updateRecurringSeries: (
    workoutId: string,
    changes: { workout?: WorkoutDefinition; rule?: RecurrenceRule; startDate?: string },
    dropUnmapped?: boolean,
  ) => Promise<{ unmappedCount: number }>;
  /** Archive a specific plan */
  archivePlan: (planId?: string) => Promise<void>;
  /** Restore an archived plan back to active */
  restorePlan: (planId: string) => Promise<void>;
  /** Move an archived plan to Recently Deleted */
  deletePlan: (planId: string) => Promise<void>;
  /** Recover a deleted plan back to the archived list */
  restoreDeletedPlan: (planId: string) => Promise<void>;
  /** Update mutable plan fields (race_date, days_per_week, etc.) */
  updatePlan: (planId: string, fields: Partial<Pick<import('../types/database').TrainingPlan, 'race_date' | 'days_per_week' | 'title' | 'goal_time_minutes' | 'goal_pace'>>) => Promise<void>;
}

const TrainingPlanContext = createContext<TrainingPlanContextType | null>(null);

// ── Helpers ──────────────────────────────────────────────────

const PLAN_CACHE_KEY = '@pacecue/plan_cache';

interface PlanCache {
  userId: string;
  plans: TrainingPlan[];
  archivedPlans: TrainingPlan[];
  /** Absent in caches written before plan deletion existed. */
  deletedPlans?: TrainingPlan[];
  planWorkouts: PlanWorkout[];
}

async function readPlanCache(userId: string): Promise<PlanCache | null> {
  try {
    const raw = await AsyncStorage.getItem(PLAN_CACHE_KEY);
    if (!raw) return null;
    const cache = JSON.parse(raw) as PlanCache;
    return cache.userId === userId ? cache : null;
  } catch {
    return null;
  }
}

function toDateKey(epoch: number): string {
  const d = new Date(epoch);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

interface RecentMove {
  date: string;
  weekNumber: number;
  /** `refreshEpoch` when the move was saved. */
  epoch: number;
}

/** Re-apply moves that a load from refresh `epoch` may predate. */
function applyRecentMoves(
  workouts: PlanWorkout[],
  moves: Map<string, RecentMove>,
  epoch: number,
): PlanWorkout[] {
  return workouts.map((w) => {
    const move = moves.get(w.id);
    return move && epoch <= move.epoch ? { ...w, date: move.date, week_number: move.weekNumber } : w;
  });
}

function buildDayEntries(
  planWorkouts: PlanWorkout[],
  history: CompletedWorkout[],
  primaryPlanId: string | null,
): Record<string, DayEntry> {
  const entries: Record<string, DayEntry> = {};

  // Plan workouts — the primary plan's workouts come first on each day, giving them
  // visual priority while keeping all workouts accessible.
  const sorted = [...planWorkouts].sort((a, b) => {
    const aIsPrimary = a.plan_id === primaryPlanId ? 1 : 0;
    const bIsPrimary = b.plan_id === primaryPlanId ? 1 : 0;
    if (aIsPrimary !== bIsPrimary) return bIsPrimary - aIsPrimary;
    return a.date.localeCompare(b.date);
  });

  for (const pw of sorted) {
    if (!entries[pw.date]) {
      entries[pw.date] = { date: pw.date, planWorkouts: [], completedRuns: [] };
    }
    entries[pw.date].planWorkouts.push(pw);
  }

  // Completed runs
  for (const run of history) {
    const key = toDateKey(run.completedAt);
    if (!entries[key]) {
      entries[key] = { date: key, planWorkouts: [], completedRuns: [] };
    }
    entries[key].completedRuns.push(run);
  }

  return entries;
}

// ── Provider ─────────────────────────────────────────────────

export function TrainingPlanProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [plans, setPlans] = useState<TrainingPlan[]>([]);
  const [archivedPlans, setArchivedPlans] = useState<TrainingPlan[]>([]);
  const [deletedPlans, setDeletedPlans] = useState<TrainingPlan[]>([]);
  const [planWorkouts, setPlanWorkouts] = useState<PlanWorkout[]>([]);
  const [recurrences, setRecurrences] = useState<WorkoutRecurrence[]>([]);
  const [occurrenceExceptions, setOccurrenceExceptions] = useState<WorkoutOccurrenceException[]>([]);
  const recurrenceStateRef = useRef<RecurrenceState>({ recurrences: [], exceptions: [] });
  const [history, setHistory] = useState<CompletedWorkout[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [runReview, setRunReview] = useState<RunReview | null>(null);
  const [detailFill, setDetailFill] = useState<DetailFillResult | null>(null);
  const activeReviewId = useRef<string | null>(null);
  const hasLoadedOnce = useRef(false);
  const isGeneratingDetails = useRef(false);
  /** Incremented on each refresh so stale background tasks can detect they're outdated. */
  const refreshEpoch = useRef(0);
  /** User whose plan data is currently in state; only that user's data may be written to the cache. */
  const stateOwnerId = useRef<string | null>(null);
  /** Workouts removed this session; in-flight loads started before the removal must not resurrect them. */
  const removedWorkoutIds = useRef(new Set<string>());
  /**
   * Latest move per workout, tagged with `refreshEpoch` when the move was saved. Loads from
   * refreshes at or before that epoch may predate the move and would restore the old date.
   */
  const movedWorkouts = useRef(new Map<string, RecentMove>());

  // Primary plan: first real training plan (non-custom, or custom with outline)
  const plan = plans.find((p) => p.race_type !== 'custom' || !!(p.outline && p.outline.length > 0)) ?? plans[0] ?? null;

  const refresh = useCallback(async () => {
    const epoch = ++refreshEpoch.current;
    if (!hasLoadedOnce.current) setLoading(true);
    try {
      if (!user) {
        stateOwnerId.current = null;
        await processPendingScheduleUnlinks(null).catch(() => {});
        setHistory(await loadHistory());
        setPlans([]);
        setArchivedPlans([]);
        setDeletedPlans([]);
        setPlanWorkouts([]);
        setRecurrences([]);
        setOccurrenceExceptions([]);
        recurrenceStateRef.current = { recurrences: [], exceptions: [] };
        setLoading(false);
        setRefreshing(false);
        return;
      }

      await processPendingScheduleUnlinks(user.id).catch((err) => {
        console.warn('Failed to reopen scheduled workouts after deletion:', err);
      });

      const remote = Promise.all([
        loadActivePlans(user.id),
        loadArchivedPlans(user.id),
        loadUserPlanWorkouts(user.id),
        // Recently Deleted is secondary; don't let it block the calendar.
        loadDeletedPlans(user.id).catch((err) => {
          console.warn('Failed to load deleted plans:', err);
          return [] as TrainingPlan[];
        }),
        loadRecurrenceState(user.id).catch((err) => {
          console.warn('Failed to load recurring workouts:', err);
          return null;
        }),
      ]);
      // Superseded refreshes return before awaiting `remote`.
      remote.catch(() => {});

      let historyData: CompletedWorkout[];
      // Show the last-known plan immediately while the network request is in flight.
      if (stateOwnerId.current !== user.id) {
        const [loadedHistory, cached, recurrenceCached] = await Promise.all([
          loadHistory(),
          readPlanCache(user.id),
          readRecurrenceCache(user.id),
        ]);
        historyData = loadedHistory;
        if (refreshEpoch.current !== epoch) return;
        setHistory(historyData);
        if (cached) {
          setPlans(cached.plans);
          setArchivedPlans(cached.archivedPlans);
          setDeletedPlans(cached.deletedPlans ?? []);
          setPlanWorkouts(cached.planWorkouts);
          if (recurrenceCached) {
            setRecurrences(recurrenceCached.recurrences);
            setOccurrenceExceptions(recurrenceCached.exceptions);
            recurrenceStateRef.current = {
              recurrences: recurrenceCached.recurrences,
              exceptions: recurrenceCached.exceptions,
            };
          }
          stateOwnerId.current = user.id;
          setLoading(false);
          // Cached data is visible; mark as refreshing until the network delivers fresh data.
          setRefreshing(true);
        } else {
          setPlans([]);
          setArchivedPlans([]);
          setDeletedPlans([]);
          setPlanWorkouts([]);
        }
      } else {
        historyData = await loadHistory();
        setHistory(historyData);
      }

      const [activePlans, archived, allWorkouts, deleted, recurrenceState] = await remote;
      if (refreshEpoch.current !== epoch) return;
      setRefreshing(false);
      setPlans(activePlans);
      setArchivedPlans(archived);
      setDeletedPlans(deleted);

      // Keep plan workouts only for active plans
      const activePlanIds = new Set(activePlans.map((p) => p.id));
      const activeWorkouts = allWorkouts.filter(
        (w) => activePlanIds.has(w.plan_id) && !removedWorkoutIds.current.has(w.id),
      );
      const nextRecurrenceState = recurrenceState ?? recurrenceStateRef.current;
      const activeRecurrences = nextRecurrenceState.recurrences.filter((item) => activePlanIds.has(item.planId));
      const planStartDates = Object.fromEntries(activePlans.map((item) => [item.id, item.start_date]));
      const expanded = expandRecurrencesToPlanWorkouts(
        activeRecurrences,
        nextRecurrenceState.exceptions,
        { planStartDates },
      );
      const mergedWorkouts = mergeScheduledWorkouts(activeWorkouts, expanded).filter(
        (w) => !removedWorkoutIds.current.has(w.id),
      );
      recurrenceStateRef.current = {
        recurrences: activeRecurrences,
        exceptions: nextRecurrenceState.exceptions,
      };
      setRecurrences(activeRecurrences);
      setOccurrenceExceptions(nextRecurrenceState.exceptions);
      writeRecurrenceCache(user.id, activeRecurrences, nextRecurrenceState.exceptions).catch(() => {});
      setPlanWorkouts(applyRecentMoves(mergedWorkouts, movedWorkouts.current, epoch).sort((a, b) => a.date.localeCompare(b.date)));
      stateOwnerId.current = user.id;

      // Auto-fill upcoming workout details for each real training plan
      // (non-custom, or custom with outline). Only start if no other generation is in flight.
      const racePlans = activePlans.filter((p) => p.race_type !== 'custom' || !!(p.outline && p.outline.length > 0));
      if (racePlans.length > 0 && !isGeneratingDetails.current) {
        isGeneratingDetails.current = true;

        // Snapshot which workouts lack detail before generating, so we can tell the user what changed.
        const undetailedBefore = new Set(
          activeWorkouts.filter((w) => !w.workout_data && w.status === 'planned' && w.day_label !== 'Rest Day').map((w) => w.id),
        );

        let coachContext: ReturnType<typeof loadCoachContext> | null = null;
        const getCoachContext = () => (coachContext ??= loadCoachContext(user.id, historyData));
        Promise.all(
          racePlans.map((rp) => {
            const rpWorkouts = allWorkouts.filter((w) => w.plan_id === rp.id);
            return ensureUpcomingWorkoutsDetailed(rp, rpWorkouts, getCoachContext);
          })
        )
          .then((results) => {
            // If a newer refresh happened while we were generating, discard these results
            // to avoid overwriting fresher data with stale data.
            if (refreshEpoch.current !== epoch) {
              console.log('[TrainingPlan] Discarding stale detail generation results (epoch', epoch, 'vs current', refreshEpoch.current, ')');
              return;
            }

            const allUpdated = applyRecentMoves(
              results.flat().filter((w) => !removedWorkoutIds.current.has(w.id)),
              movedWorkouts.current,
              epoch,
            );
            if (allUpdated.length > 0) {
              const updatedIds = new Set(allUpdated.map((w) => w.id));
              setPlanWorkouts((prev) => [
                ...prev.filter((w) => !updatedIds.has(w.id)),
                ...allUpdated,
              ].sort((a, b) => a.date.localeCompare(b.date)));

              // Track which workouts were newly detailed (had no workout_data before, now they do)
              const newlyDetailed = allUpdated.filter((w) => undetailedBefore.has(w.id) && w.workout_data);
              if (newlyDetailed.length > 0) {
                setDetailFill({
                  count: newlyDetailed.length,
                  workoutIds: new Set(newlyDetailed.map((w) => w.id)),
                });
              }
            }
          })
          .finally(() => {
            isGeneratingDetails.current = false;
          });
      }
    } catch (err) {
      console.warn('Failed to load training data:', err);
    } finally {
      if (refreshEpoch.current === epoch) {
        setLoading(false);
        setRefreshing(false);
        hasLoadedOnce.current = true;
      }
    }
  }, [user?.id]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    return onHistorySaved(() => {
      loadHistory().then(setHistory).catch(() => {});
    });
  }, []);

  useEffect(() => {
    if (!user || stateOwnerId.current !== user.id) return;
    const cache: PlanCache = { userId: user.id, plans, archivedPlans, deletedPlans, planWorkouts };
    AsyncStorage.setItem(PLAN_CACHE_KEY, JSON.stringify(cache)).catch(() => {});
  }, [user?.id, plans, archivedPlans, deletedPlans, planWorkouts]);

  const dayEntries = buildDayEntries(planWorkouts, history, plan?.id ?? null);

  const applyRecurrenceState = useCallback((next: RecurrenceState) => {
    recurrenceStateRef.current = next;
    setRecurrences(next.recurrences);
    setOccurrenceExceptions(next.exceptions);
    if (user) writeRecurrenceCache(user.id, next.recurrences, next.exceptions).catch(() => {});
    const planStartDates = Object.fromEntries(plans.map((item) => [item.id, item.start_date]));
    const expanded = expandRecurrencesToPlanWorkouts(next.recurrences, next.exceptions, { planStartDates });
    setPlanWorkouts((prev) =>
      mergeScheduledWorkouts(
        prev.filter((workout) => !workout.is_recurring),
        expanded,
      ),
    );
  }, [plans, user]);

  const removeWorkout = useCallback(async (workoutId: string, scope: 'single' | 'future' = 'single') => {
    const workout = planWorkouts.find((w) => w.id === workoutId);
    const occurrence = workout ? occurrenceFromPlanWorkout(workout) : null;
    if (occurrence && user) {
      const next = scope === 'future'
        ? await saveCancelledFuture(recurrenceStateRef.current, occurrence)
        : await saveCancelledOccurrence(recurrenceStateRef.current, { ...occurrence, userId: user.id });
      cancelRunReminder(workoutId, 'removed').catch(() => {});
      applyRecurrenceState(next);
      return;
    }
    await removePlanWorkoutApi(workoutId);
    cancelRunReminder(workoutId, 'removed').catch(() => {});
    removedWorkoutIds.current.add(workoutId);
    setPlanWorkouts((prev) => prev.filter((w) => w.id !== workoutId));
  }, [applyRecurrenceState, planWorkouts, user]);

  const moveWorkout = useCallback(async (workoutId: string, newDate: string, scope: 'single' | 'future' = 'single') => {
    const workout = planWorkouts.find((w) => w.id === workoutId);
    if (!workout) return;
    const occurrence = occurrenceFromPlanWorkout(workout);
    if (occurrence && user) {
      if (scope === 'future') {
        const series = recurrenceStateRef.current.recurrences.find((item) => item.id === occurrence.recurrenceId);
        const rule = series ? ruleFromRecurrence(series) : undefined;
        const nextRule = rule
          ? {
              ...rule,
              startDate: newDate,
              weekdays: rule.frequency === 'weekly'
                ? uniqueSortedWeekdays(
                    (rule.weekdays ?? []).map((day) =>
                      day === weekdayFromDateKey(workout.date) ? weekdayFromDateKey(newDate) : day,
                    ),
                  )
                : rule.weekdays,
            }
          : undefined;
        const result = await saveSplitSeries(
          recurrenceStateRef.current,
          occurrence,
          { startDate: newDate, rule: nextRule },
          true,
        );
        applyRecurrenceState(result);
      } else {
        const next = await saveModifiedOccurrence(
          recurrenceStateRef.current,
          { ...occurrence, userId: user.id },
          { scheduledDate: newDate },
        );
        applyRecurrenceState(next);
      }
      rescheduleRunReminder(workoutId, newDate).catch(() => {});
      return;
    }
    const ownerPlan = plans.find((p) => p.id === workout.plan_id);
    const startDate = ownerPlan?.start_date ?? newDate;
    await movePlanWorkoutApi(workoutId, newDate, startDate);
    rescheduleRunReminder(workoutId, newDate).catch(() => {});
    const start = new Date(startDate);
    const target = new Date(newDate);
    const diffMs = target.getTime() - start.getTime();
    const weekNumber = Math.max(1, Math.ceil(diffMs / (7 * 24 * 60 * 60 * 1000)));
    movedWorkouts.current.set(workoutId, { date: newDate, weekNumber, epoch: refreshEpoch.current });
    setPlanWorkouts((prev) =>
      prev.map((w) => (w.id === workoutId ? { ...w, date: newDate, week_number: weekNumber } : w))
        .sort((a, b) => a.date.localeCompare(b.date))
    );
  }, [applyRecurrenceState, planWorkouts, plans, user]);

  const startRunReview = useCallback(
    (plannedWorkout: PlanWorkout | null, completedRun: CompletedWorkout, feelTag?: string) => {
      if (!user) return;

      // Standalone path — no plan involved, just feedback
      if (!plannedWorkout) {
        const reviewId = completedRun.id;
        activeReviewId.current = reviewId;
        setRunReview({
          planId: null,
          planWorkoutId: null,
          status: 'loading',
          analysis: null,
          adjustments: [],
          decision: null,
          standalone: true,
        });

        const runsIncludingThis = [completedRun, ...history.filter((h) => h.id !== completedRun.id)];
        loadCoachContext(user.id, runsIncludingThis)
          .then((context) => reviewStandaloneRun({ completedRun, context, feelTag }))
          .then(({ analysis }) => {
            if (activeReviewId.current !== reviewId) return;
            setRunReview((prev) =>
              prev && prev.standalone && activeReviewId.current === reviewId
                ? { ...prev, status: 'ready', analysis, decision: null }
                : prev,
            );
          })
          .catch((err) => {
            console.warn('Standalone run review failed:', err);
            if (activeReviewId.current !== reviewId) return;
            setRunReview((prev) =>
              prev && activeReviewId.current === reviewId ? { ...prev, status: 'error' } : prev,
            );
          });
        return;
      }

      // Plan path — full review with proposed changes when the plan has an AI outline.
      // Manual/custom plans (no outline) fall back to standalone feedback.
      const ownerPlan = plans.find((p) => p.id === plannedWorkout.plan_id);
      const hasOutline = !!ownerPlan?.outline?.length;

      if (!hasOutline) {
        // Fallback: treat as a standalone review so the runner still gets coach feedback
        const reviewId = completedRun.id;
        activeReviewId.current = reviewId;
        setRunReview({
          planId: null,
          planWorkoutId: null,
          status: 'loading',
          analysis: null,
          adjustments: [],
          decision: null,
          standalone: true,
        });

        const runsIncludingThis = [completedRun, ...history.filter((h) => h.id !== completedRun.id)];
        loadCoachContext(user.id, runsIncludingThis)
          .then((context) => reviewStandaloneRun({ completedRun, context, feelTag }))
          .then(({ analysis }) => {
            if (activeReviewId.current !== reviewId) return;
            setRunReview((prev) =>
              prev && prev.standalone && activeReviewId.current === reviewId
                ? { ...prev, status: 'ready', analysis, decision: null }
                : prev,
            );
          })
          .catch((err) => {
            console.warn('Manual-plan run review failed:', err);
            if (activeReviewId.current !== reviewId) return;
            setRunReview((prev) =>
              prev && activeReviewId.current === reviewId ? { ...prev, status: 'error' } : prev,
            );
          });
        return;
      }

      const reviewId = plannedWorkout.id;
      activeReviewId.current = reviewId;
      setRunReview({
        planId: ownerPlan.id,
        planWorkoutId: reviewId,
        status: 'loading',
        analysis: null,
        adjustments: [],
        decision: null,
      });

      const planOnlyWorkouts = planWorkouts
        .filter((w) => w.plan_id === ownerPlan.id)
        .map((w) => (w.id === reviewId ? { ...w, status: 'completed' as const } : w));
      const runsIncludingThis = [completedRun, ...history.filter((h) => h.id !== completedRun.id)];

      loadCoachContext(user.id, runsIncludingThis)
        .then((context) =>
          reviewCompletedRun({ plannedWorkout, completedRun, planWorkouts: planOnlyWorkouts, context, feelTag }),
        )
        .then(({ analysis, adjustments }) => {
          if (activeReviewId.current !== reviewId) return;
          setRunReview((prev) =>
            prev && prev.planWorkoutId === reviewId
              ? { ...prev, status: 'ready', analysis, adjustments, decision: adjustments.length > 0 ? 'pending' : null }
              : prev,
          );
        })
        .catch((err) => {
          console.warn('Run review failed:', err);
          if (activeReviewId.current !== reviewId) return;
          setRunReview((prev) =>
            prev && prev.planWorkoutId === reviewId ? { ...prev, status: 'error' } : prev,
          );
        });
    },
    [user, plans, planWorkouts, history],
  );

  const completeWorkout = useCallback(
    async (workoutId: string, completedWorkoutId: string) => {
      const occurrence = occurrenceFromPlanWorkout({ id: workoutId } as PlanWorkout);
      if (occurrence && user) {
        const next = await saveCompletedOccurrence(
          recurrenceStateRef.current,
          { ...occurrence, userId: user.id },
          completedWorkoutId,
        );
        cancelRunReminder(workoutId, 'completed').catch(() => {});
        applyRecurrenceState(next);
        return;
      }
      await completePlanWorkoutApi(workoutId, completedWorkoutId);
      cancelRunReminder(workoutId, 'completed').catch(() => {});
      setPlanWorkouts((prev) =>
        prev.map((w) =>
          w.id === workoutId
            ? { ...w, status: 'completed' as const, completed_workout_id: completedWorkoutId }
            : w
        )
      );
    },
    [applyRecurrenceState, user],
  );

  const applyRunReviewChanges = useCallback(async (modifications: PlanModification[]) => {
    if (!runReview) return;
    await applyPlanModifications(runReview.planId, modifications);
    setRunReview((prev) => (prev ? { ...prev, decision: 'applied' } : prev));
    // Changed days lose their old detail; refresh regenerates them with the latest context.
    await refresh();
  }, [runReview, refresh]);

  const dismissRunReview = useCallback(() => {
    setRunReview((prev) => (prev ? { ...prev, decision: 'declined' } : prev));
  }, []);

  const dismissDetailFill = useCallback(() => {
    setDetailFill(null);
  }, []);

  const updateWorkoutData = useCallback(async (
    workoutId: string,
    workout: WorkoutDefinition,
    scope: 'single' | 'future' = 'single',
  ): Promise<{ unmappedCount: number }> => {
    const existing = planWorkouts.find((w) => w.id === workoutId);
    const occurrence = existing ? occurrenceFromPlanWorkout(existing) : occurrenceFromPlanWorkout({ id: workoutId } as PlanWorkout);
    if (occurrence && user) {
      if (scope === 'future') {
        const result = await saveSplitSeries(recurrenceStateRef.current, occurrence, { workout });
        if (result.unmapped.length > 0) return { unmappedCount: result.unmapped.length };
        applyRecurrenceState(result);
        return { unmappedCount: 0 };
      }
      const next = await saveModifiedOccurrence(
        recurrenceStateRef.current,
        { ...occurrence, userId: user.id },
        { workout },
      );
      applyRecurrenceState(next);
      return { unmappedCount: 0 };
    }
    const previousName = (existing?.workout_data as WorkoutDefinition | null)?.name;
    // Custom calendar entries use the workout name as their label; keep them in sync on rename
    const dayLabel = existing && existing.day_label === previousName ? workout.name : undefined;
    const workoutData = { ...workout, updatedAt: Date.now() };
    await updatePlanWorkoutDataApi(workoutId, workoutData, dayLabel);
    setPlanWorkouts((prev) =>
      prev.map((w) =>
        w.id === workoutId
          ? { ...w, workout_data: workoutData, ...(dayLabel !== undefined ? { day_label: dayLabel } : {}) }
          : w
      )
    );
    return { unmappedCount: 0 };
  }, [applyRecurrenceState, planWorkouts, user]);

  const updateRecurringSeries = useCallback(async (
    workoutId: string,
    changes: { workout?: WorkoutDefinition; rule?: RecurrenceRule; startDate?: string },
    dropUnmapped = false,
  ): Promise<{ unmappedCount: number }> => {
    const existing = planWorkouts.find((w) => w.id === workoutId);
    const occurrence = existing
      ? occurrenceFromPlanWorkout(existing)
      : occurrenceFromPlanWorkout({ id: workoutId } as PlanWorkout);
    if (!occurrence) return { unmappedCount: 0 };
    const result = await saveSplitSeries(recurrenceStateRef.current, occurrence, changes, dropUnmapped);
    if (result.unmapped.length > 0 && !dropUnmapped) {
      return { unmappedCount: result.unmapped.length };
    }
    applyRecurrenceState(result);
    return { unmappedCount: 0 };
  }, [applyRecurrenceState, planWorkouts]);

  const archivePlanFn = useCallback(async (planId?: string) => {
    const targetId = planId ?? plan?.id;
    if (!targetId) return;
    await archivePlanApi(targetId);
    const archivedPlan = plans.find((p) => p.id === targetId);
    setPlans((prev) => prev.filter((p) => p.id !== targetId));
    setPlanWorkouts((prev) => prev.filter((w) => w.plan_id !== targetId));
    if (archivedPlan) {
      setArchivedPlans((prev) => [{ ...archivedPlan, status: 'archived' }, ...prev]);
    }
  }, [plan?.id, plans]);

  const restorePlanFn = useCallback(async (planId: string) => {
    await restorePlanApi(planId);
    const restoredPlan = archivedPlans.find((p) => p.id === planId);
    setArchivedPlans((prev) => prev.filter((p) => p.id !== planId));
    if (restoredPlan) {
      setPlans((prev) => [...prev, { ...restoredPlan, status: 'active' }]);
    }
    // Reload workouts to include the restored plan's workouts
    if (user) {
      await refresh();
    }
  }, [archivedPlans, refresh, user]);

  const deletePlanFn = useCallback(async (planId: string) => {
    const deletedAt = await deletePlanApi(planId);
    const deletedPlan = archivedPlans.find((p) => p.id === planId);
    setArchivedPlans((prev) => prev.filter((p) => p.id !== planId));
    if (deletedPlan) {
      setDeletedPlans((prev) => [{ ...deletedPlan, status: 'deleted', deleted_at: deletedAt }, ...prev]);
    }
  }, [archivedPlans]);

  const restoreDeletedPlanFn = useCallback(async (planId: string) => {
    await restoreDeletedPlanApi(planId);
    const recoveredPlan = deletedPlans.find((p) => p.id === planId);
    setDeletedPlans((prev) => prev.filter((p) => p.id !== planId));
    if (recoveredPlan) {
      setArchivedPlans((prev) => [{ ...recoveredPlan, status: 'archived', deleted_at: null }, ...prev]);
    }
  }, [deletedPlans]);

  const ensurePlanFn = useCallback(async (): Promise<TrainingPlan> => {
    // Return existing custom plan, or create one for manual workout additions
    const customPlan = plans.find((p) => p.race_type === 'custom');
    if (customPlan) return customPlan;
    if (!user) throw new Error('Must be signed in');
    const created = await ensureCustomPlan(user.id);
    setPlans((prev) => [...prev, created]);
    return created;
  }, [plans, user]);

  const updatePlanFn = useCallback(async (
    planId: string,
    fields: Partial<Pick<TrainingPlan, 'race_date' | 'days_per_week' | 'title' | 'goal_time_minutes' | 'goal_pace'>>,
  ) => {
    await updateTrainingPlanApi(planId, fields);
    setPlans((prev) =>
      prev.map((p) => (p.id === planId ? { ...p, ...fields, updated_at: new Date().toISOString() } : p)),
    );
  }, []);

  return (
    <TrainingPlanContext.Provider
      value={{
        plans,
        archivedPlans,
        deletedPlans,
        plan,
        planWorkouts,
        recurrences,
        occurrenceExceptions,
        history,
        dayEntries,
        loading,
        refreshing,
        detailFill,
        dismissDetailFill,
        refresh,
        ensurePlan: ensurePlanFn,
        removeWorkout,
        moveWorkout,
        completeWorkout,
        startRunReview,
        runReview,
        applyRunReviewChanges,
        dismissRunReview,
        updateWorkoutData,
        updateRecurringSeries,
        archivePlan: archivePlanFn,
        restorePlan: restorePlanFn,
        deletePlan: deletePlanFn,
        restoreDeletedPlan: restoreDeletedPlanFn,
        updatePlan: updatePlanFn,
      }}
    >
      {children}
    </TrainingPlanContext.Provider>
  );
}

export function useTrainingPlan(): TrainingPlanContextType {
  const ctx = useContext(TrainingPlanContext);
  if (!ctx) throw new Error('useTrainingPlan must be used inside TrainingPlanProvider');
  return ctx;
}
