/**
 * Glanceable Quick Start summary: planned duration, repeat count, and
 * a flattened bar profile of the workout.
 */

import {
  flattenWorkout,
  estimatedPlannedSeconds,
  type WorkoutDefinition,
  type WorkoutBlock,
  type FlatInterval,
} from './workoutTypes';
import { intervalColor } from '../constants/theme';

export interface WorkoutSummaryBar {
  color: string;
  /** 0–1, relative to the tallest effort in the workout. */
  height: number;
  /** Relative width, based on planned duration. */
  weight: number;
}

export interface WorkoutSummaryModel {
  durationSeconds: number;
  repetitions: number | null;
  bars: WorkoutSummaryBar[];
}

const MIN_BAR_WEIGHT = 45;
const MIN_BAR_HEIGHT = 0.22;

function walkRepeatCount(blocks: WorkoutBlock[], current: number): number {
  let max = current;
  for (const block of blocks) {
    if (block.blockType === 'repeat') {
      max = Math.max(max, block.repetitions, walkRepeatCount(block.blocks, block.repetitions));
    }
  }
  return max;
}

/** Highest repeat count in the workout, or null when nothing repeats. */
export function summaryRepetitions(blocks: WorkoutBlock[]): number | null {
  const max = walkRepeatCount(blocks, 1);
  return max > 1 ? max : null;
}

function defaultEffort(interval: FlatInterval): number {
  if (interval.effort != null && interval.effort > 0) return interval.effort;
  switch (interval.segmentType) {
    case 'warmup':
      return 3;
    case 'cooldown':
      return 3;
    case 'recovery':
    case 'rest':
    case 'walk':
      return 2;
    case 'run':
      return interval.type === 'easy' ? 3 : 8;
    default:
      return 4;
  }
}

function barWeight(interval: FlatInterval): number {
  const planned = estimatedPlannedSeconds([interval]);
  if (planned > 0) return planned;
  return MIN_BAR_WEIGHT;
}

export function workoutSummaryModel(def: WorkoutDefinition): WorkoutSummaryModel {
  const intervals = flattenWorkout(def);
  const efforts = intervals.map(defaultEffort);
  const peak = Math.max(1, ...efforts, 1);

  return {
    durationSeconds: estimatedPlannedSeconds(intervals),
    repetitions: summaryRepetitions(def.blocks),
    bars: intervals.map((interval, i) => ({
      color: intervalColor(interval.type),
      height: Math.max(MIN_BAR_HEIGHT, efforts[i] / peak),
      weight: barWeight(interval),
    })),
  };
}
