import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  activeWorkoutHref,
  configureWorkoutHref,
  readyWorkoutHref,
  resumeWorkoutHref,
} from './workoutLaunch';
import { resolveWorkoutSource } from '../analytics/workoutContext';
import { preWorkoutEventProps } from '../analytics/preWorkoutTracking';
import type { WorkoutDefinition } from './workoutTypes';

function workout(id = 'w1'): WorkoutDefinition {
  return {
    id,
    name: 'Easy run',
    createdAt: 1,
    updatedAt: 1,
    blocks: [],
  };
}

describe('workout launch paths', () => {
  it('opens the pre-workout screen for a quick start', () => {
    assert.equal(readyWorkoutHref('abc'), '/workout/ready/abc');
  });

  it('starts the active workout only after countdown', () => {
    assert.equal(activeWorkoutHref('abc'), '/workout/run/abc?autoStart=1');
  });

  it('keeps resume on the run screen', () => {
    assert.equal(resumeWorkoutHref('abc'), '/workout/run/abc?resume=1');
  });

  it('returns editing to configure with the same workout id', () => {
    assert.deepEqual(configureWorkoutHref('abc'), {
      pathname: '/workout/configure',
      params: { id: 'abc' },
    });
  });
});

describe('initiation source preservation', () => {
  it('keeps pinned, recent, scheduled, and template sources', () => {
    assert.equal(resolveWorkoutSource({ source: 'favorites' }), 'favorites');
    assert.equal(resolveWorkoutSource({ source: 'recent_repeat' }), 'recent_repeat');
    assert.equal(resolveWorkoutSource({ source: 'calendar', planWorkoutId: 'p1' }), 'calendar');
    assert.equal(resolveWorkoutSource({ source: 'saved_template', templateId: 't1' }), 'saved_template');
  });

  it('attaches the original source to pre-workout events', () => {
    const props = preWorkoutEventProps(workout(), {
      source: 'favorites',
      templateId: 'pinned-1',
    });
    assert.equal(props.workout_source, 'favorites');
    assert.equal(props.template_id, 'pinned-1');
  });
});
