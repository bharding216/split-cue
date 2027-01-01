/**
 * Eligible running metrics from completed workouts.
 *
 * Traditional running workouts (including run/walk) keep existing totals.
 * Mixed workouts contribute only executed running portions. Strength,
 * cycling, and walking-only workouts contribute nothing to running stats.
 *
 * Cumulative running mileage may add separate running legs. Continuous
 * records such as fastest mile or longest run use unbroken running legs.
 */

import { resolveWorkoutClassification } from './activityType';
import type { CompletedWorkout, IntervalSplit, RoutePoint } from './workoutTypes';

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

function isRunningRoutePoint(point: RoutePoint): boolean {
  return !point.activityType || point.activityType === 'running';
}

function rebaseLeg(points: RoutePoint[]): RoutePoint[] {
  if (points.length === 0) return [];
  const origin = points[0]?.dist ?? 0;
  const startTs = points[0]?.ts ?? 0;
  return points.map((point, index) => ({
    ...point,
    dist: Math.max(0, point.dist - origin),
    // Keep original timestamps; PRs measure elapsed time within the leg.
    ts: point.ts || startTs + index,
  }));
}

/**
 * Continuous running legs from a mixed workout route.
 * A new leg starts after walking, strength, cycling, rest, a GPS gap,
 * or a drop in cumulative distance.
 */
export function continuousRunningLegs(workout: CompletedWorkout): RoutePoint[][] {
  const classification = resolveWorkoutClassification(workout.activityType);
  if (classification === 'running') {
    return workout.route && workout.route.length >= 2 ? [workout.route] : [];
  }
  if (classification !== 'multisport' || !workout.route || workout.route.length < 2) return [];

  const legs: RoutePoint[][] = [];
  let current: RoutePoint[] = [];
  let last: RoutePoint | null = null;

  const flush = () => {
    if (current.length >= 2) legs.push(rebaseLeg(current));
    current = [];
  };

  for (const point of workout.route) {
    if (!isRunningRoutePoint(point)) {
      flush();
      last = point;
      continue;
    }
    const interrupted =
      last != null &&
      (!isRunningRoutePoint(last) ||
        (point.leg != null && last.leg != null && point.leg !== last.leg) ||
        point.dist + 1 < last.dist);
    if (interrupted) flush();
    current.push(point);
    last = point;
  }
  flush();
  return legs;
}

export function longestContinuousRunningMeters(workout: CompletedWorkout): number {
  const classification = resolveWorkoutClassification(workout.activityType);
  if (classification === 'running') return workout.totalDistanceMeters ?? 0;
  let longest = 0;
  for (const leg of continuousRunningLegs(workout)) {
    const meters = leg[leg.length - 1]?.dist ?? 0;
    if (meters > longest) longest = meters;
  }
  if (longest > 0) return longest;
  // No usable route: the longest single running split is the conservative bound.
  for (const split of workout.splits ?? []) {
    if (!isRunningSplit(split)) continue;
    longest = Math.max(longest, split.distanceMeters ?? 0);
  }
  return longest;
}

/** Completed workout rewritten so running PRs see only eligible running data. */
export function asRunningStatsWorkout(workout: CompletedWorkout): CompletedWorkout | null {
  const classification = resolveWorkoutClassification(workout.activityType);
  if (classification === 'running') return workout;
  if (classification !== 'multisport') return null;
  const distance = runningDistanceMeters(workout);
  const duration = runningDurationMs(workout);
  if (distance <= 0 && duration <= 0) return null;
  const runningSplits = (workout.splits ?? []).filter(isRunningSplit);
  const legs = continuousRunningLegs(workout);
  const longestLeg = legs.reduce<RoutePoint[] | undefined>((best, leg) => {
    const bestDist = best?.[best.length - 1]?.dist ?? 0;
    const legDist = leg[leg.length - 1]?.dist ?? 0;
    return legDist > bestDist ? leg : best;
  }, undefined);
  return {
    ...workout,
    activityType: 'running',
    totalDistanceMeters: distance > 0 ? distance : undefined,
    totalDurationMs: duration,
    splits: runningSplits,
    // Continuous records consume `route`. Keep the longest unbroken running
    // leg so concatenated mixed-activity points cannot form a false PR.
    route: longestLeg && longestLeg.length >= 2 ? longestLeg : undefined,
  };
}

/** Every continuous running route that can qualify for a distance PR. */
export function runningRecordRoutes(workout: CompletedWorkout): RoutePoint[][] {
  if (!workout.route || workout.route.length < 2) return [];
  const hasNonRunningPoints = workout.route.some(
    (point) => point.activityType && point.activityType !== 'running',
  );
  const classification = resolveWorkoutClassification(workout.activityType);
  if (!hasNonRunningPoints && classification === 'running') {
    return [workout.route];
  }
  if (classification !== 'running' && classification !== 'multisport') return [];
  return continuousRunningLegs({
    ...workout,
    activityType: hasNonRunningPoints ? 'multisport' : workout.activityType,
  });
}

export function contributesToRunningStats(workout: CompletedWorkout): boolean {
  return asRunningStatsWorkout(workout) != null;
}
