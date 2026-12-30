/**
 * Unique recently completed workout configurations, newest first.
 * Used by the Run page and the Workouts completed filter.
 */

import type { CompletedWorkout, WorkoutBlock, WorkoutDefinition } from './workoutTypes';

export function structureKey(workout: WorkoutDefinition): string {
  const stripBlock = (block: WorkoutBlock): unknown => {
    if (block.blockType === 'segment') {
      return { t: block.segmentType, tgt: block.target, i: block.intensity };
    }
    return { r: block.repetitions, b: block.blocks.map(stripBlock) };
  };
  return JSON.stringify({
    blocks: workout.blocks.map(stripBlock),
    target: workout.targetDistanceMeters ?? 0,
    category: workout.category ?? '',
  });
}

export function getRecentWorkouts(
  history: CompletedWorkout[],
  limit = Number.POSITIVE_INFINITY,
): CompletedWorkout[] {
  const seen = new Set<string>();
  const result: CompletedWorkout[] = [];
  for (const run of history) {
    if (!run.configuration) continue;
    const key = structureKey(run.configuration);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(run);
    if (result.length >= limit) break;
  }
  return result;
}
