import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkoutDefinition } from './workoutTypes';
import { METERS_PER_KM, METERS_PER_MILE } from './workoutTypes';
import {
  findReusableWorkout,
  hasMeaningfulConfigurationChange,
  isAutoWorkoutName,
  isValidReusableWorkout,
  workoutConfigurationsEqual,
  workoutExecutionKey,
} from './workoutConfiguration';
import {
  dismissDisposition,
  dismissRequiresConfirmation,
  restoreConfigureDraft,
  shouldConfirmPresetReplace,
} from './configureLifecycle';
import { quickStartFactory } from './quickStartFactory';
import { presetsForType } from './quickStartPresets';

function easyRun(overrides: Partial<WorkoutDefinition> = {}): WorkoutDefinition {
  return {
    id: overrides.id ?? 'w1',
    name: overrides.name ?? 'Easy Run',
    blocks: overrides.blocks ?? [
      {
        id: 'seg-1',
        blockType: 'segment',
        segmentType: 'run',
        label: 'Easy Run',
        target: { type: 'time', durationSeconds: 1800 },
        intensity: 'easy',
      },
    ],
    createdAt: overrides.createdAt ?? 1,
    updatedAt: overrides.updatedAt ?? 1,
    ...overrides,
  };
}

describe('workout configuration identity', () => {
  it('treats rebuilt presets with new block ids as the same configuration', () => {
    const factory = quickStartFactory('tempo');
    const preset = presetsForType('tempo').find((item) => item.id === 'tempo_20')!.build();
    const rebuilt = presetsForType('tempo').find((item) => item.id === 'tempo_20')!.build();
    assert.equal(workoutConfigurationsEqual(factory, preset), true);
    assert.equal(workoutConfigurationsEqual(preset, rebuilt), true);
    assert.equal(hasMeaningfulConfigurationChange(rebuilt, factory), false);
  });

  it('treats switching away and back to a preset as unchanged from that preset', () => {
    const original = presetsForType('tempo').find((item) => item.id === 'tempo_20')!.build();
    const progressive = presetsForType('tempo').find((item) => item.id === 'tempo_progressive')!.build();
    const restored = presetsForType('tempo').find((item) => item.id === 'tempo_20')!.build();
    assert.equal(hasMeaningfulConfigurationChange(progressive, original), true);
    assert.equal(hasMeaningfulConfigurationChange(restored, original), false);
    assert.equal(dismissDisposition(restored, original), 'leave');
    assert.equal(dismissDisposition(progressive, progressive), 'leave');
  });

  it('normalizes equivalent distances expressed in miles or kilometers', () => {
    const fiveK = easyRun({
      name: 'Distance Run',
      targetDistanceMeters: 5 * METERS_PER_KM,
      blocks: [
        {
          id: 'a',
          blockType: 'segment',
          segmentType: 'run',
          target: { type: 'distance', distanceMeters: Math.round(5 * METERS_PER_KM) },
        },
      ],
    });
    const sameFromKmEntry = easyRun({
      name: 'Distance Run',
      targetDistanceMeters: 5000,
      blocks: [
        {
          id: 'b',
          blockType: 'segment',
          segmentType: 'run',
          target: { type: 'distance', distanceMeters: 5000 },
        },
      ],
    });
    const threePointOneMiles = Math.round(3.1 * METERS_PER_MILE);
    assert.equal(workoutExecutionKey(fiveK), workoutExecutionKey(sameFromKmEntry));
    assert.notEqual(threePointOneMiles, 5000);
  });

  it('preserves half-meter race distances in configuration identity', () => {
    const half = easyRun({
      name: 'Half marathon',
      targetDistanceMeters: 21097.5,
      blocks: [
        {
          id: 'a',
          blockType: 'segment',
          segmentType: 'run',
          target: { type: 'distance', distanceMeters: 21097.5 },
        },
      ],
    });
    const same = easyRun({
      name: 'Half marathon',
      targetDistanceMeters: 21097.5,
      blocks: [
        {
          id: 'b',
          blockType: 'segment',
          segmentType: 'run',
          target: { type: 'distance', distanceMeters: 21097.5 },
        },
      ],
    });
    assert.equal(workoutExecutionKey(half), workoutExecutionKey(same));
    assert.match(workoutExecutionKey(half), /21097\.5/);
  });

  it('treats missing optional defaults as equivalent to their effective values', () => {
    const implicit = easyRun({ activityType: undefined, targetDistanceMeters: 0 });
    const explicit = easyRun({ activityType: 'running', targetDistanceMeters: undefined });
    assert.equal(workoutExecutionKey(implicit), workoutExecutionKey(explicit));
  });

  it('keeps different durations distinct', () => {
    const thirty = easyRun();
    const thirtyOne = easyRun({
      blocks: [
        {
          id: 'seg-1',
          blockType: 'segment',
          segmentType: 'run',
          label: 'Easy Run',
          target: { type: 'time', durationSeconds: 1860 },
          intensity: 'easy',
        },
      ],
    });
    assert.equal(hasMeaningfulConfigurationChange(thirtyOne, thirty), true);
    assert.equal(dismissDisposition(thirtyOne, thirty), 'retain');
  });

  it('does not treat a restored original value as a meaningful change', () => {
    const baseline = easyRun();
    const edited = easyRun({
      blocks: [
        {
          id: 'other',
          blockType: 'segment',
          segmentType: 'run',
          label: 'Easy Run',
          target: { type: 'time', durationSeconds: 2700 },
          intensity: 'easy',
        },
      ],
    });
    const restored = easyRun({ id: 'draft' });
    assert.equal(dismissDisposition(edited, baseline), 'retain');
    assert.equal(dismissDisposition(restored, baseline), 'leave');
  });

  it('leaves an unchanged Easy 30 preset without retaining a workout', () => {
    const easy30 = presetsForType('easy_run').find((item) => item.id === 'easy_30')!.build();
    const rebuilt = presetsForType('easy_run').find((item) => item.id === 'easy_30')!.build();
    assert.equal(dismissDisposition(rebuilt, easy30), 'leave');
  });

  it('retains an interval structure change', () => {
    const intervals = presetsForType('intervals').find((item) => item.id === 'intervals_6x400')!.build();
    const edited = {
      ...intervals,
      blocks: intervals.blocks.map((block) =>
        block.blockType === 'repeat' ? { ...block, repetitions: 8 } : block,
      ),
    };
    assert.equal(dismissDisposition(edited, intervals), 'retain');
  });

  it('retains a duration change from Easy 30 to 45 minutes', () => {
    const easy30 = presetsForType('easy_run').find((item) => item.id === 'easy_30')!.build();
    const easy45 = {
      ...easy30,
      blocks: easy30.blocks.map((block) =>
        block.blockType === 'segment'
          ? { ...block, target: { type: 'time' as const, durationSeconds: 2700 } }
          : block,
      ),
    };
    assert.equal(dismissDisposition(easy45, easy30), 'retain');
  });

  it('rejects incomplete configurations as reusable workouts', () => {
    assert.equal(isValidReusableWorkout(easyRun({ blocks: [] })), false);
    assert.equal(
      isValidReusableWorkout(
        easyRun({
          blocks: [
            {
              id: 'seg-1',
              blockType: 'segment',
              segmentType: 'run',
              target: { type: 'time', durationSeconds: 0 },
            },
          ],
        }),
      ),
      false,
    );
    assert.equal(dismissDisposition(easyRun({ blocks: [] }), easyRun()), 'draft');
  });

  it('asks for confirmation only when a recurring calendar edit would be retained', () => {
    const baseline = easyRun();
    const edited = easyRun({
      blocks: [
        {
          id: 'seg-1',
          blockType: 'segment',
          segmentType: 'run',
          label: 'Easy Run',
          target: { type: 'time', durationSeconds: 2700 },
          intensity: 'easy',
        },
      ],
    });
    assert.equal(
      dismissRequiresConfirmation({
        current: edited,
        baseline,
        isRecurringOccurrence: true,
        planWorkoutId: 'plan-1',
      }),
      true,
    );
    assert.equal(
      dismissRequiresConfirmation({
        current: baseline,
        baseline,
        isRecurringOccurrence: true,
        planWorkoutId: 'plan-1',
      }),
      false,
    );
    assert.equal(
      dismissRequiresConfirmation({
        current: edited,
        baseline,
        isRecurringOccurrence: false,
        planWorkoutId: 'plan-1',
      }),
      false,
    );
    assert.equal(
      dismissRequiresConfirmation({
        current: easyRun({ blocks: [] }),
        baseline,
        isRecurringOccurrence: true,
        planWorkoutId: 'plan-1',
      }),
      false,
    );
  });

  it('ignores library metadata when comparing configurations', () => {
    const a = easyRun({ id: 'a', createdAt: 10, lastUsedAt: 20, isFavorite: true, pinnedAt: 5 });
    const b = easyRun({ id: 'b', createdAt: 30, lastUsedAt: 40, isFavorite: false });
    assert.equal(workoutConfigurationsEqual(a, b), true);
  });
});

describe('findReusableWorkout', () => {
  it('reuses an auto-named equivalent even when the generated names differ', () => {
    const existing = easyRun({
      id: 'saved',
      name: 'Easy 45',
      blocks: [
        {
          id: 'seg',
          blockType: 'segment',
          segmentType: 'run',
          label: 'Easy Run',
          target: { type: 'time', durationSeconds: 2700 },
          intensity: 'easy',
        },
      ],
    });
    const candidate = easyRun({
      id: 'draft',
      name: 'Easy Run',
      blocks: [
        {
          id: 'other',
          blockType: 'segment',
          segmentType: 'run',
          label: 'Easy Run',
          target: { type: 'time', durationSeconds: 2700 },
          intensity: 'easy',
        },
      ],
    });
    assert.equal(isAutoWorkoutName('Easy Run'), true);
    assert.equal(findReusableWorkout([existing], candidate)?.id, 'saved');
  });

  it('keeps explicitly named workouts distinct from auto-named equivalents', () => {
    const named = easyRun({ id: 'named', name: 'Sunday long run' });
    const candidate = easyRun({ id: 'draft', name: 'Easy Run' });
    assert.equal(findReusableWorkout([named], candidate), undefined);
  });

  it('reuses a workout when the explicit name matches', () => {
    const named = easyRun({ id: 'named', name: 'Sunday long run' });
    const candidate = easyRun({ id: 'draft', name: 'Sunday long run' });
    assert.equal(findReusableWorkout([named], candidate)?.id, 'named');
  });

  it('does not treat copied names as automatic', () => {
    assert.equal(isAutoWorkoutName('Easy Run (copy)'), false);
  });
});

describe('restoreConfigureDraft', () => {
  it('restores a meaningfully customized draft after an interruption', () => {
    const loaded = easyRun({ id: 'loaded' });
    const customized = easyRun({
      id: 'draft',
      blocks: [
        {
          id: 'seg-2',
          blockType: 'segment',
          segmentType: 'run',
          label: 'Easy Run',
          target: { type: 'time', durationSeconds: 2700 },
          intensity: 'easy',
        },
      ],
    });
    const restored = restoreConfigureDraft(loaded, { workout: customized, baseline: loaded });
    assert.equal(restored.workout.blocks[0].blockType === 'segment' && restored.workout.blocks[0].target.type === 'time'
      ? restored.workout.blocks[0].target.durationSeconds
      : null, 2700);
  });

  it('ignores a draft that matches the baseline', () => {
    const loaded = easyRun({ id: 'loaded' });
    const restored = restoreConfigureDraft(loaded, { workout: easyRun({ id: 'draft' }), baseline: loaded });
    assert.equal(restored.workout.id, 'loaded');
  });

  it('keeps the last-used workout when a leftover draft is from an older baseline', () => {
    const factory = easyRun({ id: 'factory' });
    const previousEdit = easyRun({
      id: 'old-draft',
      blocks: [
        {
          id: 'seg-2',
          blockType: 'segment',
          segmentType: 'run',
          label: 'Easy Run',
          target: { type: 'time', durationSeconds: 2400 },
          intensity: 'easy',
        },
      ],
    });
    const latest = easyRun({
      id: 'latest',
      blocks: [
        {
          id: 'seg-3',
          blockType: 'segment',
          segmentType: 'run',
          label: 'Easy Run',
          target: { type: 'time', durationSeconds: 2700 },
          intensity: 'easy',
        },
      ],
    });
    const restored = restoreConfigureDraft(latest, { workout: previousEdit, baseline: factory });
    assert.equal(restored.workout.id, 'latest');
    assert.equal(
      restored.workout.blocks[0].blockType === 'segment' && restored.workout.blocks[0].target.type === 'time'
        ? restored.workout.blocks[0].target.durationSeconds
        : null,
      2700,
    );
  });
});

describe('shouldConfirmPresetReplace', () => {
  it('asks before a preset replaces a customized workout', () => {
    const baseline = presetsForType('tempo').find((item) => item.id === 'tempo_20')!.build();
    const customized = {
      ...baseline,
      blocks: baseline.blocks.map((block) =>
        block.blockType === 'segment' && block.label === 'Tempo'
          ? { ...block, target: { type: 'time' as const, durationSeconds: 1500 } }
          : block,
      ),
    };
    assert.equal(shouldConfirmPresetReplace(customized, baseline), true);
  });

  it('lets an unchanged preset switch without confirmation', () => {
    const baseline = presetsForType('tempo').find((item) => item.id === 'tempo_20')!.build();
    const rebuilt = presetsForType('tempo').find((item) => item.id === 'tempo_20')!.build();
    assert.equal(shouldConfirmPresetReplace(rebuilt, baseline), false);
  });
});
