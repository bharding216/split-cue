/**
 * Lightweight configuration presets for Quick Start workout types.
 *
 * Presets replace the current configure draft after confirmation when the
 * workout has been customized. Selecting or browsing them does not create
 * a library record.
 */

import type { PaceUnit } from '../pace/paceTypes';
import type { QuickStartType, WorkoutDefinition } from './workoutTypes';
import { workoutExecutionKey } from './workoutConfiguration';
import {
  FIVE_K_METERS,
  HALF_MARATHON_METERS,
  TEN_K_METERS,
  dist,
  distanceRunWorkout,
  easyRunWorkout,
  repeat,
  runWalkWorkout,
  seg,
  time,
  timedRunWorkout,
  indoorBikeTemplateWorkout,
  bikeIntervalsWorkout,
  strengthTemplateWorkout,
  fullBodyCircuitWorkout,
  quickCircuitWorkout,
  customCircuitWorkout,
  brickTemplateWorkout,
} from './quickStartFactory';
import { generateId } from './workoutTypes';

export interface QuickStartPreset {
  id: string;
  label: string;
  build: (paceUnit?: PaceUnit) => WorkoutDefinition;
}

function withBase(partial: Omit<WorkoutDefinition, 'id' | 'createdAt' | 'updatedAt'>): WorkoutDefinition {
  const now = Date.now();
  return { ...partial, id: generateId(), createdAt: now, updatedAt: now };
}

function intervalWorkout(
  name: string,
  repetitions: number,
  work: ReturnType<typeof time> | ReturnType<typeof dist>,
  recoverySeconds: number,
): WorkoutDefinition {
  return withBase({
    name,
    category: 'intervals',
    blocks: [
      seg('warmup', time(300)),
      repeat(repetitions, [
        seg('run', work, { label: 'Hard', intensity: 'hard' }),
        seg('recovery', time(recoverySeconds), { label: 'Easy' }),
      ]),
      seg('cooldown', time(300)),
    ],
  });
}

export const QUICK_START_PRESETS: Partial<Record<QuickStartType, QuickStartPreset[]>> = {
  timed: [
    { id: 'timed_15', label: '15 min', build: () => timedRunWorkout(900, '15-minute run') },
    { id: 'timed_30', label: '30 min', build: () => timedRunWorkout(1800, 'Timed Run') },
    { id: 'timed_60', label: '60 min', build: () => timedRunWorkout(3600, '60-minute run') },
  ],
  distance: [
    { id: 'distance_5k', label: '5K', build: () => distanceRunWorkout(FIVE_K_METERS, 'Distance Run') },
    { id: 'distance_10k', label: '10K', build: () => distanceRunWorkout(TEN_K_METERS, '10K') },
    { id: 'distance_half', label: 'Half marathon', build: () => distanceRunWorkout(HALF_MARATHON_METERS, 'Half marathon') },
  ],
  easy_run: [
    { id: 'easy_30', label: 'Easy 30', build: () => easyRunWorkout(1800, 'Easy Run') },
    { id: 'easy_45', label: 'Easy 45', build: () => easyRunWorkout(2700, 'Easy 45') },
    { id: 'easy_60', label: 'Long easy 60', build: () => easyRunWorkout(3600, 'Long easy 60') },
  ],
  tempo: [
    {
      id: 'tempo_20',
      label: '20-minute tempo',
      build: () => withBase({
        name: 'Tempo Run',
        category: 'tempo',
        blocks: [
          seg('warmup', time(480)),
          seg('run', time(1200), { label: 'Tempo', intensity: 'tempo' }),
          seg('cooldown', time(300)),
        ],
      }),
    },
    {
      id: 'tempo_progressive',
      label: 'Progressive tempo',
      build: () => withBase({
        name: 'Progressive tempo',
        category: 'tempo',
        blocks: [
          seg('warmup', time(480)),
          seg('run', time(600), { label: 'Build', intensity: 'moderate' }),
          seg('run', time(600), { label: 'Tempo', intensity: 'tempo' }),
          seg('cooldown', time(300)),
        ],
      }),
    },
  ],
  intervals: [
    { id: 'intervals_6x400', label: '6 × 400m', build: () => intervalWorkout('6 × 400m', 6, dist(400), 120) },
    { id: 'intervals_4x800', label: '4 × 800m', build: () => intervalWorkout('4 × 800m', 4, dist(800), 180) },
    { id: 'intervals_10x1', label: '10 × 1 min', build: () => intervalWorkout('10 × 1 min', 10, time(60), 60) },
  ],
  run_walk: [
    { id: 'run_walk_1_1', label: '1:1', build: () => runWalkWorkout(60, 60, 8, 'Run / Walk') },
    { id: 'run_walk_3_1', label: '3:1', build: () => runWalkWorkout(180, 60, 8, '3:1 run / walk') },
    { id: 'run_walk_5_1', label: '5:1', build: () => runWalkWorkout(300, 60, 8, '5:1 run / walk') },
  ],
  indoor_bike: [
    { id: 'bike_open', label: 'Open ride', build: () => indoorBikeTemplateWorkout('open', 'Indoor bike') },
    { id: 'bike_30', label: '30 min', build: () => indoorBikeTemplateWorkout(1800, '30-minute ride') },
    { id: 'bike_45', label: '45 min', build: () => indoorBikeTemplateWorkout(2700, '45-minute ride') },
    { id: 'bike_intervals', label: 'Intervals', build: () => bikeIntervalsWorkout() },
  ],
  strength: [
    { id: 'strength_open', label: 'Open workout', build: () => strengthTemplateWorkout('open') },
    { id: 'strength_30', label: '30 min', build: () => strengthTemplateWorkout(1800) },
    { id: 'strength_45', label: '45 min', build: () => strengthTemplateWorkout(2700) },
    { id: 'strength_60', label: '60 min', build: () => strengthTemplateWorkout(3600) },
  ],
  circuit: [
    { id: 'circuit_full', label: 'Full body', build: () => fullBodyCircuitWorkout() },
    { id: 'circuit_quick', label: 'Quick circuit', build: () => quickCircuitWorkout() },
    { id: 'circuit_custom', label: 'Custom circuit', build: () => customCircuitWorkout() },
  ],
  brick: [
    { id: 'brick_default', label: 'Bike + run', build: () => brickTemplateWorkout() },
  ],
};

export function presetsForType(type: QuickStartType | undefined): QuickStartPreset[] {
  if (!type) return [];
  return QUICK_START_PRESETS[type] ?? [];
}

export function matchingPresetId(
  type: QuickStartType | undefined,
  workout: WorkoutDefinition | null,
  paceUnit?: PaceUnit,
): string | undefined {
  if (!type || !workout) return undefined;
  const key = workoutExecutionKey(workout);
  return presetsForType(type).find((preset) => workoutExecutionKey(preset.build(paceUnit)) === key)?.id;
}
