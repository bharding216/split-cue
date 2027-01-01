/**
 * Segment configuration helpers for activity-aware editing.
 *
 * Switching a segment's activity keeps compatible fields and removes
 * targets the new activity cannot execute.
 */

import {
  createDefaultSegment,
  intensityToEffort,
  SEGMENT_DEFAULTS,
  type Segment,
  type SegmentType,
  type WorkoutDefinition,
} from './workoutTypes';
import {
  resolveWorkoutSegments,
  segmentPurpose,
  type SegmentPurpose,
} from './segmentActivity';
import {
  getActivityCapabilities,
  NEUTRAL_CAPABILITIES,
  type ActivityCapabilities,
  type ActivityType,
} from './activityType';

export type SegmentPickerChoice =
  | { kind: 'activity'; activity: ActivityType }
  | { kind: 'purpose'; purpose: Exclude<SegmentPurpose, 'work'> };

export const ACTIVITY_PICKER_CHOICES: { activity: ActivityType; label: string; icon: string }[] = [
  { activity: 'running', label: 'Run', icon: 'footsteps-outline' },
  { activity: 'walking', label: 'Walk', icon: 'walk-outline' },
  { activity: 'indoor_cycling', label: 'Bike', icon: 'bicycle-outline' },
  { activity: 'strength', label: 'Strength', icon: 'barbell-outline' },
];

export const PURPOSE_PICKER_CHOICES: { purpose: Exclude<SegmentPurpose, 'work'>; label: string; icon: string }[] = [
  { purpose: 'warmup', label: 'Warm Up', icon: 'sunny-outline' },
  { purpose: 'recovery', label: 'Recovery', icon: 'leaf-outline' },
  { purpose: 'rest', label: 'Rest', icon: 'pause-outline' },
  { purpose: 'transition', label: 'Transition', icon: 'swap-horizontal-outline' },
  { purpose: 'cooldown', label: 'Cool Down', icon: 'snow-outline' },
];

export function iconForSegmentType(segmentType: Segment['segmentType']): string {
  switch (segmentType) {
    case 'walk': return 'walk-outline';
    case 'bike': return 'bicycle-outline';
    case 'strength': return 'barbell-outline';
    case 'warmup': return 'sunny-outline';
    case 'recovery': return 'leaf-outline';
    case 'rest': return 'pause-outline';
    case 'transition': return 'swap-horizontal-outline';
    case 'cooldown': return 'snow-outline';
    case 'run':
    default:
      return 'footsteps-outline';
  }
}

/** Small Ionicons name for a segment, matching activity or purpose. */
export function iconForSegment(
  segment: Segment,
  workoutActivity?: string | null,
): string {
  const choice = pickerChoiceFromSegment(segment, workoutActivity);
  if (choice.kind === 'activity') {
    return ACTIVITY_PICKER_CHOICES.find((item) => item.activity === choice.activity)?.icon ?? iconForSegmentType(segment.segmentType);
  }
  if (segment.activityType) {
    return ACTIVITY_PICKER_CHOICES.find((item) => item.activity === segment.activityType)?.icon
      ?? iconForSegmentType(segment.segmentType);
  }
  return PURPOSE_PICKER_CHOICES.find((item) => item.purpose === choice.purpose)?.icon ?? iconForSegmentType(segment.segmentType);
}

export function pickerChoiceFromSegment(
  segment: Segment,
  workoutActivity?: string | null,
): SegmentPickerChoice {
  const purpose = segmentPurpose(segment.segmentType);
  if (purpose !== 'work') return { kind: 'purpose', purpose };
  if (segment.activityType === 'running') {
    return { kind: 'activity', activity: 'running' };
  }
  if (segment.segmentType === 'walk' || segment.activityType === 'walking') {
    return { kind: 'activity', activity: 'walking' };
  }
  if (segment.segmentType === 'bike' || segment.activityType === 'indoor_cycling') {
    return { kind: 'activity', activity: 'indoor_cycling' };
  }
  if (segment.segmentType === 'strength' || segment.activityType === 'strength') {
    return { kind: 'activity', activity: 'strength' };
  }
  // Legacy indoor bike workouts store work as segmentType 'run'.
  if (segment.segmentType === 'run' && workoutActivity === 'indoor_cycling' && !segment.activityType) {
    return { kind: 'activity', activity: 'indoor_cycling' };
  }
  return { kind: 'activity', activity: 'running' };
}

export function segmentTypeForChoice(choice: SegmentPickerChoice): SegmentType {
  if (choice.kind === 'purpose') {
    if (choice.purpose === 'warmup') return 'warmup';
    if (choice.purpose === 'recovery') return 'recovery';
    if (choice.purpose === 'rest') return 'rest';
    if (choice.purpose === 'transition') return 'transition';
    return 'cooldown';
  }
  if (choice.activity === 'walking') return 'walk';
  if (choice.activity === 'indoor_cycling') return 'bike';
  if (choice.activity === 'strength') return 'strength';
  return 'run';
}

export function capabilitiesForSegmentChoice(
  choice: SegmentPickerChoice,
  inheritedActivity: ActivityType = 'running',
): ActivityCapabilities {
  if (choice.kind === 'purpose') {
    if (choice.purpose === 'rest' || choice.purpose === 'transition') return NEUTRAL_CAPABILITIES;
    return getActivityCapabilities(inheritedActivity);
  }
  return getActivityCapabilities(choice.activity);
}

function compatibleTarget(segment: Segment, capabilities: ActivityCapabilities): Segment['target'] {
  if (segment.target.type === 'manual') return { type: 'manual' };
  if (segment.target.type === 'distance') {
    if (capabilities.supportsDistance) return segment.target;
    const seconds = SEGMENT_DEFAULTS.run.durationSeconds;
    return { type: 'time', durationSeconds: seconds };
  }
  return segment.target;
}

/** Remove fields the activity cannot execute, keeping compatible HR and effort. */
export function sanitizeSegmentForCapabilities(
  segment: Segment,
  capabilities: ActivityCapabilities,
): Segment {
  const next: Segment = {
    ...segment,
    target: compatibleTarget(segment, capabilities),
  };
  if (!capabilities.supportsPace) {
    delete next.targetPace;
    delete next.paceVariationSeconds;
  }
  if (!capabilities.supportsDistance && next.target.type === 'distance') {
    next.target = { type: 'time', durationSeconds: SEGMENT_DEFAULTS.run.durationSeconds };
  }
  if (next.audioOverrides) {
    const overrides = { ...next.audioOverrides };
    if (!capabilities.supportsPace) {
      delete overrides.paceAnnouncements;
      delete overrides.paceAlerts;
    }
    if (!capabilities.supportsDistance && overrides.segmentProgress?.basis === 'distance') {
      overrides.segmentProgress = { ...overrides.segmentProgress, basis: 'time' };
    }
    next.audioOverrides = overrides;
  }
  return next;
}

export function applyPickerChoice(
  segment: Segment,
  choice: SegmentPickerChoice,
  inheritedActivity: ActivityType = 'running',
): Segment {
  const nextType = segmentTypeForChoice(choice);
  const defaults = SEGMENT_DEFAULTS[nextType];
  const capabilities = capabilitiesForSegmentChoice(choice, inheritedActivity);
  const purposeChanged = segmentPurpose(segment.segmentType) !== (choice.kind === 'purpose' ? choice.purpose : 'work');
  const prevDefault = SEGMENT_DEFAULTS[segment.segmentType]?.intensity;
  const untouched =
    segment.targetPace == null &&
    segment.intensity === prevDefault;

  let next: Segment = {
    ...segment,
    segmentType: nextType,
    label: segment.label && segment.label !== defaultLabelFor(segment) ? segment.label : undefined,
  };

  if (choice.kind === 'activity') {
    next.activityType = choice.activity;
  } else if (choice.purpose === 'rest' || choice.purpose === 'transition') {
    delete next.activityType;
  }

  if (untouched || purposeChanged) {
    next.intensity = defaults.intensity;
    next.effort = intensityToEffort(defaults.intensity);
  }

  const created = createDefaultSegment(nextType);
  if (segment.target.type === 'distance' && !capabilities.supportsDistance) {
    next.target = created.target;
  } else if (
    (nextType === 'strength' || nextType === 'transition') &&
    segment.segmentType !== nextType &&
    segment.target.type !== 'manual'
  ) {
    // Newly selected strength/transition defaults to open-ended unless the
    // user already chose a compatible time target on the same purpose.
    if (purposeChanged) next.target = { type: 'manual' };
  } else if (purposeChanged && (segment.segmentType === 'strength' || segment.segmentType === 'transition') && segment.target.type === 'manual') {
    next.target = created.target.type === 'manual' ? created.target : created.target;
  }

  return sanitizeSegmentForCapabilities(next, capabilities);
}

function defaultLabelFor(segment: Segment): string {
  switch (segment.segmentType) {
    case 'warmup': return 'Warm Up';
    case 'run': return 'Run';
    case 'recovery': return 'Recovery';
    case 'rest': return 'Rest';
    case 'cooldown': return 'Cool Down';
    case 'walk': return 'Walk';
    case 'bike': return 'Bike';
    case 'strength': return 'Strength';
    case 'transition': return 'Transition';
  }
}

export function inheritedActivityForSegment(
  workout: WorkoutDefinition,
  segmentId: string,
): ActivityType {
  const resolved = resolveWorkoutSegments(workout);
  const match = resolved.find((item) => item.segment.id === segmentId);
  return match?.activity ?? 'running';
}

export function capabilitiesForEditedSegment(
  workout: WorkoutDefinition,
  segment: Segment,
): ActivityCapabilities {
  const resolved = resolveWorkoutSegments({
    ...workout,
    blocks: replaceSegment(workout.blocks, segment),
  });
  return resolved.find((item) => item.segment.id === segment.id)?.capabilities
    ?? getActivityCapabilities('running');
}

function replaceSegment(blocks: WorkoutDefinition['blocks'], segment: Segment): WorkoutDefinition['blocks'] {
  return blocks.map((block) => {
    if (block.blockType === 'segment') return block.id === segment.id ? segment : block;
    return { ...block, blocks: replaceSegment(block.blocks, segment) };
  });
}

/** Sanitize every segment so imported or persisted workouts cannot keep invalid targets. */
export function sanitizeWorkoutDefinition(workout: WorkoutDefinition): WorkoutDefinition {
  const resolved = resolveWorkoutSegments(workout);
  const byId = new Map(resolved.map((item) => [item.segment.id, item]));

  const walk = (blocks: WorkoutDefinition['blocks']): WorkoutDefinition['blocks'] =>
    blocks.map((block) => {
      if (block.blockType === 'repeat') {
        return { ...block, blocks: walk(block.blocks) };
      }
      const info = byId.get(block.id);
      const capabilities = info?.capabilities ?? getActivityCapabilities('running');
      return sanitizeSegmentForCapabilities(block, capabilities);
    });

  return { ...workout, blocks: walk(workout.blocks) };
}
