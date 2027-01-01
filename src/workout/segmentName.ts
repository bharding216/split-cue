/**
 * Custom segment names and display/spoken fallbacks.
 *
 * `customName` is optional user text. It never replaces the underlying
 * activity, purpose, target, or intensity. Existing `label` values remain
 * the fallback so unnamed workouts keep their current copy.
 */

import {
  defaultSegmentLabel,
  type FlatInterval,
  type Segment,
  type SegmentType,
} from './workoutTypes';

export const CUSTOM_SEGMENT_NAME_MAX_LENGTH = 50;

const PLACEHOLDERS: Record<SegmentType, string> = {
  strength: 'e.g. Push-ups',
  bike: 'e.g. Seated Climb',
  run: 'e.g. Hill Repeat',
  walk: 'e.g. Easy Walk',
  recovery: 'e.g. Easy Jog',
  rest: 'e.g. Water Break',
  warmup: 'e.g. Easy Jog',
  cooldown: 'e.g. Easy Jog',
  transition: 'e.g. Change Shoes',
};

/** Trim, collapse internal whitespace, and drop empty or overlong names. */
export function normalizeCustomName(value: string | null | undefined): string | undefined {
  if (value == null) return undefined;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, CUSTOM_SEGMENT_NAME_MAX_LENGTH);
}

export function hasCustomName(segment: { customName?: string } | null | undefined): boolean {
  return normalizeCustomName(segment?.customName) != null;
}

export function segmentDisplayName(
  segment: Pick<Segment, 'customName' | 'label' | 'segmentType'>,
): string {
  return (
    normalizeCustomName(segment.customName) ||
    segment.label?.trim() ||
    defaultSegmentLabel(segment.segmentType)
  );
}

export function intervalDisplayName(
  interval: Pick<FlatInterval, 'customName' | 'label' | 'segmentType'>,
): string {
  return (
    normalizeCustomName(interval.customName) ||
    interval.label?.trim() ||
    defaultSegmentLabel(interval.segmentType)
  );
}

/** Plain spoken text. Custom names are user content, never speech markup. */
export function sanitizeSpokenName(value: string): string {
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/[<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function segmentSpokenName(
  segment: Pick<Segment, 'customName' | 'label' | 'segmentType'>,
): string {
  const custom = normalizeCustomName(segment.customName);
  if (custom) return sanitizeSpokenName(custom);
  return segmentDisplayName(segment);
}

export function customNamePlaceholder(segmentType: SegmentType): string {
  return PLACEHOLDERS[segmentType] ?? 'Optional name';
}

export function customNameCounts(segments: Array<{ customName?: string }>): {
  usesCustomNames: boolean;
  customNamedSegmentCount: number;
} {
  const customNamedSegmentCount = segments.filter((segment) => hasCustomName(segment)).length;
  return {
    usesCustomNames: customNamedSegmentCount > 0,
    customNamedSegmentCount,
  };
}
