import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, type WorkoutDefinition } from './workoutTypes';
import {
  audioReadinessView,
  editWorkoutDestination,
  gpsReadinessView,
  heartRateReadinessView,
  preWorkoutOverview,
  preWorkoutTitle,
} from './preWorkoutModel';

function easyRun(): WorkoutDefinition {
  return {
    id: 'easy',
    name: 'Easy 45',
    category: 'easy',
    createdAt: 1,
    updatedAt: 1,
    blocks: [
      {
        id: 'run',
        blockType: 'segment',
        segmentType: 'run',
        intensity: 'easy',
        target: { type: 'time', durationSeconds: 45 * 60 },
      },
    ],
  };
}

function openRide(): WorkoutDefinition {
  return {
    id: 'ride',
    name: 'Indoor ride',
    activityType: 'indoor_cycling',
    createdAt: 1,
    updatedAt: 1,
    blocks: [
      {
        id: 'ride',
        blockType: 'segment',
        segmentType: 'run',
        target: { type: 'manual' },
      },
    ],
  };
}

describe('pre-workout overview', () => {
  it('titles a run as ready to run', () => {
    assert.equal(preWorkoutTitle(easyRun()), 'Ready to run');
  });

  it('titles indoor cycling as ready to ride', () => {
    assert.equal(preWorkoutTitle(openRide()), 'Ready to ride');
  });

  it('summarizes duration and type for a timed run', () => {
    const overview = preWorkoutOverview(easyRun(), 'minPerMile');
    assert.equal(overview.name, 'Easy 45');
    assert.equal(overview.primaryTarget, '45 min');
    assert.match(overview.summary, /Easy run/);
    assert.match(overview.summary, /Outdoor run/);
  });

  it('does not invent a duration for an open-ended ride', () => {
    const overview = preWorkoutOverview(openRide(), 'minPerMile');
    assert.equal(overview.primaryTarget, 'Open-ended');
    assert.equal(overview.environmentLabel, 'Indoor bike');
  });
});

describe('readiness indicators', () => {
  it('shows GPS for an outdoor run and hides it for indoor cycling', () => {
    const outdoor = gpsReadinessView({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      locationAccess: 'granted',
      gpsStatus: 'acquiring',
    });
    const indoor = gpsReadinessView({
      workout: openRide(),
      settings: DEFAULT_SETTINGS,
      locationAccess: 'granted',
      gpsStatus: 'ready',
    });
    assert.equal(outdoor.visible, true);
    assert.equal(outdoor.label, 'Acquiring signal');
    assert.equal(indoor.visible, false);
  });

  it('reports permission required without blocking forever', () => {
    const askable = gpsReadinessView({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      locationAccess: 'askable',
      gpsStatus: 'off',
    });
    const blocked = gpsReadinessView({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      locationAccess: 'blocked',
      gpsStatus: 'off',
    });
    assert.equal(askable.status, 'permission_required');
    assert.equal(askable.canStart, true);
    assert.equal(askable.recovery, 'allow');
    assert.equal(blocked.canStart, true);
    assert.equal(blocked.recovery, 'settings');
  });

  it('allows start while GPS is still acquiring', () => {
    const view = gpsReadinessView({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      locationAccess: 'granted',
      gpsStatus: 'acquiring',
    });
    assert.equal(view.canStart, true);
    assert.match(view.detail ?? '', /start now/i);
  });

  it('maps heart rate connection states without blocking start', () => {
    assert.equal(
      heartRateReadinessView({
        workout: easyRun(),
        devicePaired: true,
        connection: 'connecting',
      }).label,
      'Connecting',
    );
    assert.equal(
      heartRateReadinessView({
        workout: easyRun(),
        devicePaired: true,
        connection: 'connected',
      }).label,
      'Connected',
    );
    assert.equal(
      heartRateReadinessView({
        workout: easyRun(),
        devicePaired: false,
        connection: 'off',
      }).label,
      'Not connected',
    );
  });

  it('reflects audio guidance from the current configuration', () => {
    assert.equal(audioReadinessView(DEFAULT_SETTINGS).label, 'On');
    assert.equal(audioReadinessView({ ...DEFAULT_SETTINGS, audioCueMode: 'silent' }).label, 'Off');
  });
});

describe('edit destination', () => {
  it('returns indoor quick-start rides to the bike configuration screen', () => {
    assert.equal(editWorkoutDestination(openRide(), 'quick_start'), '/workout/indoor-bike');
  });

  it('returns other workouts to configure with the same id', () => {
    assert.deepEqual(editWorkoutDestination(easyRun(), 'favorites'), {
      pathname: '/workout/configure',
      params: { id: 'easy' },
    });
  });

  it('keeps indoor bike interval templates on the configure screen', () => {
    const intervals: WorkoutDefinition = {
      id: 'bike-intervals',
      name: 'Bike intervals',
      activityType: 'indoor_cycling',
      createdAt: 1,
      updatedAt: 1,
      blocks: [
        { id: 'wu', blockType: 'segment', segmentType: 'bike', activityType: 'indoor_cycling', target: { type: 'time', durationSeconds: 300 } },
        { id: 'cd', blockType: 'segment', segmentType: 'bike', activityType: 'indoor_cycling', target: { type: 'time', durationSeconds: 300 } },
      ],
    };
    assert.deepEqual(editWorkoutDestination(intervals, 'quick_start'), {
      pathname: '/workout/configure',
      params: { id: 'bike-intervals' },
    });
  });
});
