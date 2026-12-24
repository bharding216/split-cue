import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tcxSport, buildTcx, buildTcxFromHeartRate } from './tcxBuilder';
import type { HrSample } from '../heartRate/hrTypes';

// ── tcxSport helper ──────────────────────────────────────────────────

test('tcxSport defaults to Running for undefined', () => {
  assert.equal(tcxSport(undefined), 'Running');
});

test('tcxSport returns Running for running', () => {
  assert.equal(tcxSport('running'), 'Running');
});

test('tcxSport returns Biking for indoor_cycling', () => {
  assert.equal(tcxSport('indoor_cycling'), 'Biking');
});

// ── buildTcx sets correct Sport attribute ────────────────────────────

test('buildTcx defaults to Sport="Running"', () => {
  const route = [
    { lat: 40.0, lng: -74.0, alt: 10, dist: 0, ts: 1000 },
    { lat: 40.001, lng: -74.0, alt: 10, dist: 100, ts: 61000 },
  ];
  const tcx = buildTcx(route, 'Test', 1000, 60000, 100);
  assert.ok(tcx.includes('Sport="Running"'));
  assert.ok(!tcx.includes('Sport="Biking"'));
});

test('buildTcx sets Sport="Biking" for indoor_cycling', () => {
  const route = [
    { lat: 40.0, lng: -74.0, alt: 10, dist: 0, ts: 1000 },
    { lat: 40.001, lng: -74.0, alt: 10, dist: 100, ts: 61000 },
  ];
  const tcx = buildTcx(route, 'Test', 1000, 60000, 100, undefined, 'indoor_cycling');
  assert.ok(tcx.includes('Sport="Biking"'));
  assert.ok(!tcx.includes('Sport="Running"'));
});

// ── buildTcxFromHeartRate sets correct Sport attribute ────────────────

test('buildTcxFromHeartRate defaults to Sport="Running"', () => {
  const hr: HrSample[] = [
    { t: 0, ts: 1000, bpm: 120 },
    { t: 60000, ts: 61000, bpm: 130 },
  ];
  const tcx = buildTcxFromHeartRate(hr, 'HR Test', 1000, 60000);
  assert.ok(tcx.includes('Sport="Running"'));
});

test('buildTcxFromHeartRate sets Sport="Biking" for indoor_cycling', () => {
  const hr: HrSample[] = [
    { t: 0, ts: 1000, bpm: 120 },
    { t: 60000, ts: 61000, bpm: 130 },
  ];
  const tcx = buildTcxFromHeartRate(hr, 'HR Test', 1000, 60000, undefined, 'indoor_cycling');
  assert.ok(tcx.includes('Sport="Biking"'));
  assert.ok(!tcx.includes('Sport="Running"'));
});
