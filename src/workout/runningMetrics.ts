/**
 * Eligible running metrics from completed workouts.
 *
 * Traditional running workouts (including run/walk) keep existing totals.
 * Mixed workouts contribute only executed running portions. Strength,
 * cycling, and walking-only workouts contribute nothing to running stats.
 */

import { resolveWorkoutClassification } from './activityType';
import type { CompletedWorkout, IntervalSplit } from './workoutTypes';

function splitActivity(split: IntervalSplit): string | null | undefined {
  if (split.activityType !== undefined) return split.activityType;
  if (split.segmentType === 'walk') return 'walking';
  if (split.segmentType === 'bike') return 'indoor_cycling';
  if (split.segmentType === 'strength') return 'strength';
  if (split.segmentType === 'rest' || split.segmentType === 'transition') return null;
  return undefined;
}

export function isRunningSplit(split: IntervalSplit): boolean {
  const activity = splitActivity(split);
  if (activity === 'running') return true;
  if (activity === 'walking' || activity === 'indoor_cycling' || activity === 'strength' || activity === null) {
    return false;
  }
  // Legacy running splits have no activity metadata.
  return split.segmentType !== 'walk' ? true : false;
}

export function runningDistanceMeters(workout: CompletedWorkout): number {
  const classification = resolveWorkoutClassification(workout.activityType);
  if (classification === 'running') {
    return workout.totalDistanceMeters ?? 0;
  }
  if (classification !== 'multisport') return 0;
  if (workout.runningDistanceMeters != null) return workout.runningDistanceMeters;
  return (workout.splits ?? []).reduce((sum, split) => {
    if (!isRunningSplit(split)) return sum;
    return sum + (split.distanceMeters ?? 0);
  }, 0);
}

export function runningDurationMs(workout: CompletedWorkout): number {
  const classification = resolveWorkoutClassification(workout.activityType);
  if (classification === 'running') return workout.totalDurationMs;
  if (classification !== 'multisport') return 0;
  if (workout.activityDurationsMs?.running != null) return workout.activityDurationsMs.running;
  return (workout.splits ?? []).reduce((sum, split) => {
    if (!isRunningSplit(split)) return sum;
    return sum + (split.actualDurationMs ?? 0);
  }, 0);
}

export function walkingDistanceMeters(workout: CompletedWorkout): number {
  const classification = resolveWorkoutClassification(workout.activityType);
  if (classification === 'walking') return workout.totalDistanceMeters ?? 0;
  if (workout.walkingDistanceMeters != null) return workout.walkingDistanceMeters;
  return (workout.splits ?? []).reduce((sum, split) => {
    if (splitActivity(split) !== 'walking' && split.segmentType !== 'walk') return sum;
    return sum + (split.distanceMeters ?? 0);
  }, 0);
}

/** Completed workout rewritten so running PRs see only eligible running totals. */
export function asRunningStatsWorkout(workout: CompletedWorkout): CompletedWorkout | null {
  const classification = resolveWorkoutClassification(workout.activityType);
  if (classification === 'running') return workout;
  if (classification !== 'multisport') return null;
  const distance = runningDistanceMeters(workout);
  const duration = runningDurationMs(workout);
  if (distance <= 0 && duration <= 0) return null;
  const runningSplits = (workout.splits ?? []).filter(isRunningSplit);
  const runningRoute = workout.route?.filter((point) => !point.activityType || point.activityType === 'running');
  return {
    ...workout,
    activityType: 'running',
    totalDistanceMeters: distance > 0 ? distance : undefined,
    totalDurationMs: duration,
    splits: runningSplits,
    route: runningRoute && runningRoute.length >= 2 ? rebaseRouteDistance(runningRoute) : undefined,
  };
}

function rebaseRouteDistance(route: NonNullable<CompletedWorkout['route']>): NonNullable<CompletedWorkout['route']> {
  const origin = route[0]?.dist ?? 0;
  return route.map((point) => ({ ...point, dist: Math.max(0, point.dist - origin) }));
}

export function contributesToRunningStats(workout: CompletedWorkout): boolean {
  return asRunningStatsWorkout(workout) != null;
}
