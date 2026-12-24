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
