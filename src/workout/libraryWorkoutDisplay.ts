/**
 * Compact list copy for My Workouts rows.
 * Enough to recognize a workout without opening it.
 */

import { classifyWorkout } from './segmentActivity';
import {
  categorizeWorkout,
  flattenWorkout,
  formatDistanceShort,
  formatTime,
  hasDistanceFeature,
  totalWorkoutDistanceMeters,
  totalWorkoutSeconds,
  type RepeatGroup,
  type Segment,
  type WorkoutDefinition,
} from './workoutTypes';

const CATEGORY_LABELS: Record<string, string> = {
  easy: 'Easy run',
  tempo: 'Tempo run',
  intervals: 'Intervals',
  long_run: 'Long run',
  race: 'Race',
  other: 'Workout',
};

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const next = x % y;
    x = y;
    y = next;
  }
  return x || 1;
}

function formatLibraryDistance(meters: number, unit: 'minPerMile' | 'minPerKm'): string {
  if (meters > 0 && meters < 1000) return `${Math.round(meters)} m`;
  return formatDistanceShort(meters, unit);
}

function firstRepeatGroup(workout: WorkoutDefinition): RepeatGroup | undefined {
  return workout.blocks.find(
    (block): block is RepeatGroup => block.blockType === 'repeat' && block.repetitions > 1,
  );
}

function innerSegment(
  group: RepeatGroup,
  predicate: (segment: Segment) => boolean,
): Segment | undefined {
  return group.blocks.find(
    (block): block is Segment => block.blockType === 'segment' && predicate(block),
  );
}

function isWalkSegment(segment: Segment): boolean {
  return (
    segment.segmentType === 'walk' ||
    (segment.segmentType === 'recovery' && /\bwalk\b/i.test(segment.label ?? ''))
  );
}

function runWalkRatio(workout: WorkoutDefinition): string | null {
  const group = firstRepeatGroup(workout);
  if (!group) return null;
  const run = innerSegment(group, (segment) => segment.segmentType === 'run');
  const walk = innerSegment(group, isWalkSegment);
  if (!run || !walk) return null;
  if (run.target.type !== 'time' || walk.target.type !== 'time') return null;
  const runSeconds = run.target.durationSeconds ?? 0;
  const walkSeconds = walk.target.durationSeconds ?? 0;
  if (runSeconds <= 0 || walkSeconds <= 0) return null;
  const divisor = gcd(runSeconds, walkSeconds);
  return `${runSeconds / divisor}:${walkSeconds / divisor}`;
}

function intervalStructure(
  workout: WorkoutDefinition,
  unit: 'minPerMile' | 'minPerKm',
): string | null {
  const group = firstRepeatGroup(workout);
  if (!group) return null;
  const work = innerSegment(group, (segment) => segment.segmentType === 'run')
    ?? innerSegment(group, () => true);
  if (!work) return null;
  if (work.target.type === 'distance' && work.target.distanceMeters) {
    return `${group.repetitions} \u00d7 ${formatLibraryDistance(work.target.distanceMeters, unit)}`;
  }
  if (work.target.type === 'time' && work.target.durationSeconds) {
    return `${group.repetitions} \u00d7 ${formatTime(work.target.durationSeconds)}`;
  }
  return `${group.repetitions} repeats`;
}

function isOpenEnded(workout: WorkoutDefinition): boolean {
  const intervals = flattenWorkout(workout);
  return (
    intervals.length > 0 &&
    intervals.every(
      (interval) => interval.openEnded || (!interval.durationSeconds && !interval.distanceMeters),
    )
  );
}

function durationOrDistance(
  workout: WorkoutDefinition,
  unit: 'minPerMile' | 'minPerKm',
): string | null {
  const meters = hasDistanceFeature(workout) ? totalWorkoutDistanceMeters(workout) : null;
  const seconds = totalWorkoutSeconds(workout);
  const timeLabel = seconds > 0 ? `${Math.round(seconds / 60)} min` : null;
  const distanceLabel = meters ? formatLibraryDistance(meters, unit) : null;

  if (timeLabel && distanceLabel) return `${timeLabel} + ${distanceLabel}`;
  if (distanceLabel) return distanceLabel;
  if (timeLabel) return timeLabel;
  if (isOpenEnded(workout)) return 'Open-ended';
  return null;
}

/** User-facing workout type for the list row. */
export function libraryWorkoutTypeLabel(workout: WorkoutDefinition): string {
  const classification = classifyWorkout(workout);
  if (classification === 'indoor_cycling') return 'Indoor bike';
  if (classification === 'walking') return 'Walk';
  if (classification === 'strength') return 'Strength';
  if (classification === 'multisport') return 'Multisport';
  if (runWalkRatio(workout)) return 'Run / walk';
  if (isOpenEnded(workout) && flattenWorkout(workout).length === 1) return 'Free run';
  return CATEGORY_LABELS[categorizeWorkout(workout)] ?? 'Workout';
}

/** Duration, distance, interval structure, or run/walk ratio. */
export function libraryWorkoutConfigSummary(
  workout: WorkoutDefinition,
  unit: 'minPerMile' | 'minPerKm',
): string {
  const ratio = runWalkRatio(workout);
  const duration = durationOrDistance(workout, unit);
  if (ratio) {
    return duration ? `${duration} \u00b7 ${ratio}` : ratio;
  }

  const structure = intervalStructure(workout, unit);
  if (structure) return structure;

  return duration ?? libraryWorkoutTypeLabel(workout);
}

/** Second line: configuration summary and workout type. */
export function libraryWorkoutSubtitle(
  workout: WorkoutDefinition,
  unit: 'minPerMile' | 'minPerKm',
): string {
  const summary = libraryWorkoutConfigSummary(workout, unit);
  const type = libraryWorkoutTypeLabel(workout);
  if (!summary || summary === type) return type;
  return `${summary} \u00b7 ${type}`;
}
