import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CompletedWorkout } from './workoutTypes';
import {
  canExportCompletedWorkout,
  tcxSportForClassification,
  stravaSportForClassification,
} from './activityExport';
import { tcxSport } from '../strava/tcxBuilder';

function completed(activityType?: CompletedWorkout['activityType']): CompletedWorkout {
  return {
    id: 'c',
    workoutId: 'w',
    workoutName: 'Workout',
    completedAt: 1,
    totalDurationMs: 1000,
    activityType,
  };
}

test('running and indoor cycling remain exportable', () => {
  assert.equal(canExportCompletedWorkout(completed()), true);
  assert.equal(canExportCompletedWorkout(completed('indoor_cycling')), true);
  assert.equal(canExportCompletedWorkout(completed('walking')), true);
});

test('mixed and strength workouts are not exported as a single sport', () => {
  assert.equal(canExportCompletedWorkout(completed('multisport')), false);
  assert.equal(canExportCompletedWorkout(completed('strength')), false);
});

test('existing TCX sport mapping for indoor cycling is preserved', () => {
  assert.equal(tcxSport('indoor_cycling'), 'Biking');
  assert.equal(tcxSportForClassification('indoor_cycling'), 'Biking');
  assert.equal(stravaSportForClassification('walking')?.sportType, 'Walk');
  assert.equal(tcxSportForClassification('walking'), 'Other');
});
