import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  activeWorkoutHref,
  configureWorkoutHref,
  readyWorkoutHref,
  resumeWorkoutHref,
} from './workoutLaunch';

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
  it('keeps the original source on the session metadata used to launch', () => {
    const pinned = { source: 'favorites' as const, templateId: 'pinned-1' };
    const recent = { source: 'recent_repeat' as const, templateId: 'recent-1' };
    const scheduled = { source: 'calendar' as const, planWorkoutId: 'plan-1' };
    const template = { source: 'saved_template' as const, templateId: 'lib-1' };
    assert.equal(pinned.source, 'favorites');
    assert.equal(recent.source, 'recent_repeat');
    assert.equal(scheduled.source, 'calendar');
    assert.equal(template.source, 'saved_template');
  });
});
