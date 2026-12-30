import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_DURATION_SECONDS,
  combineDuration,
  displayDurationFields,
  durationPresetsFor,
  durationSecondsFromFields,
  parseDurationFields,
  resolveDurationQuickStartType,
  sanitizeDurationDigits,
  splitDuration,
} from './durationInput';
import type { WorkoutDefinition } from './workoutTypes';

describe('splitDuration', () => {
  it('keeps minutes above 59 instead of converting to hours', () => {
    assert.deepEqual(splitDuration(73 * 60), { minutes: 73, seconds: 0 });
    assert.deepEqual(splitDuration(120 * 60 + 15), { minutes: 120, seconds: 15 });
  });

  it('splits leftover seconds', () => {
    assert.deepEqual(splitDuration(90), { minutes: 1, seconds: 30 });
    assert.deepEqual(splitDuration(45), { minutes: 0, seconds: 45 });
  });
});

describe('displayDurationFields', () => {
  it('shows 73 minutes as 73 and 00', () => {
    assert.deepEqual(displayDurationFields(73 * 60), { minutesText: '73', secondsText: '00' });
  });

  it('does not rewrite a stored zero duration as one second', () => {
    assert.deepEqual(displayDurationFields(0), { minutesText: '0', secondsText: '00' });
  });
});

describe('sanitizeDurationDigits', () => {
  it('keeps only digits and respects max length', () => {
    assert.equal(sanitizeDurationDigits('7a3', 4), '73');
    assert.equal(sanitizeDurationDigits('1200', 4), '1200');
    assert.equal(sanitizeDurationDigits('12345', 4), '1234');
  });
});

describe('parseDurationFields', () => {
  it('accepts a typed 73-minute duration', () => {
    const parsed = parseDurationFields('73', '00', 30 * 60);
    assert.equal(parsed.seconds, 73 * 60);
    assert.equal(parsed.minutesText, '73');
    assert.equal(parsed.secondsText, '00');
  });

  it('accepts 60, 75, 90, and 120 minutes without hours', () => {
    assert.equal(parseDurationFields('60', '0', 1800).seconds, 3600);
    assert.equal(parseDurationFields('75', '', 1800).seconds, 75 * 60);
    assert.equal(parseDurationFields('90', '00', 1800).seconds, 90 * 60);
    assert.equal(parseDurationFields('120', '00', 1800).seconds, 120 * 60);
  });

  it('carries seconds above 59 into minutes', () => {
    const parsed = parseDurationFields('0', '90', 60);
    assert.equal(parsed.seconds, 90);
    assert.equal(parsed.minutesText, '1');
    assert.equal(parsed.secondsText, '30');
  });

  it('rejects a zero duration and restores the previous value', () => {
    const parsed = parseDurationFields('0', '00', 1800);
    assert.equal(parsed.seconds, null);
    assert.equal(parsed.minutesText, '30');
    assert.equal(parsed.secondsText, '00');
  });

  it('strips invalid characters before parsing', () => {
    assert.equal(parseDurationFields('7x3', '0', 60).seconds, 73 * 60);
  });

  it('clamps durations longer than 24 hours', () => {
    const parsed = parseDurationFields('2000', '00', 1800);
    assert.equal(parsed.seconds, MAX_DURATION_SECONDS);
  });

  it('combines minutes and seconds into stored seconds', () => {
    assert.equal(combineDuration(2, 30), 150);
  });

  it('reads a typed 73 without rewriting in-progress seconds', () => {
    assert.equal(durationSecondsFromFields('73', '00'), 73 * 60);
    assert.equal(durationSecondsFromFields('0', '90'), 90);
    assert.equal(durationSecondsFromFields('0', '00'), null);
  });
});

describe('durationPresetsFor', () => {
  it('uses easy-run presets for easy run work segments', () => {
    assert.deepEqual(
      durationPresetsFor({ segmentType: 'run', category: 'easy' }).map((p) => p.label),
      ['20 min', '30 min', '45 min', '60 min'],
    );
  });

  it('uses long-run presets for long runs', () => {
    assert.deepEqual(
      durationPresetsFor({ segmentType: 'run', category: 'long_run' }).map((p) => p.seconds),
      [60 * 60, 75 * 60, 90 * 60, 120 * 60],
    );
  });

  it('uses tempo presets for tempo work segments', () => {
    assert.deepEqual(
      durationPresetsFor({ segmentType: 'run', category: 'tempo' }).map((p) => p.label),
      ['10 min', '15 min', '20 min', '30 min'],
    );
  });

  it('uses interval presets for interval work segments', () => {
    assert.deepEqual(
      durationPresetsFor({ segmentType: 'run', category: 'intervals' }).map((p) => p.seconds),
      [30, 60, 120, 180],
    );
  });

  it('uses recovery presets for recovery and rest segments', () => {
    assert.deepEqual(
      durationPresetsFor({ segmentType: 'recovery', category: 'intervals' }).map((p) => p.label),
      ['30s', '60s', '90s', '2 min'],
    );
    assert.deepEqual(
      durationPresetsFor({ segmentType: 'rest', category: 'easy' }).map((p) => p.seconds),
      [30, 60, 90, 120],
    );
  });

  it('uses warmup and cooldown presets even on interval workouts', () => {
    assert.deepEqual(
      durationPresetsFor({ segmentType: 'warmup', category: 'intervals' }).map((p) => p.seconds),
      [5 * 60, 10 * 60, 15 * 60, 20 * 60],
    );
    assert.deepEqual(
      durationPresetsFor({ segmentType: 'cooldown', category: 'tempo' }).map((p) => p.seconds),
      [5 * 60, 10 * 60, 15 * 60],
    );
  });

  it('uses short presets for run/walk work segments', () => {
    assert.deepEqual(
      durationPresetsFor({ segmentType: 'run', category: 'easy', quickStartType: 'run_walk' }).map((p) => p.seconds),
      [30, 60, 120, 180],
    );
  });
});

describe('resolveDurationQuickStartType', () => {
  it('keeps an explicit Quick Start type', () => {
    assert.equal(resolveDurationQuickStartType(null, 'tempo'), 'tempo');
  });

  it('infers run/walk from walk segments inside a repeat', () => {
    const workout = {
      id: 'w',
      name: 'Run / Walk',
      blocks: [
        {
          id: 'r',
          blockType: 'repeat',
          repetitions: 8,
          blocks: [
            { id: 'run', blockType: 'segment', segmentType: 'run', target: { type: 'time', durationSeconds: 60 } },
            { id: 'walk', blockType: 'segment', segmentType: 'walk', target: { type: 'time', durationSeconds: 60 } },
          ],
        },
      ],
      createdAt: 0,
      updatedAt: 0,
    } as WorkoutDefinition;
    assert.equal(resolveDurationQuickStartType(workout), 'run_walk');
  });
});
