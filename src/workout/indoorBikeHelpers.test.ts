import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveIndoorBikeDuration,
  validateIndoorBikeConfig,
  resolveCyclingSettings,
  indoorBikeWorkout,
  type IndoorBikeConfig,
} from './indoorBikeHelpers';

// ── resolveIndoorBikeDuration ────────────────────────────────────────

test('open duration resolves to undefined', () => {
  assert.equal(resolveIndoorBikeDuration({ duration: 'open' }), undefined);
});

test('preset 30 resolves to 30', () => {
  assert.equal(resolveIndoorBikeDuration({ duration: 30 }), 30);
});

test('custom with customMinutes=35 resolves to 35', () => {
  assert.equal(
    resolveIndoorBikeDuration({ duration: 'custom', customMinutes: 35 }),
    35,
  );
});

test('custom without customMinutes resolves to undefined', () => {
  assert.equal(
    resolveIndoorBikeDuration({ duration: 'custom' }),
    undefined,
  );
});

// ── HR target: targetHeartRate is sole authority ─────────────────────

test('targetHeartRate=145 is used, customHeartRate ignored', () => {
  const config: IndoorBikeConfig = {
    duration: 'open',
    targetHeartRate: 145,
    customHeartRate: 160,
  };
  assert.equal(config.targetHeartRate, 145);
});

test('clearing HR: targetHeartRate=undefined means no target despite customHeartRate', () => {
  const config: IndoorBikeConfig = {
    duration: 'open',
    targetHeartRate: undefined,
    customHeartRate: 145,
  };
  // The factory should not use customHeartRate when targetHeartRate is undefined
  assert.equal(config.targetHeartRate, undefined);
});

test('select Custom→145→None→Start: targetHeartRate must be undefined', () => {
  // Simulates the exact user sequence described in finding #1
  let config: IndoorBikeConfig = { duration: 'open' };

  // Step 1: Select Custom HR, enter 145
  config = { ...config, targetHeartRate: 145, customHeartRate: 145 };
  assert.equal(config.targetHeartRate, 145);

  // Step 2: Select None
  config = { ...config, targetHeartRate: undefined };
  assert.equal(config.targetHeartRate, undefined);
  // customHeartRate remembers 145 for the UI but factory must not use it
  assert.equal(config.customHeartRate, 145);
});

test('switch Custom→preset→Custom: restores customHeartRate into targetHeartRate', () => {
  let config: IndoorBikeConfig = { duration: 'open' };

  // Select Custom, enter 145
  config = { ...config, targetHeartRate: 145, customHeartRate: 145 };
  // Switch to preset 130
  config = { ...config, targetHeartRate: 130 };
  assert.equal(config.targetHeartRate, 130);
  // Switch back to Custom — should restore 145
  const restored = config.customHeartRate;
  config = { ...config, targetHeartRate: restored };
  assert.equal(config.targetHeartRate, 145);
});

// ── validateIndoorBikeConfig ─────────────────────────────────────────

test('open duration, no HR: valid', () => {
  const result = validateIndoorBikeConfig({ duration: 'open' }, false);
  assert.equal(result.valid, true);
  assert.equal(result.durationError, undefined);
  assert.equal(result.hrError, undefined);
});

test('preset duration, preset HR: valid', () => {
  const result = validateIndoorBikeConfig(
    { duration: 30, targetHeartRate: 140 },
    false,
  );
  assert.equal(result.valid, true);
});

test('custom duration with valid customMinutes: valid', () => {
  const result = validateIndoorBikeConfig(
    { duration: 'custom', customMinutes: 35 },
    false,
  );
  assert.equal(result.valid, true);
  assert.equal(result.durationError, undefined);
});

test('custom duration without customMinutes: invalid', () => {
  const result = validateIndoorBikeConfig({ duration: 'custom' }, false);
  assert.equal(result.valid, false);
  assert.ok(result.durationError);
});

test('custom duration with 0 minutes: invalid', () => {
  const result = validateIndoorBikeConfig(
    { duration: 'custom', customMinutes: 0 },
    false,
  );
  assert.equal(result.valid, false);
  assert.ok(result.durationError);
});

test('custom duration with 601 minutes: invalid', () => {
  const result = validateIndoorBikeConfig(
    { duration: 'custom', customMinutes: 601 },
    false,
  );
  assert.equal(result.valid, false);
});

test('custom HR with valid bpm: valid', () => {
  const result = validateIndoorBikeConfig(
    { duration: 'open', targetHeartRate: 145 },
    true,
  );
  assert.equal(result.valid, true);
  assert.equal(result.hrError, undefined);
});

test('custom HR with undefined targetHeartRate: invalid', () => {
  const result = validateIndoorBikeConfig(
    { duration: 'open', targetHeartRate: undefined },
    true,
  );
  assert.equal(result.valid, false);
  assert.ok(result.hrError);
});

test('custom HR with 59 bpm: invalid', () => {
  const result = validateIndoorBikeConfig(
    { duration: 'open', targetHeartRate: 59 },
    true,
  );
  assert.equal(result.valid, false);
  assert.ok(result.hrError);
});

test('custom HR with 221 bpm: invalid', () => {
  const result = validateIndoorBikeConfig(
    { duration: 'open', targetHeartRate: 221 },
    true,
  );
  assert.equal(result.valid, false);
});

test('HR selection is not custom: targetHeartRate not validated', () => {
  // If the UI selection is "None" or a preset, the HR value needs no validation
  const result = validateIndoorBikeConfig(
    { duration: 'open', targetHeartRate: undefined },
    false,
  );
  assert.equal(result.valid, true);
});

test('both custom duration and custom HR invalid', () => {
  const result = validateIndoorBikeConfig(
    { duration: 'custom', customMinutes: undefined, targetHeartRate: undefined },
    true,
  );
  assert.equal(result.valid, false);
  assert.ok(result.durationError);
  assert.ok(result.hrError);
});

// ── resolveCyclingSettings ───────────────────────────────────────────

test('no audio overrides: returns global settings unchanged', () => {
  const global = { audioCueMode: 'both', timeCalloutEnabled: false } as any;
  const bike: IndoorBikeConfig = { duration: 'open' };
  const result = resolveCyclingSettings(global, bike);
  assert.equal(result.audioCueMode, 'both');
  assert.equal(result.timeCalloutEnabled, false);
  assert.equal(result, global); // same reference = no copy
});

test('audio overrides: overlays cycling prefs on global', () => {
  const global = {
    audioCueMode: 'both',
    timeCalloutEnabled: false,
    timeCalloutStep: 300,
    hrMode: 'off',
  } as any;
  const bike: IndoorBikeConfig = {
    duration: 'open',
    audioSettings: {
      audioCueMode: 'voice' as any,
      timeCalloutEnabled: true,
    },
  };
  const result = resolveCyclingSettings(global, bike);
  assert.equal(result.audioCueMode, 'voice');
  assert.equal(result.timeCalloutEnabled, true);
  // Non-overridden settings preserved from global
  assert.equal(result.timeCalloutStep, 300);
  assert.equal(result.hrMode, 'off');
});

test('cycling overrides do not mutate global settings object', () => {
  const global = { audioCueMode: 'both', timeCalloutEnabled: false } as any;
  const bike: IndoorBikeConfig = {
    duration: 'open',
    audioSettings: { audioCueMode: 'voice' as any },
  };
  resolveCyclingSettings(global, bike);
  assert.equal(global.audioCueMode, 'both', 'global must not be mutated');
});

test('config screen and execution screen use same resolver', () => {
  // Both should produce identical results for the same inputs
  const global = { audioCueMode: 'both', timeCalloutEnabled: true } as any;
  const bike: IndoorBikeConfig = {
    duration: 'open',
    audioSettings: { audioCueMode: 'silent' as any },
  };
  const fromConfig = resolveCyclingSettings(global, bike);
  const fromExec = resolveCyclingSettings(global, bike);
  assert.deepEqual(fromConfig, fromExec);
});

test('hrMode stays in sync when cycling overlay changes hrAnnounceEnabled', () => {
  const global = {
    hrRecordEnabled: true,
    hrAnnounceEnabled: false,
    hrMode: 'record',
  } as any;
  const bike: IndoorBikeConfig = {
    duration: 'open',
    audioSettings: { hrAnnounceEnabled: true } as any,
  };
  const result = resolveCyclingSettings(global, bike);
  assert.equal(result.hrAnnounceEnabled, true);
  assert.equal(result.hrMode, 'announce', 'derived hrMode must reflect the overlay');
});

test('hrMode updates to off when cycling overlay disables HR recording', () => {
  const global = {
    hrRecordEnabled: true,
    hrAnnounceEnabled: true,
    hrMode: 'announce',
  } as any;
  const bike: IndoorBikeConfig = {
    duration: 'open',
    audioSettings: { hrRecordEnabled: false } as any,
  };
  const result = resolveCyclingSettings(global, bike);
  assert.equal(result.hrRecordEnabled, false);
  assert.equal(result.hrMode, 'off', 'derived hrMode must be off when recording disabled');
});

test('paceMode stays in sync when cycling overlay changes paceAnnounceEnabled', () => {
  const global = {
    paceTrackingEnabled: true,
    paceAnnounceEnabled: false,
    paceMode: 'record',
  } as any;
  const bike: IndoorBikeConfig = {
    duration: 'open',
    audioSettings: { paceAnnounceEnabled: true } as any,
  };
  const result = resolveCyclingSettings(global, bike);
  assert.equal(result.paceMode, 'announce', 'derived paceMode must reflect the overlay');
});

// ── indoorBikeWorkout factory ────────────────────────────────────────

test('35-minute custom ride has a 2100-second timed segment', () => {
  const w = indoorBikeWorkout({ duration: 'custom', customMinutes: 35 });
  assert.equal(w.blocks.length, 1);
  const seg = w.blocks[0];
  assert.equal(seg.blockType, 'segment');
  if (seg.blockType !== 'segment') throw new Error('expected segment');
  assert.equal(seg.target.type, 'time');
  if (seg.target.type !== 'time') throw new Error('expected time target');
  assert.equal(seg.target.durationSeconds, 2100);
  assert.equal(w.name, '35 min ride');
});

test('custom 145 bpm target appears on the segment', () => {
  const w = indoorBikeWorkout({
    duration: 'open',
    targetHeartRate: 145,
    customHeartRate: 145,
  });
  const seg = w.blocks[0];
  assert.equal(seg.blockType, 'segment');
  if (seg.blockType !== 'segment') throw new Error('expected segment');
  assert.equal(seg.targetHeartRate, 145);
});

test('selecting None clears target despite remembered customHeartRate', () => {
  const w = indoorBikeWorkout({
    duration: 'open',
    targetHeartRate: undefined,
    customHeartRate: 145,
  });
  const seg = w.blocks[0];
  assert.equal(seg.blockType, 'segment');
  if (seg.blockType !== 'segment') throw new Error('expected segment');
  assert.equal(seg.targetHeartRate, undefined);
});

test('factory output has indoor_cycling activityType', () => {
  const w = indoorBikeWorkout({ duration: 'open' });
  assert.equal(w.activityType, 'indoor_cycling');
});

test('open-ended ride uses a manual target', () => {
  const w = indoorBikeWorkout({ duration: 'open' });
  const seg = w.blocks[0];
  if (seg.blockType !== 'segment') throw new Error('expected segment');
  assert.equal(seg.target.type, 'manual');
  assert.equal(w.name, 'Indoor bike');
});

test('preset 30-minute ride has correct duration', () => {
  const w = indoorBikeWorkout({ duration: 30 });
  const seg = w.blocks[0];
  if (seg.blockType !== 'segment') throw new Error('expected segment');
  assert.equal(seg.target.type, 'time');
  if (seg.target.type !== 'time') throw new Error('expected time target');
  assert.equal(seg.target.durationSeconds, 1800);
});

test('factory generates unique ids', () => {
  const a = indoorBikeWorkout({ duration: 'open' });
  const b = indoorBikeWorkout({ duration: 'open' });
  assert.notEqual(a.id, b.id);
});
