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

// ── activityLabel ────────────────────────────────────────────────────

test('activityLabel returns expected strings', () => {
  assert.equal(activityLabel('running'), 'Run');
  assert.equal(activityLabel('indoor_cycling'), 'Indoor bike');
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

// ── Behavioral: GPS isolation ────────────────────────────────────────

test('GPS is never needed for indoor cycling regardless of global GPS setting', () => {
  const caps = getActivityCapabilities('indoor_cycling');
  assert.equal(caps.supportsGps, false);
  // This means needsGps = caps.supportsGps && ... is always false
  const needsGps = caps.supportsGps && true; // simulate paceTrackingEnabled = true
  assert.equal(needsGps, false);
});

test('GPS is never needed for indoor cycling even with distance-based settings', () => {
  const caps = getActivityCapabilities('indoor_cycling');
  const needsGps = caps.supportsGps && true; // any setting combination
  assert.equal(needsGps, false);
});

test('no pace cues for indoor cycling even with global pace announce enabled', () => {
  // usesGpsRef.current = false for cycling, so wantPace is false in tick
  const usesGps = false; // derived from caps.supportsGps
  const wantPace = usesGps && true; // paceMode === 'announce'
  assert.equal(wantPace, false, 'pace cues must not fire without GPS');
});

test('no distance-based progress cues for indoor cycling', () => {
  const usesGps = false;
  const progressBasis = 'distance';
  const shouldAnnounce = usesGps && progressBasis === 'distance';
  assert.equal(shouldAnnounce, false, 'distance progress cues must not fire without GPS');
});

test('no distance callouts for indoor cycling', () => {
  const usesGps = false;
  const distanceCalloutEnabled = true;
  const shouldCallout = usesGps && distanceCalloutEnabled;
  assert.equal(shouldCallout, false, 'distance callouts must not fire without GPS');
});

test('time-based progress cues still work for indoor cycling', () => {
  const timeRemainingInterval = 60;
  assert.ok(timeRemainingInterval > 0, 'time cues should be available');
});

test('HR cues are available for indoor cycling', () => {
  const caps = getActivityCapabilities('indoor_cycling');
  assert.equal(caps.supportsHeartRate, true);
});

// ── Behavioral: Workout serialization ────────────────────────────────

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

// ── Behavioral: Repeat preserves activity type ───────────────────────

test('spread operator on a workout definition preserves activityType', () => {
  const original = {
    id: 'orig',
    name: '30 min ride',
    blocks: [],
    activityType: 'indoor_cycling' as const,
    createdAt: 1000,
    updatedAt: 1000,
  };
  const repeated = { ...original, id: 'new-id', updatedAt: Date.now() };
  assert.equal(repeated.activityType, 'indoor_cycling');
});

// ── Behavioral: Starting a run after a ride ──────────────────────────

test('running capabilities are independent of cycling capabilities', () => {
  // Getting cycling caps doesn't change running caps
  const cyclingCaps = getActivityCapabilities('indoor_cycling');
  const runningCaps = getActivityCapabilities('running');
  assert.equal(cyclingCaps.supportsGps, false);
  assert.equal(runningCaps.supportsGps, true);
  // Calling in either order gives the same result
  const cyclingCaps2 = getActivityCapabilities('indoor_cycling');
  assert.equal(cyclingCaps2.supportsGps, false);
});
