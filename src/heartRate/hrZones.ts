/**
 * Heart rate training zones — stored at the account level, editable in
 * Settings → Heart rate zones and accessible from the segment editor.
 *
 * Five zones with contiguous, non-overlapping boundaries. Adjusting one
 * boundary automatically adjusts the adjacent zone so there are never
 * gaps or overlaps.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';

// ── Types ────────────────────────────────────────────────────────────

export interface HeartRateZone {
  id: number; // 1-5
  name: string; // "Recovery", "Easy", etc.
  min: number; // lower bound bpm (inclusive)
  max: number; // upper bound bpm (inclusive)
}

export type ZoneSource = 'default' | 'max_hr' | 'manual';

export interface HeartRateZoneConfig {
  zones: HeartRateZone[];
  maxHr: number;
  source: ZoneSource;
}

// ── Zone metadata ────────────────────────────────────────────────────

export const ZONE_META: { id: number; name: string; color: string }[] = [
  { id: 1, name: 'Recovery', color: '#94A3B8' },
  { id: 2, name: 'Easy', color: '#4ADE80' },
  { id: 3, name: 'Moderate', color: '#60A5FA' },
  { id: 4, name: 'Hard', color: '#FBBF24' },
  { id: 5, name: 'Maximum', color: '#F87171' },
];

export function zoneColor(zoneId: number): string {
  return ZONE_META.find((z) => z.id === zoneId)?.color ?? '#94A3B8';
}

export function zoneName(zoneId: number): string {
  return ZONE_META.find((z) => z.id === zoneId)?.name ?? `Zone ${zoneId}`;
}

// ── Auto-calculation from max HR ─────────────────────────────────────

const ZONE_BREAKPOINTS = [0.57, 0.67, 0.77, 0.85, 0.93];

export function zonesFromMaxHr(maxHr: number): HeartRateZone[] {
  const bp = ZONE_BREAKPOINTS.map((p) => Math.round(maxHr * p));
  return [
    { id: 1, name: 'Recovery', min: bp[0], max: bp[1] - 1 },
    { id: 2, name: 'Easy', min: bp[1], max: bp[2] - 1 },
    { id: 3, name: 'Moderate', min: bp[2], max: bp[3] - 1 },
    { id: 4, name: 'Hard', min: bp[3], max: bp[4] - 1 },
    { id: 5, name: 'Maximum', min: bp[4], max: maxHr },
  ];
}

/** Reasonable default for runners who haven't entered their max HR. */
export const DEFAULT_MAX_HR = 195;

export const DEFAULT_ZONE_CONFIG: HeartRateZoneConfig = {
  zones: zonesFromMaxHr(DEFAULT_MAX_HR),
  maxHr: DEFAULT_MAX_HR,
  source: 'default',
};

// ── Boundary adjustment ──────────────────────────────────────────────

/**
 * Update the upper boundary of a zone and automatically adjust the
 * adjacent zone's lower boundary so there are no gaps or overlaps.
 *
 * Returns a new zones array (immutable).
 */
export function setZoneUpperBound(
  zones: HeartRateZone[],
  zoneId: number,
  newMax: number,
): HeartRateZone[] {
  const idx = zones.findIndex((z) => z.id === zoneId);
  if (idx < 0) return zones;
  const next = zones.map((z) => ({ ...z }));
  next[idx].max = newMax;
  if (idx < next.length - 1) {
    next[idx + 1].min = newMax + 1;
  }
  return next;
}

/**
 * Update the lower boundary of a zone and automatically adjust the
 * adjacent zone's upper boundary so there are no gaps or overlaps.
 */
export function setZoneLowerBound(
  zones: HeartRateZone[],
  zoneId: number,
  newMin: number,
): HeartRateZone[] {
  const idx = zones.findIndex((z) => z.id === zoneId);
  if (idx < 0) return zones;
  const next = zones.map((z) => ({ ...z }));
  next[idx].min = newMin;
  if (idx > 0) {
    next[idx - 1].max = newMin - 1;
  }
  return next;
}

/** Validate that zones are contiguous, non-overlapping, and each has min <= max. */
export function validateZones(zones: HeartRateZone[]): boolean {
  for (let i = 0; i < zones.length; i++) {
    if (zones[i].min > zones[i].max) return false;
    if (i > 0 && zones[i].min !== zones[i - 1].max + 1) return false;
  }
  return true;
}

// ── Storage ──────────────────────────────────────────────────────────

const STORAGE_KEY = '@pacecue/heart_rate_zones';

const listeners = new Set<() => void>();

export function onZonesChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function loadZoneConfig(): Promise<HeartRateZoneConfig> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_ZONE_CONFIG;
    const parsed = JSON.parse(raw) as HeartRateZoneConfig;
    if (!parsed.zones || parsed.zones.length !== 5) return DEFAULT_ZONE_CONFIG;
    return parsed;
  } catch {
    return DEFAULT_ZONE_CONFIG;
  }
}

export async function saveZoneConfig(config: HeartRateZoneConfig): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  listeners.forEach((fn) => fn());
}

/** Find which zone a given BPM falls into. Returns undefined if below Z1 or above Z5. */
export function zoneForBpm(zones: HeartRateZone[], bpm: number): HeartRateZone | undefined {
  return zones.find((z) => bpm >= z.min && bpm <= z.max);
}

/** Format a zone range as "130–149 bpm". */
export function formatZoneRange(zone: HeartRateZone): string {
  return `${zone.min}\u2013${zone.max} bpm`;
}
