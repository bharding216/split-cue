/**
 * Resolves effective audio settings for a segment by merging global defaults
 * with sparse per-segment overrides.
 *
 * The resolver supports a two-tier inheritance: global → segment.
 * (Workout-level overrides can be inserted between these tiers later.)
 *
 * Only overridden properties are stored on the segment. Missing properties
 * always fall through to the global setting so that future global changes
 * propagate automatically.
 */

import type { AppSettings, SegmentAudioOverrides } from '../workout/workoutTypes';
import type { CueDistancePreset, HrAnnouncementFrequency, PaceCueFrequency, ProgressCueBasis } from '../pace/paceTypes';
import type { TimeRemainingInterval } from '../workout/workoutTypes';

// ── Resolved shape ───────────────────────────────────────────────────

/** Fully resolved audio settings for one segment, ready for the engine. */
export interface ResolvedSegmentAudio {
  transitionCueEnabled: boolean;
  countdownWarningSeconds: number[];
  // Segment progress
  progressEnabled: boolean;
  progressCueBasis: ProgressCueBasis;
  timeRemainingInterval: TimeRemainingInterval;
  progressCueDistance: CueDistancePreset;
  // Pace announcements
  paceAnnounceEnabled: boolean;
  paceCueBasis: ProgressCueBasis;
  paceCueFrequency: PaceCueFrequency;
  paceCueDistance: CueDistancePreset;
  // Heart rate announcements
  hrAnnounceEnabled: boolean;
  hrAnnouncementFrequency: HrAnnouncementFrequency;
  // Target alerts
  paceAlertEnabled: boolean;
  hrAlertEnabled: boolean;
}

// ── Helpers ──────────────────────────────────────────────────────────

function isProgressEnabled(settings: AppSettings): boolean {
  if (settings.progressCueBasis === 'time') return settings.timeRemainingInterval !== 0;
  if (settings.progressCueBasis === 'distance') return settings.progressCueDistance !== 'off';
  return settings.timeRemainingInterval !== 0 || settings.progressCueDistance !== 'off';
}

// ── Resolver ─────────────────────────────────────────────────────────

/**
 * Merge global settings with optional per-segment overrides.
 * Pass `undefined` for overrides when the segment has no customization.
 */
export function resolveSegmentAudio(
  global: AppSettings,
  overrides?: SegmentAudioOverrides,
): ResolvedSegmentAudio {
  const base: ResolvedSegmentAudio = {
    transitionCueEnabled: global.transitionCueEnabled,
    countdownWarningSeconds: global.countdownWarningSeconds,
    progressEnabled: isProgressEnabled(global),
    progressCueBasis: global.progressCueBasis,
    timeRemainingInterval: global.timeRemainingInterval,
    progressCueDistance: global.progressCueDistance,
    paceAnnounceEnabled: global.paceAnnounceEnabled,
    paceCueBasis: global.paceCueBasis,
    paceCueFrequency: global.paceCueFrequency,
    paceCueDistance: global.paceCueDistance,
    hrAnnounceEnabled: global.hrAnnounceEnabled,
    hrAnnouncementFrequency: global.hrAnnouncementFrequency,
    paceAlertEnabled: global.paceAlertEnabled,
    hrAlertEnabled: global.hrAlertEnabled,
  };

  if (!overrides) return base;

  // Transition cue
  if (overrides.transitionCue != null) {
    base.transitionCueEnabled = overrides.transitionCue.enabled;
  }

  // Countdown warnings
  if (overrides.countdownWarnings != null) {
    base.countdownWarningSeconds = overrides.countdownWarnings.seconds;
  }

  // Segment progress
  if (overrides.segmentProgress != null) {
    if (overrides.segmentProgress.mode === 'off') {
      base.progressEnabled = false;
      base.timeRemainingInterval = 0;
      base.progressCueDistance = 'off';
    } else {
      base.progressEnabled = true;
      if (overrides.segmentProgress.basis != null) base.progressCueBasis = overrides.segmentProgress.basis;
      if (overrides.segmentProgress.timeInterval != null) base.timeRemainingInterval = overrides.segmentProgress.timeInterval;
      if (overrides.segmentProgress.distancePreset != null) base.progressCueDistance = overrides.segmentProgress.distancePreset;
    }
  }

  // Pace announcements
  if (overrides.paceAnnouncements != null) {
    if (overrides.paceAnnouncements.mode === 'off') {
      base.paceAnnounceEnabled = false;
    } else {
      base.paceAnnounceEnabled = true;
      if (overrides.paceAnnouncements.basis != null) base.paceCueBasis = overrides.paceAnnouncements.basis;
      if (overrides.paceAnnouncements.frequency != null) base.paceCueFrequency = overrides.paceAnnouncements.frequency;
      if (overrides.paceAnnouncements.distancePreset != null) base.paceCueDistance = overrides.paceAnnouncements.distancePreset;
    }
  }

  // Heart rate announcements
  if (overrides.heartRateAnnouncements != null) {
    if (overrides.heartRateAnnouncements.mode === 'off') {
      base.hrAnnounceEnabled = false;
    } else {
      base.hrAnnounceEnabled = true;
      if (overrides.heartRateAnnouncements.frequency != null) {
        base.hrAnnouncementFrequency = overrides.heartRateAnnouncements.frequency;
      }
    }
  }

  // Pace alerts
  if (overrides.paceAlerts != null) {
    base.paceAlertEnabled = overrides.paceAlerts.enabled;
  }

  // Heart rate alerts
  if (overrides.heartRateAlerts != null) {
    base.hrAlertEnabled = overrides.heartRateAlerts.enabled;
  }

  return base;
}

/** Count how many individual overrides are set on a segment. */
export function overrideCount(overrides?: SegmentAudioOverrides): number {
  if (!overrides) return 0;
  return Object.keys(overrides).length;
}

/** Produce a short summary of the segment's audio guidance state. */
export function segmentAudioSummary(overrides?: SegmentAudioOverrides): string {
  const count = overrideCount(overrides);
  if (count === 0) return 'Using default settings';
  return `${count} custom ${count === 1 ? 'setting' : 'settings'}`;
}
