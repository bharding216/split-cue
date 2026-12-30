import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clearMyWorkoutsSelection,
  markMyWorkoutsOpened,
  markMyWorkoutsWorkoutSelected,
  myWorkoutsStartProps,
} from './myWorkoutsTracking';

describe('myWorkoutsStartProps', () => {
  it('returns nothing when the workout was not selected from My Workouts', () => {
    clearMyWorkoutsSelection();
    assert.deepEqual(myWorkoutsStartProps(), {});
  });

  it('records time from opening My Workouts to starting a selected workout', () => {
    markMyWorkoutsOpened();
    markMyWorkoutsWorkoutSelected();
    const props = myWorkoutsStartProps();
    assert.equal(props.from_my_workouts, true);
    assert.equal(typeof props.time_since_my_workouts_ms, 'number');
    assert.ok((props.time_since_my_workouts_ms as number) >= 0);
    assert.deepEqual(myWorkoutsStartProps(), {});
  });

  it('does not emit start timing after the selection is abandoned', () => {
    markMyWorkoutsOpened();
    markMyWorkoutsWorkoutSelected();
    clearMyWorkoutsSelection();
    assert.deepEqual(myWorkoutsStartProps(), {});
  });
});
