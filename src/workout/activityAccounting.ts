/**
 * Per-activity duration and distance accounting from executed splits.
 */

import type { ActivityType } from './activityType';
import type { IntervalSplit } from './workoutTypes';

export interface ActivityBreakdownLeg {
  activity: ActivityType | 'transition' | 'rest';
  durationMs: number;
  distanceMeters: number;
  avgHr: number | null;
  maxHr: number | null;
}

export function executedActivity(
  split: IntervalSplit,
): ActivityType | 'transition' | 'rest' | null {
  if (split.purpose === 'transition' || split.segmentType === 'transition') return 'transition';
  if (split.purpose === 'rest' || split.segmentType === 'rest') return 'rest';
  if (split.activityType) return split.activityType;
  if (split.segmentType === 'walk') return 'walking';
  if (split.segmentType === 'bike') return 'indoor_cycling';
  if (split.segmentType === 'strength') return 'strength';
  return 'running';
}

export function activityDurationsFromSplits(
  splits: IntervalSplit[] | undefined,
): Partial<Record<ActivityType | 'transition' | 'rest', number>> {
  const totals: Partial<Record<ActivityType | 'transition' | 'rest', number>> = {};
  for (const split of splits ?? []) {
    const activity = executedActivity(split);
    if (!activity) continue;
    totals[activity] = (totals[activity] ?? 0) + (split.actualDurationMs ?? 0);
  }
  return totals;
}

export function distanceForActivity(
  splits: IntervalSplit[] | undefined,
  activity: ActivityType,
): number {
  return (splits ?? []).reduce((sum, split) => {
    if (executedActivity(split) !== activity) return sum;
    return sum + (split.distanceMeters ?? 0);
  }, 0);
}

/** Chronological activity legs, merging consecutive splits of the same activity. */
export function activityBreakdown(splits: IntervalSplit[] | undefined): ActivityBreakdownLeg[] {
  const legs: ActivityBreakdownLeg[] = [];
  for (const split of splits ?? []) {
    const activity = executedActivity(split);
    if (!activity) continue;
    const last = legs[legs.length - 1];
    const durationMs = split.actualDurationMs ?? 0;
    const distanceMeters = split.distanceMeters ?? 0;
    if (last && last.activity === activity) {
      const prevDuration = last.durationMs;
      last.durationMs += durationMs;
      last.distanceMeters += distanceMeters;
      if (split.maxHr != null) last.maxHr = Math.max(last.maxHr ?? 0, split.maxHr);
      if (split.avgHr != null) {
        const prevAvg = last.avgHr;
        last.avgHr =
          prevAvg == null
            ? split.avgHr
            : (prevAvg * prevDuration + split.avgHr * durationMs) / Math.max(1, last.durationMs);
      }
    } else {
      legs.push({
        activity,
        durationMs,
        distanceMeters,
        avgHr: split.avgHr ?? null,
        maxHr: split.maxHr ?? null,
      });
    }
  }
  return legs;
}
