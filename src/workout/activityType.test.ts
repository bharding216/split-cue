import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  getActivityCapabilities,
  resolveActivityType,
  activityLabel,
  activityVerbs,
  activityIcon,
  type ActivityType,
} from './activityType';

// ── resolveActivityType ──────────────────────────────────────────────

test('resolveActivityType defaults undefined to running', () => {
  assert.equal(resolveActivityType(undefined), 'running');
});

test('resolveActivityType defaults null to running', () => {
  assert.equal(resolveActivityType(null), 'running');
});

test('resolveActivityType defaults empty string to running', () => {
  assert.equal(resolveActivityType(''), 'running');
});

test('resolveActivityType passes through running', () => {
  assert.equal(resolveActivityType('running'), 'running');
});

test('resolveActivityType passes through indoor_cycling', () => {
  assert.equal(resolveActivityType('indoor_cycling'), 'indoor_cycling');
});

test('resolveActivityType passes through walking and strength', () => {
  assert.equal(resolveActivityType('walking'), 'walking');
  assert.equal(resolveActivityType('strength'), 'strength');
});

test('resolveActivityType does not treat multisport as a physical activity', () => {
  assert.equal(resolveActivityType('multisport'), 'running');
});

test('resolveActivityType defaults unknown string to running', () => {
  assert.equal(resolveActivityType('swimming'), 'running');
});

// ── getActivityCapabilities ──────────────────────────────────────────

test('running supports GPS, pace, distance, HR, time, weather', () => {
  const caps = getActivityCapabilities('running');
  assert.equal(caps.supportsGps, true);
  assert.equal(caps.supportsPace, true);
  assert.equal(caps.supportsDistance, true);
  assert.equal(caps.supportsHeartRate, true);
  assert.equal(caps.supportsTime, true);
  assert.equal(caps.supportsWeather, true);
});

test('indoor_cycling does NOT support GPS, pace, distance, or weather', () => {
  const caps = getActivityCapabilities('indoor_cycling');
  assert.equal(caps.supportsGps, false, 'GPS must be disabled for indoor cycling');
  assert.equal(caps.supportsPace, false, 'Pace must be disabled for indoor cycling');
  assert.equal(caps.supportsDistance, false, 'Distance must be disabled for indoor cycling');
  assert.equal(caps.supportsWeather, false, 'Weather must be disabled for indoor cycling');
});

test('indoor_cycling supports HR and time', () => {
  const caps = getActivityCapabilities('indoor_cycling');
  assert.equal(caps.supportsHeartRate, true);
  assert.equal(caps.supportsTime, true);
});

test('walking supports GPS, pace, distance, HR, time, and weather', () => {
  const caps = getActivityCapabilities('walking');
  assert.equal(caps.supportsGps, true);
  assert.equal(caps.supportsPace, true);
  assert.equal(caps.supportsDistance, true);
  assert.equal(caps.supportsHeartRate, true);
  assert.equal(caps.supportsTime, true);
  assert.equal(caps.supportsWeather, true);
});

test('strength does not support GPS, pace, distance, or weather', () => {
  const caps = getActivityCapabilities('strength');
  assert.equal(caps.supportsGps, false);
  assert.equal(caps.supportsPace, false);
  assert.equal(caps.supportsDistance, false);
  assert.equal(caps.supportsWeather, false);
  assert.equal(caps.supportsHeartRate, true);
  assert.equal(caps.supportsTime, true);
});

// ── activityLabel ────────────────────────────────────────────────────

test('activityLabel returns expected strings', () => {
  assert.equal(activityLabel('running'), 'Run');
  assert.equal(activityLabel('indoor_cycling'), 'Indoor bike');
  assert.equal(activityLabel('walking'), 'Walk');
  assert.equal(activityLabel('strength'), 'Strength');
});

// ── activityVerbs ────────────────────────────────────────────────────

test('running verbs use run terminology', () => {
  const v = activityVerbs('running');
  assert.equal(v.noun, 'run');
  assert.equal(v.start, 'Start run');
  assert.equal(v.discard, 'Discard run');
});

test('indoor_cycling verbs use ride terminology', () => {
  const v = activityVerbs('indoor_cycling');
  assert.equal(v.noun, 'ride');
  assert.equal(v.start, 'Start ride');
  assert.equal(v.discard, 'Discard ride');
});

// ── activityIcon ─────────────────────────────────────────────────────

test('activityIcon returns distinct icons per type', () => {
  const runIcon = activityIcon('running');
  const bikeIcon = activityIcon('indoor_cycling');
  assert.ok(runIcon.length > 0);
  assert.ok(bikeIcon.length > 0);
  assert.notEqual(runIcon, bikeIcon);
});

// ── GPS needsGps production logic ────────────────────────────────────
// Tests the same boolean expression used in useWorkoutRunner start():
//   caps.supportsGps && paceTrackingEnabled && (paceMode !== 'off' || ...)

test('production needsGps is false for indoor cycling regardless of settings', () => {
  const caps = getActivityCapabilities('indoor_cycling');
  // The first term (caps.supportsGps) short-circuits the entire expression
  // even with the strongest possible GPS demand
  assert.equal(caps.supportsGps, false);
  // This means needsGps = caps.supportsGps && ... is always false
  const needsGps = caps.supportsGps && true;
  assert.equal(needsGps, false, 'capabilities gate must prevent GPS for indoor cycling');
});

test('production needsGps is true for running with pace enabled', () => {
  const caps = getActivityCapabilities('running');
  assert.equal(caps.supportsGps, true);
  // With GPS support enabled, settings determine the rest
  const needsGps = caps.supportsGps && true; // paceTrackingEnabled
  assert.equal(needsGps, true);
});

// ── GPS restoration with inconsistent snapshot ───────────────────────
// Tests that capabilities.supportsGps gates even when snapshot says usesGps=true

test('indoor cycling usesGpsRef init is false even if snapshot says true', () => {
  const caps = getActivityCapabilities('indoor_cycling');
  const snapshotUsesGps = true; // stale / inconsistent data
  const usesGpsRef = snapshotUsesGps && caps.supportsGps;
  assert.equal(usesGpsRef, false, 'capabilities must override stale snapshot GPS flag');
});

test('running usesGpsRef init respects snapshot when capabilities allow GPS', () => {
  const caps = getActivityCapabilities('running');
  const usesGpsRef = true && caps.supportsGps;
  assert.equal(usesGpsRef, true);
});

// ── Serialization ────────────────────────────────────────────────────

test('activityType round-trips through JSON for indoor_cycling', () => {
  const obj = { id: 'w1', activityType: 'indoor_cycling' as const };
  const parsed = JSON.parse(JSON.stringify(obj));
  assert.equal(parsed.activityType, 'indoor_cycling');
  assert.equal(resolveActivityType(parsed.activityType), 'indoor_cycling');
});

test('activityType round-trips through JSON for running', () => {
  const obj = { id: 'w2', activityType: 'running' as const };
  const parsed = JSON.parse(JSON.stringify(obj));
  assert.equal(resolveActivityType(parsed.activityType), 'running');
});

test('missing activityType in deserialized JSON defaults to running', () => {
  const obj = { id: 'w3', workoutName: 'Morning Run' };
  const parsed = JSON.parse(JSON.stringify(obj));
  assert.equal(parsed.activityType, undefined);
  assert.equal(resolveActivityType(parsed.activityType), 'running');
});

// ── Capability independence ──────────────────────────────────────────

test('running capabilities are independent of cycling capabilities', () => {
  const cyclingCaps = getActivityCapabilities('indoor_cycling');
  const runningCaps = getActivityCapabilities('running');
  assert.equal(cyclingCaps.supportsGps, false);
  assert.equal(runningCaps.supportsGps, true);
  const cyclingCaps2 = getActivityCapabilities('indoor_cycling');
  assert.equal(cyclingCaps2.supportsGps, false);
});
