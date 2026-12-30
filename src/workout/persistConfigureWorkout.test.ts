import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { WorkoutDefinition } from './workoutTypes';
import {
  findMatchingWorkout,
  resolveConfigurePersistence,
  resolveConfigurePinState,
  resolveUnpinWorkout,
  workoutConfigurationKey,
} from './configurePersistence';

function workout(overrides: Partial<WorkoutDefinition> = {}): WorkoutDefinition {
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

function editedEasyRun(id = 'draft'): WorkoutDefinition {
  return workout({
    id,
    blocks: [
      {
        id: 'seg-1',
        blockType: 'segment',
        segmentType: 'run',
        label: 'Easy Run',
        target: { type: 'time', durationSeconds: 2400 },
        intensity: 'easy',
      },
    ],
  });
}

describe('workoutConfigurationKey', () => {
  it('ignores identity fields and block ids', () => {
    const a = workout({ id: 'a', createdAt: 10, updatedAt: 20 });
    const b = workout({
      id: 'b',
      createdAt: 30,
      updatedAt: 40,
      blocks: [
        {
          id: 'other-seg',
          blockType: 'segment',
          segmentType: 'run',
          label: 'Easy Run',
          target: { type: 'time', durationSeconds: 1800 },
          intensity: 'easy',
        },
      ],
    });
    assert.equal(workoutConfigurationKey(a), workoutConfigurationKey(b));
  });

  it('treats a duration change as a different configuration', () => {
    assert.notEqual(workoutConfigurationKey(workout()), workoutConfigurationKey(editedEasyRun()));
  });
});

describe('resolveConfigurePersistence', () => {
  it('creates a library workout when none exists', () => {
    const { library, result } = resolveConfigurePersistence([], { workout: workout({ id: 'draft' }) }, 100);
    assert.equal(result.created, true);
    assert.equal(result.reused, false);
    assert.equal(library.length, 1);
    assert.equal(result.workout.name, 'Easy Run');
    assert.notEqual(result.workout.id, 'draft');
    assert.equal(result.workout.isFavorite, undefined);
  });

  it('reuses an unchanged matching workout instead of creating a duplicate', () => {
    const existing = workout({ id: 'saved' });
    const draft = workout({
      id: 'draft',
      blocks: [
        {
          id: 'new-seg',
          blockType: 'segment',
          segmentType: 'run',
          label: 'Easy Run',
          target: { type: 'time', durationSeconds: 1800 },
          intensity: 'easy',
        },
      ],
    });
    const { library, result } = resolveConfigurePersistence([existing], { workout: draft }, 100);
    assert.equal(result.reused, true);
    assert.equal(result.created, false);
    assert.equal(result.workout.id, 'saved');
    assert.equal(library.length, 1);
  });

  it('does not overwrite a pinned workout when the session configuration changed', () => {
    const existing = workout({ id: 'saved', isFavorite: true, pinnedAt: 5 });
    const { library, result } = resolveConfigurePersistence(
      [existing],
      { workout: editedEasyRun(), templateId: 'saved' },
      100,
    );
    assert.equal(result.created, true);
    assert.notEqual(result.workout.id, 'saved');
    assert.equal(result.workout.isFavorite, undefined);
    assert.equal(library.length, 2);
    const original = library.find((item) => item.id === 'saved');
    assert.equal(original?.isFavorite, true);
    assert.equal(
      original?.blocks[0].blockType === 'segment' && original.blocks[0].target.type === 'time'
        ? original.blocks[0].target.durationSeconds
        : null,
      1800,
    );
  });

  it('reuses an equivalent modified configuration instead of creating another copy', () => {
    const original = workout({ id: 'saved', isFavorite: true, pinnedAt: 5 });
    const equivalent = editedEasyRun('existing-60');
    const { library, result } = resolveConfigurePersistence(
      [original, equivalent],
      { workout: editedEasyRun(), templateId: 'saved' },
      100,
    );
    assert.equal(result.reused, true);
    assert.equal(result.workout.id, 'existing-60');
    assert.equal(library.length, 2);
    assert.equal(library.find((item) => item.id === 'saved')?.isFavorite, true);
  });

  it('pins a modified session configuration without inheriting the original pin', () => {
    const existing = workout({ id: 'saved', isFavorite: true, pinnedAt: 5 });
    const { library, result } = resolveConfigurePersistence(
      [existing],
      { workout: editedEasyRun(), templateId: 'saved', pin: true },
      100,
    );
    assert.equal(result.created, true);
    assert.notEqual(result.workout.id, 'saved');
    assert.equal(result.workout.isFavorite, true);
    const original = library.find((item) => item.id === 'saved');
    assert.equal(original?.isFavorite, true);
    assert.equal(
      original?.blocks[0].blockType === 'segment' && original.blocks[0].target.type === 'time'
        ? original.blocks[0].target.durationSeconds
        : null,
      1800,
    );
  });

  it('pins a reused workout without creating a second definition', () => {
    const existing = workout({ id: 'saved' });
    const { library, result } = resolveConfigurePersistence(
      [existing],
      { workout: workout({ id: 'draft' }), pin: true },
      100,
    );
    assert.equal(result.workout.id, 'saved');
    assert.equal(result.workout.isFavorite, true);
    assert.equal(result.workout.pinnedAt, 100);
    assert.equal(library.length, 1);
  });

  it('does not pin when starting or scheduling', () => {
    const { result } = resolveConfigurePersistence(
      [],
      { workout: workout({ id: 'draft' }), pin: false },
      100,
    );
    assert.equal(result.workout.isFavorite, undefined);
  });

  it('keeps a pinned workout pinned when starting it unchanged', () => {
    const existing = workout({ id: 'saved', isFavorite: true, pinnedAt: 5 });
    const { result } = resolveConfigurePersistence(
      [existing],
      { workout: existing, templateId: 'saved' },
      100,
    );
    assert.equal(result.workout.isFavorite, true);
    assert.equal(result.workout.id, 'saved');
  });

  it('does not change lastUsedAt when pinning or scheduling an existing workout', () => {
    const existing = workout({ id: 'saved', lastUsedAt: 40, createdAt: 10, updatedAt: 20 });
    const pinned = resolveConfigurePersistence(
      [existing],
      { workout: existing, templateId: 'saved', pin: true },
      100,
    );
    assert.equal(pinned.result.workout.lastUsedAt, 40);

    const scheduled = resolveConfigurePersistence(
      [existing],
      { workout: existing, templateId: 'saved' },
      100,
    );
    assert.equal(scheduled.result.workout.lastUsedAt, 40);
    assert.equal(scheduled.result.reused, true);
  });

  it('finds a match across the library', () => {
    const existing = workout({ id: 'saved' });
    assert.equal(findMatchingWorkout([existing], workout({ id: 'draft' }))?.id, 'saved');
  });

  it('reuses an equivalent auto-named workout with a different generated name', () => {
    const existing = workout({ id: 'saved', name: 'Easy 45' });
    const candidate = workout({ id: 'draft', name: 'Easy Run' });
    const { library, result } = resolveConfigurePersistence([existing], { workout: candidate }, 100);
    assert.equal(result.reused, true);
    assert.equal(result.workout.id, 'saved');
    assert.equal(library.length, 1);
  });

  it('does not merge an explicitly named workout into an auto-named equivalent', () => {
    const existing = workout({ id: 'saved', name: 'Easy Run' });
    const candidate = workout({ id: 'draft', name: 'Sunday long run' });
    const { library, result } = resolveConfigurePersistence([existing], { workout: candidate }, 100);
    assert.equal(result.created, true);
    assert.equal(library.length, 2);
    assert.equal(library.find((item) => item.id === 'saved')?.name, 'Easy Run');
  });

  it('does not persist an incomplete configuration', () => {
    assert.throws(() => {
      resolveConfigurePersistence([], { workout: workout({ blocks: [] }) }, 100);
    });
  });
});

describe('resolveConfigurePinState', () => {
  it('shows Unpin for a pinned source workout even after a temporary duration change', () => {
    const existing = workout({ id: 'saved', isFavorite: true, pinnedAt: 5 });
    const state = resolveConfigurePinState([existing], editedEasyRun(), 'saved');
    assert.equal(state.pinned, true);
    assert.equal(state.workoutId, 'saved');
  });

  it('shows Pin when the matching reusable workout is not pinned', () => {
    const existing = workout({ id: 'saved' });
    const state = resolveConfigurePinState([existing], workout({ id: 'draft' }), 'saved');
    assert.equal(state.pinned, false);
    assert.equal(state.workoutId, null);
  });

  it('shows Unpin when the current configuration matches another pinned workout', () => {
    const pinnedMatch = workout({ id: 'pinned-60', isFavorite: true, pinnedAt: 8, blocks: editedEasyRun().blocks });
    const state = resolveConfigurePinState([pinnedMatch], editedEasyRun(), undefined);
    assert.equal(state.pinned, true);
    assert.equal(state.workoutId, 'pinned-60');
  });
});

describe('resolveUnpinWorkout', () => {
  it('removes pinned status without deleting the workout', () => {
    const existing = workout({ id: 'saved', isFavorite: true, pinnedAt: 5 });
    const { library, workout: saved, changed } = resolveUnpinWorkout([existing], 'saved', 100);
    assert.equal(library.length, 1);
    assert.equal(saved?.id, 'saved');
    assert.equal(saved?.isFavorite, false);
    assert.equal(saved?.pinnedAt, undefined);
    assert.equal(changed, true);
  });

  it('does not change lastUsedAt when unpinning', () => {
    const existing = workout({ id: 'saved', isFavorite: true, pinnedAt: 5, lastUsedAt: 40 });
    const { workout: saved } = resolveUnpinWorkout([existing], 'saved', 100);
    assert.equal(saved?.lastUsedAt, 40);
  });

  it('does not rewrite the original configuration when unpinning', () => {
    const existing = workout({ id: 'saved', isFavorite: true, pinnedAt: 5 });
    const { library, workout: saved } = resolveUnpinWorkout([existing], 'saved', 100);
    assert.equal(library.length, 1);
    assert.equal(
      saved?.blocks[0].blockType === 'segment' && saved.blocks[0].target.type === 'time'
        ? saved.blocks[0].target.durationSeconds
        : null,
      1800,
    );
  });

  it('is a no-op when the workout is already unpinned', () => {
    const existing = workout({ id: 'saved', isFavorite: false });
    const { library, workout: saved, changed } = resolveUnpinWorkout([existing], 'saved', 100);
    assert.equal(changed, false);
    assert.equal(saved?.id, 'saved');
    assert.equal(library[0], existing);
  });

  it('pins the current modified configuration after the original workout is unpinned', () => {
    const existing = workout({ id: 'saved', isFavorite: true, pinnedAt: 5 });
    const unpinned = resolveUnpinWorkout([existing], 'saved', 100);
    const { library, result } = resolveConfigurePersistence(
      unpinned.library,
      { workout: editedEasyRun(), templateId: 'saved', pin: true },
      200,
    );
    assert.equal(result.created, true);
    assert.notEqual(result.workout.id, 'saved');
    assert.equal(result.workout.isFavorite, true);
    const original = library.find((item) => item.id === 'saved');
    assert.equal(original?.isFavorite, false);
    assert.equal(
      original?.blocks[0].blockType === 'segment' && original.blocks[0].target.type === 'time'
        ? original.blocks[0].target.durationSeconds
        : null,
      1800,
    );
  });
});
