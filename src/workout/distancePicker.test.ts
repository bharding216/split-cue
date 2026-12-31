import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { METERS_PER_MILE } from './workoutTypes';
import {
  HALF_MARATHON_METERS,
  MAX_DISTANCE_METERS,
  RACE_DISTANCE_PRESETS,
  SEGMENT_DISTANCE_PRESETS,
  adjustDistanceMeters,
  clampDistanceMeters,
  distancesEqual,
  distancesMatchPreset,
  formatConfiguredDistance,
  formatDistanceAmount,
  incrementFor,
  inferDistanceUnit,
  matchingPreset,
  metersFromManualEntry,
  metersToUnit,
  parseDistanceInput,
  preferredDistanceUnit,
  quickPresetsFor,
  sanitizeDistanceInput,
  shouldCommitDistance,
  stabilizeMeters,
  unitToMeters,
} from './distancePicker';

describe('unit conversion', () => {
  it('keeps 400 meters exact across unit switches', () => {
    const meters = 400;
    assert.equal(unitToMeters(metersToUnit(meters, 'km'), 'km'), 400);
    assert.equal(unitToMeters(metersToUnit(meters, 'mi'), 'mi'), 400);
    assert.equal(formatDistanceAmount(meters, 'm'), '400');
  });

  it('stores a half-mile preset as exact meters', () => {
    const halfMile = SEGMENT_DISTANCE_PRESETS.find((preset) => preset.id === '0.5mi')!;
    assert.equal(halfMile.meters, 0.5 * METERS_PER_MILE);
    assert.equal(formatDistanceAmount(halfMile.meters, 'mi'), '0.5');
  });

  it('displays 5K in miles without changing the stored meters', () => {
    assert.equal(formatDistanceAmount(5000, 'mi'), '3.11');
    assert.equal(unitToMeters(metersToUnit(5000, 'mi'), 'mi'), 5000);
    assert.equal(stabilizeMeters(5000), 5000);
  });

  it('does not accumulate rounding error across repeated conversions', () => {
    let meters = HALF_MARATHON_METERS;
    for (let i = 0; i < 8; i += 1) {
      meters = unitToMeters(metersToUnit(meters, 'mi'), 'mi');
      meters = unitToMeters(metersToUnit(meters, 'km'), 'km');
      meters = unitToMeters(metersToUnit(meters, 'm'), 'm');
    }
    assert.equal(meters, HALF_MARATHON_METERS);
  });
});

describe('race distance precision', () => {
  it('keeps exact race distances in meters', () => {
    assert.deepEqual(
      RACE_DISTANCE_PRESETS.map((preset) => preset.meters),
      [5000, 10000, 21097.5, 42195],
    );
  });

  it('matches a legacy 21097 m half marathon without rewriting it', () => {
    const half = RACE_DISTANCE_PRESETS.find((preset) => preset.id === 'half')!;
    assert.equal(distancesMatchPreset(21097, half), true);
    assert.equal(distancesMatchPreset(21097.5, half), true);
    assert.equal(formatConfiguredDistance(21097, 'minPerMile'), 'Half marathon');
  });
});

describe('quick presets', () => {
  it('keeps mixed-unit segment presets available for imperial runners', () => {
    const labels = quickPresetsFor('segment', 'minPerMile').map((preset) => preset.label);
    assert.deepEqual(labels, [
      '100 m', '200 m', '400 m', '600 m',
      '800 m', '1 km', '1.5 km', '2 km',
      '¼ mi', '½ mi', '1 mi', '2 mi',
    ]);
  });

  it('uses measurement preference for full-workout presets', () => {
    assert.deepEqual(
      quickPresetsFor('workout', 'minPerMile').map((preset) => preset.label),
      ['1 mi', '2 mi', '3 mi', '4 mi', '5 mi', '6 mi', '8 mi', '10 mi'],
    );
    assert.deepEqual(
      quickPresetsFor('workout', 'minPerKm').map((preset) => preset.label),
      ['1 km', '2 km', '3 km', '4 km', '5 km', '8 km', '10 km', '15 km'],
    );
  });
});

describe('stepper increments', () => {
  it('uses context-aware increments', () => {
    assert.equal(incrementFor('m', 'segment'), 50);
    assert.equal(incrementFor('m', 'workout'), 100);
    assert.equal(incrementFor('km', 'segment'), 0.1);
    assert.equal(incrementFor('km', 'workout'), 0.5);
    assert.equal(incrementFor('mi', 'segment'), 0.05);
    assert.equal(incrementFor('mi', 'workout'), 0.25);
  });

  it('adjusts relative to the current value without snapping to the increment', () => {
    assert.equal(adjustDistanceMeters(375, 'm', 'segment', 1), 425);
    assert.equal(adjustDistanceMeters(375, 'm', 'segment', -1), 325);
  });

  it('prevents zero or negative distances', () => {
    assert.equal(adjustDistanceMeters(40, 'm', 'segment', -1), 1);
    assert.equal(adjustDistanceMeters(1, 'm', 'segment', -1), 1);
  });

  it('respects the maximum distance', () => {
    assert.equal(adjustDistanceMeters(MAX_DISTANCE_METERS, 'km', 'workout', 1), MAX_DISTANCE_METERS);
    assert.equal(clampDistanceMeters(MAX_DISTANCE_METERS + 50), MAX_DISTANCE_METERS);
  });
});

describe('manual entry', () => {
  it('parses locale decimal separators', () => {
    assert.equal(parseDistanceInput('1,25'), 1.25);
    assert.equal(parseDistanceInput('0.35'), 0.35);
    assert.equal(sanitizeDistanceInput('1,2a5', ','), '1,25');
    assert.equal(sanitizeDistanceInput('1.2.5'), '1.25');
  });

  it('accepts custom distances such as 350 m, 1.25 km, and 0.35 mi', () => {
    assert.equal(metersFromManualEntry('350', 'm'), 350);
    assert.equal(metersFromManualEntry('1.25', 'km'), 1250);
    assert.equal(metersFromManualEntry('0,35', 'mi'), stabilizeMeters(0.35 * METERS_PER_MILE));
  });

  it('rejects invalid values', () => {
    assert.equal(parseDistanceInput(''), null);
    assert.equal(parseDistanceInput('0'), null);
    assert.equal(parseDistanceInput('0', { allowEmpty: true }), 0);
    assert.equal(parseDistanceInput('-2'), null);
    assert.equal(metersFromManualEntry('abc', 'km'), null);
  });
});

describe('display and opening unit', () => {
  it('shows mixed-unit field labels without requiring the global preference', () => {
    assert.equal(formatConfiguredDistance(400, 'minPerMile'), '400 m');
    assert.equal(formatConfiguredDistance(0.5 * METERS_PER_MILE, 'minPerKm'), '½ mi');
    assert.equal(formatConfiguredDistance(5000, 'minPerMile'), '5K');
  });

  it('opens the picker in the unit that matches the stored distance', () => {
    assert.equal(inferDistanceUnit(400, 'minPerMile', 'segment'), 'm');
    assert.equal(inferDistanceUnit(1500, 'minPerMile', 'segment'), 'km');
    assert.equal(inferDistanceUnit(METERS_PER_MILE, 'minPerKm', 'segment'), 'mi');
    assert.equal(inferDistanceUnit(5000, 'minPerMile', 'workout'), 'km');
    assert.equal(preferredDistanceUnit('minPerKm'), 'km');
  });

  it('highlights the matching preset', () => {
    const match = matchingPreset(800, SEGMENT_DISTANCE_PRESETS);
    assert.equal(match?.label, '800 m');
    assert.equal(matchingPreset(350, SEGMENT_DISTANCE_PRESETS), undefined);
  });
});

describe('commit behavior', () => {
  it('does not treat an unchanged distance as a modification', () => {
    assert.equal(shouldCommitDistance(400, 400), false);
    assert.equal(shouldCommitDistance(21097.5, 21097.5), false);
    assert.equal(distancesEqual(1609.344, 1609.3444), true);
  });

  it('commits a real distance change', () => {
    assert.equal(shouldCommitDistance(400, 800), true);
    assert.equal(shouldCommitDistance(5000, 5000.1), true);
  });
});
