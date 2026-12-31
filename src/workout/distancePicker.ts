/**
 * Distance picker conversion, validation, presets, and display.
 *
 * Distances are stored in meters. Display units convert only for editing and
 * rendering so mixed-unit presets (400 m repeats, 1 mi warmups) keep exact
 * underlying values.
 */

import type { PaceUnit } from '../pace/paceTypes';
import { METERS_PER_KM, METERS_PER_MILE } from './workoutTypes';

export type DistanceUnit = 'm' | 'km' | 'mi';
export type DistancePickerContext = 'segment' | 'workout';

export const FIVE_K_METERS = 5000;
export const TEN_K_METERS = 10000;
export const HALF_MARATHON_METERS = 21097.5;
export const MARATHON_METERS = 42195;

/** Matches the previous 6-character distance fields: about 124 miles. */
export const MAX_DISTANCE_METERS = 200_000;
export const MIN_SEGMENT_DISTANCE_METERS = 1;
export const DISTANCE_EPSILON_METERS = 0.001;

export interface DistancePreset {
  id: string;
  label: string;
  meters: number;
  unit: DistanceUnit;
}

export const SEGMENT_DISTANCE_PRESETS: readonly DistancePreset[] = [
  { id: '100m', label: '100 m', meters: 100, unit: 'm' },
  { id: '200m', label: '200 m', meters: 200, unit: 'm' },
  { id: '400m', label: '400 m', meters: 400, unit: 'm' },
  { id: '600m', label: '600 m', meters: 600, unit: 'm' },
  { id: '800m', label: '800 m', meters: 800, unit: 'm' },
  { id: '1km', label: '1 km', meters: 1000, unit: 'km' },
  { id: '1.5km', label: '1.5 km', meters: 1500, unit: 'km' },
  { id: '2km', label: '2 km', meters: 2000, unit: 'km' },
  { id: '0.25mi', label: '¼ mi', meters: 0.25 * METERS_PER_MILE, unit: 'mi' },
  { id: '0.5mi', label: '½ mi', meters: 0.5 * METERS_PER_MILE, unit: 'mi' },
  { id: '1mi', label: '1 mi', meters: METERS_PER_MILE, unit: 'mi' },
  { id: '2mi', label: '2 mi', meters: 2 * METERS_PER_MILE, unit: 'mi' },
];

export const WORKOUT_IMPERIAL_PRESETS: readonly DistancePreset[] = [
  { id: '1mi', label: '1 mi', meters: METERS_PER_MILE, unit: 'mi' },
  { id: '2mi', label: '2 mi', meters: 2 * METERS_PER_MILE, unit: 'mi' },
  { id: '3mi', label: '3 mi', meters: 3 * METERS_PER_MILE, unit: 'mi' },
  { id: '4mi', label: '4 mi', meters: 4 * METERS_PER_MILE, unit: 'mi' },
  { id: '5mi', label: '5 mi', meters: 5 * METERS_PER_MILE, unit: 'mi' },
  { id: '6mi', label: '6 mi', meters: 6 * METERS_PER_MILE, unit: 'mi' },
  { id: '8mi', label: '8 mi', meters: 8 * METERS_PER_MILE, unit: 'mi' },
  { id: '10mi', label: '10 mi', meters: 10 * METERS_PER_MILE, unit: 'mi' },
];

export const WORKOUT_METRIC_PRESETS: readonly DistancePreset[] = [
  { id: '1km', label: '1 km', meters: 1000, unit: 'km' },
  { id: '2km', label: '2 km', meters: 2000, unit: 'km' },
  { id: '3km', label: '3 km', meters: 3000, unit: 'km' },
  { id: '4km', label: '4 km', meters: 4000, unit: 'km' },
  { id: '5km', label: '5 km', meters: 5000, unit: 'km' },
  { id: '8km', label: '8 km', meters: 8000, unit: 'km' },
  { id: '10km', label: '10 km', meters: 10000, unit: 'km' },
  { id: '15km', label: '15 km', meters: 15000, unit: 'km' },
];

export const RACE_DISTANCE_PRESETS: readonly DistancePreset[] = [
  { id: '5k', label: '5K', meters: FIVE_K_METERS, unit: 'km' },
  { id: '10k', label: '10K', meters: TEN_K_METERS, unit: 'km' },
  { id: 'half', label: 'Half marathon', meters: HALF_MARATHON_METERS, unit: 'km' },
  { id: 'marathon', label: 'Marathon', meters: MARATHON_METERS, unit: 'km' },
];

const LEGACY_HALF_MARATHON_METERS = 21097;

export function preferredDistanceUnit(paceUnit: PaceUnit): DistanceUnit {
  return paceUnit === 'minPerKm' ? 'km' : 'mi';
}

export function distanceUnitLabel(unit: DistanceUnit): string {
  if (unit === 'm') return 'm';
  if (unit === 'km') return 'km';
  return 'mi';
}

export function distanceUnitName(unit: DistanceUnit): string {
  if (unit === 'm') return 'Meters';
  if (unit === 'km') return 'Kilometers';
  return 'Miles';
}

export function metersPerDistanceUnit(unit: DistanceUnit): number {
  if (unit === 'm') return 1;
  if (unit === 'km') return METERS_PER_KM;
  return METERS_PER_MILE;
}

/** Round to millimetre precision so repeated conversions stay stable. */
export function stabilizeMeters(meters: number): number {
  if (!Number.isFinite(meters)) return 0;
  return Math.round(meters * 1000) / 1000;
}

export function distancesEqual(a: number, b: number): boolean {
  return Math.abs(stabilizeMeters(a) - stabilizeMeters(b)) <= DISTANCE_EPSILON_METERS;
}

export function metersToUnit(meters: number, unit: DistanceUnit): number {
  return meters / metersPerDistanceUnit(unit);
}

export function unitToMeters(value: number, unit: DistanceUnit): number {
  return stabilizeMeters(value * metersPerDistanceUnit(unit));
}

export function clampDistanceMeters(
  meters: number,
  options: { allowEmpty?: boolean } = {},
): number {
  if (!Number.isFinite(meters)) return options.allowEmpty ? 0 : MIN_SEGMENT_DISTANCE_METERS;
  if (options.allowEmpty && meters <= 0) return 0;
  return stabilizeMeters(Math.min(MAX_DISTANCE_METERS, Math.max(MIN_SEGMENT_DISTANCE_METERS, meters)));
}

export function incrementFor(unit: DistanceUnit, context: DistancePickerContext): number {
  if (unit === 'm') return context === 'segment' ? 50 : 100;
  if (unit === 'km') return context === 'segment' ? 0.1 : 0.5;
  return context === 'segment' ? 0.05 : 0.25;
}

export function adjustDistanceMeters(
  meters: number,
  unit: DistanceUnit,
  context: DistancePickerContext,
  direction: 1 | -1,
  options: { allowEmpty?: boolean } = {},
): number {
  const step = incrementFor(unit, context);
  const current = metersToUnit(Math.max(0, meters), unit);
  const next = current + direction * step;
  return clampDistanceMeters(unitToMeters(next, unit), options);
}

export function quickPresetsFor(
  context: DistancePickerContext,
  preferredUnit: PaceUnit,
): readonly DistancePreset[] {
  if (context === 'segment') return SEGMENT_DISTANCE_PRESETS;
  return preferredUnit === 'minPerKm' ? WORKOUT_METRIC_PRESETS : WORKOUT_IMPERIAL_PRESETS;
}

export function distancesMatchPreset(meters: number, preset: DistancePreset): boolean {
  if (distancesEqual(meters, preset.meters)) return true;
  if (preset.id === 'half') {
    return (
      distancesEqual(meters, LEGACY_HALF_MARATHON_METERS) ||
      distancesEqual(meters, Math.round(HALF_MARATHON_METERS))
    );
  }
  return false;
}

export function matchingPreset(
  meters: number,
  presets: readonly DistancePreset[],
): DistancePreset | undefined {
  return presets.find((preset) => distancesMatchPreset(meters, preset));
}

export function inferDistanceUnit(
  meters: number,
  preferredUnit: PaceUnit,
  context: DistancePickerContext,
): DistanceUnit {
  if (!(meters > 0)) return preferredDistanceUnit(preferredUnit);

  const race = matchingPreset(meters, RACE_DISTANCE_PRESETS);
  if (race) return race.unit;

  const quick = matchingPreset(meters, quickPresetsFor(context, preferredUnit));
  if (quick) return quick.unit;

  const segment = matchingPreset(meters, SEGMENT_DISTANCE_PRESETS);
  if (segment) return segment.unit;

  if (meters < METERS_PER_KM && Math.abs(meters - Math.round(meters)) < 0.001) {
    return 'm';
  }

  return preferredDistanceUnit(preferredUnit);
}

function trimTrailingZeros(value: string): string {
  if (!value.includes('.')) return value;
  return value.replace(/\.?0+$/, '');
}

function displayDecimals(unit: DistanceUnit): number {
  if (unit === 'm') return 1;
  if (unit === 'km') return 3;
  return 2;
}

export function formatDistanceAmount(
  meters: number,
  unit: DistanceUnit,
  decimalSeparator = '.',
): string {
  const raw = metersToUnit(Math.max(0, meters), unit);
  const decimals = displayDecimals(unit);
  const factor = 10 ** decimals;
  const rounded = Math.round(raw * factor) / factor;
  const text = trimTrailingZeros(rounded.toFixed(decimals));
  return decimalSeparator === '.' ? text : text.replace('.', decimalSeparator);
}

export function formatDistanceWithUnit(
  meters: number,
  unit: DistanceUnit,
  decimalSeparator = '.',
): string {
  return `${formatDistanceAmount(meters, unit, decimalSeparator)} ${distanceUnitLabel(unit)}`;
}

/** Field label that keeps mixed-unit segment distances readable. */
export function formatConfiguredDistance(
  meters: number,
  preferredUnit: PaceUnit,
  decimalSeparator = '.',
): string {
  if (!(meters > 0)) return 'No target';

  const race = matchingPreset(meters, RACE_DISTANCE_PRESETS);
  if (race) return race.label;

  const segment = matchingPreset(meters, SEGMENT_DISTANCE_PRESETS);
  if (segment) return segment.label;

  if (meters < METERS_PER_KM && Math.abs(meters - Math.round(meters)) < 0.001) {
    return `${Math.round(meters)} m`;
  }

  return formatDistanceWithUnit(meters, preferredDistanceUnit(preferredUnit), decimalSeparator);
}

export function localeDecimalSeparator(): string {
  try {
    const { getLocales } = require('expo-localization') as typeof import('expo-localization');
    return getLocales()[0]?.decimalSeparator || '.';
  } catch {
    return '.';
  }
}

export function sanitizeDistanceInput(text: string, decimalSeparator = '.'): string {
  const separator = decimalSeparator === ',' ? ',' : '.';
  let seenSeparator = false;
  let result = '';
  for (const char of text) {
    if (char >= '0' && char <= '9') {
      result += char;
      continue;
    }
    if ((char === '.' || char === ',') && !seenSeparator) {
      seenSeparator = true;
      result += separator;
    }
  }
  return result;
}

export function parseDistanceInput(text: string, options: { allowEmpty?: boolean } = {}): number | null {
  const normalized = text.trim().replace(',', '.');
  if (!normalized || normalized === '.') return options.allowEmpty && text.trim() === '' ? 0 : null;
  const value = Number(normalized);
  if (!Number.isFinite(value)) return null;
  if (value < 0) return null;
  if (value === 0) return options.allowEmpty ? 0 : null;
  return value;
}

export function metersFromManualEntry(
  text: string,
  unit: DistanceUnit,
  options: { allowEmpty?: boolean } = {},
): number | null {
  const parsed = parseDistanceInput(text, options);
  if (parsed == null) return null;
  if (parsed === 0) return options.allowEmpty ? 0 : null;
  const meters = unitToMeters(parsed, unit);
  if (meters > MAX_DISTANCE_METERS) return MAX_DISTANCE_METERS;
  return clampDistanceMeters(meters, options);
}

export function shouldCommitDistance(previous: number, next: number): boolean {
  return !distancesEqual(previous, next);
}

export function keyboardTypeForUnit(unit: DistanceUnit): 'number-pad' | 'decimal-pad' {
  return unit === 'm' ? 'number-pad' : 'decimal-pad';
}
