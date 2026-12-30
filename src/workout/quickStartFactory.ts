/**
 * Factory defaults for Quick Start workout types.
 *
 * Each type returns a fresh WorkoutDefinition with a new id.
 * These are not saved to the library — they seed the configure sheet
 * until the user starts, pins, schedules, or leaves a meaningful customization.
 */

import type { PaceUnit } from '../pace/paceTypes';
import {
  WorkoutDefinition,
  generateId,
  type QuickStartType,
  type Segment,
  type RepeatGroup,
  type SegmentTarget,
  type SegmentType,
  type Intensity,
  type WorkoutBlock,
} from './workoutTypes';

export const FIVE_K_METERS = 5000;
export const TEN_K_METERS = 10000;
export const HALF_MARATHON_METERS = 21097;

export function seg(
  segmentType: SegmentType,
  target: SegmentTarget,
  opts?: { label?: string; intensity?: Intensity; targetHeartRate?: number },
): Segment {
  return {
    id: generateId(),
    blockType: 'segment',
    segmentType,
    target,
    label: opts?.label,
    intensity: opts?.intensity,
    ...(opts?.targetHeartRate != null ? { targetHeartRate: opts.targetHeartRate } : {}),
  };
}

export function time(seconds: number): SegmentTarget {
  return { type: 'time', durationSeconds: seconds };
}

export function dist(meters: number): SegmentTarget {
  return { type: 'distance', distanceMeters: meters };
}

export function repeat(repetitions: number, blocks: WorkoutBlock[], name?: string): RepeatGroup {
  return { id: generateId(), blockType: 'repeat', repetitions, name, blocks };
}

export interface QuickStartFactoryOpts {
  newRunner?: boolean;
  paceUnit?: PaceUnit;
}

function withBase(partial: Omit<WorkoutDefinition, 'id' | 'createdAt' | 'updatedAt'>): WorkoutDefinition {
  const now = Date.now();
  return { ...partial, id: generateId(), createdAt: now, updatedAt: now };
}

export function distanceRunWorkout(meters: number, name = 'Distance Run'): WorkoutDefinition {
  return withBase({
    name,
    category: 'easy',
    blocks: [
      seg('run', dist(meters), { label: 'Run', intensity: 'easy' }),
    ],
    targetDistanceMeters: meters,
  });
}

export function timedRunWorkout(seconds: number, name = 'Timed Run'): WorkoutDefinition {
  return withBase({
    name,
    category: 'easy',
    blocks: [
      seg('run', time(seconds), { label: 'Run', intensity: 'easy' }),
    ],
  });
}

export function easyRunWorkout(seconds: number, name = 'Easy Run'): WorkoutDefinition {
  return withBase({
    name,
    category: 'easy',
    blocks: [
      seg('run', time(seconds), { label: 'Easy Run', intensity: 'easy' }),
    ],
  });
}

export function runWalkWorkout(
  runSeconds: number,
  walkSeconds: number,
  repetitions: number,
  name = 'Run / Walk',
): WorkoutDefinition {
  return withBase({
    name,
    category: 'easy',
    blocks: [
      seg('walk', time(180), { label: 'Walk', intensity: 'easy' }),
      repeat(repetitions, [
        seg('run', time(runSeconds), { label: 'Run', intensity: 'easy' }),
        seg('walk', time(walkSeconds), { label: 'Walk', intensity: 'easy' }),
      ]),
      seg('walk', time(120), { label: 'Walk', intensity: 'easy' }),
    ],
  });
}

/** Build a factory-fresh WorkoutDefinition for a Quick Start type. */
function factoryDefault(type: QuickStartType, _opts?: QuickStartFactoryOpts): WorkoutDefinition {
  switch (type) {
    case 'free_run':
      return withBase({
        name: 'Free Run',
        category: 'easy',
        blocks: [
          seg('run', { type: 'manual' }, { label: 'Free Run', intensity: 'easy' }),
        ],
      });

    case 'distance':
      return distanceRunWorkout(FIVE_K_METERS);

    case 'timed':
      return timedRunWorkout(1800);

    case 'intervals':
      return withBase({
        name: 'Intervals',
        category: 'intervals',
        blocks: [
          seg('warmup', time(300)),
          repeat(6, [
            seg('run', time(180), { label: 'Hard', intensity: 'hard' }),
            seg('recovery', time(120), { label: 'Easy' }),
          ]),
          seg('cooldown', time(300)),
        ],
      });

    case 'tempo':
      return withBase({
        name: 'Tempo Run',
        category: 'tempo',
        blocks: [
          seg('warmup', time(480)),
          seg('run', time(1200), { label: 'Tempo', intensity: 'tempo' }),
          seg('cooldown', time(300)),
        ],
      });

    case 'easy_run':
      return easyRunWorkout(1800);

    case 'run_walk':
      return runWalkWorkout(60, 60, 8);

    case 'custom':
    default:
      return withBase({
        name: '',
        blocks: [
          seg('run', time(1800), { label: 'Run' }),
        ],
      });
  }
}

/**
 * Shorter versions of the factory defaults for someone who hasn't finished
 * a run yet, so the first one is easy to complete. Types not listed here
 * use the regular default.
 */
function newRunnerDefault(type: QuickStartType): WorkoutDefinition | null {
  switch (type) {
    case 'intervals':
      return withBase({
        name: 'Intervals',
        category: 'intervals',
        blocks: [
          seg('warmup', time(300)),
          repeat(4, [
            seg('run', time(120), { label: 'Hard', intensity: 'hard' }),
            seg('recovery', time(120), { label: 'Easy' }),
          ]),
          seg('cooldown', time(300)),
        ],
      });

    case 'tempo':
      return withBase({
        name: 'Tempo Run',
        category: 'tempo',
        blocks: [
          seg('warmup', time(300)),
          seg('run', time(600), { label: 'Tempo', intensity: 'tempo' }),
          seg('cooldown', time(300)),
        ],
      });

    case 'easy_run':
      return easyRunWorkout(1200);

    default:
      return null;
  }
}

/**
 * Return a factory workout draft for a Quick Start type, shortened for
 * runners who haven't finished a run yet.
 */
export function quickStartFactory(
  type: QuickStartType,
  opts?: QuickStartFactoryOpts,
): WorkoutDefinition {
  return (opts?.newRunner && newRunnerDefault(type)) || factoryDefault(type, opts);
}

/** Name used on the run and in history when a Quick Start run is left unnamed. */
export function fallbackQuickStartName(type: QuickStartType): string {
  return factoryDefault(type).name.trim() || 'Custom workout';
}

/** Sheet heading for a Quick Start type, in sentence case to match the selection tiles. */
export function quickStartLabel(type: QuickStartType): string {
  switch (type) {
    case 'easy_run':
      return 'Easy run';
    case 'tempo':
      return 'Tempo run';
    case 'intervals':
      return 'Intervals';
    case 'distance':
      return 'Distance run';
    case 'timed':
      return 'Timed run';
    case 'run_walk':
      return 'Run / walk';
    case 'free_run':
      return 'Free run';
    case 'custom':
      return 'Custom';
    default:
      return fallbackQuickStartName(type);
  }
}

/** The run offered on the home screen to someone who hasn't finished a run yet. */
export function firstRunWorkout(): WorkoutDefinition {
  return { ...newRunnerDefault('easy_run')!, name: 'Your First Run' };
}
