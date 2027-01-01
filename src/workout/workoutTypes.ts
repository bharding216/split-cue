/**
 * Core data types for SplitCue workouts.
 *
 * The workout model uses a flat ordered list of Blocks. Each block is either
 * a Segment (a single effort with a completion target) or a RepeatGroup
 * (a set of blocks repeated N times). This cleanly separates structure,
 * purpose, and intensity.
 */

import { DEFAULT_PREMIUM_VOICE_ID } from '../audio/voiceCatalog';
import { applyResolvedActivityToIntervals } from './segmentActivity';
import type { WorkoutHeartRate } from '../heartRate/hrTypes';
import type {
  CueDistancePreset,
  PaceCueFrequency,
  ProgressCueBasis,
  PaceWindowSize,
  PaceUnit,
  SplitDistancePreset,
  DataMode,
  HrAnnouncementFrequency,
  HrAnnouncementFormat,
} from '../pace/paceTypes';

// ── Segment model ────────────────────────────────────────────────────

/** The purpose of a segment within a workout, plus work-activity variants. */
export type SegmentType =
  | 'warmup'
  | 'run'
  | 'recovery'
  | 'rest'
  | 'cooldown'
  | 'walk'
  | 'bike'
  | 'strength'
  | 'transition';

/** How a segment ends. */
export type TargetType = 'time' | 'distance' | 'manual';

/** Named intensity levels. */
export type Intensity = 'recovery' | 'easy' | 'moderate' | 'tempo' | 'hard' | 'sprint';

/** Completion condition for a segment. */
export interface SegmentTarget {
  type: TargetType;
  durationSeconds?: number; // when type is 'time'
  distanceMeters?: number;  // when type is 'distance'
}

// ── Per-segment audio overrides ──────────────────────────────────────

/**
 * Sparse overrides for a segment's audio guidance. Only properties the user
 * explicitly changes are stored; everything else inherits from global settings.
 */
export interface SegmentAudioOverrides {
  transitionCue?: { enabled: boolean };
  countdownWarnings?: { seconds: number[] };
  segmentProgress?: {
    mode: 'off' | 'custom';
    basis?: ProgressCueBasis;
    timeInterval?: TimeRemainingInterval;
    distancePreset?: CueDistancePreset;
  };
  paceAnnouncements?: {
    mode: 'off' | 'custom';
    basis?: ProgressCueBasis;
    frequency?: PaceCueFrequency;
    distancePreset?: CueDistancePreset;
  };
  heartRateAnnouncements?: {
    mode: 'off' | 'custom';
    frequency?: HrAnnouncementFrequency;
  };
  paceAlerts?: { enabled: boolean };
  heartRateAlerts?: { enabled: boolean };
}

/** Keys of SegmentAudioOverrides that can be overridden per segment. */
export const SEGMENT_AUDIO_OVERRIDE_KEYS: readonly (keyof SegmentAudioOverrides)[] = [
  'transitionCue',
  'countdownWarnings',
  'segmentProgress',
  'paceAnnouncements',
  'heartRateAnnouncements',
  'paceAlerts',
  'heartRateAlerts',
];

/** A single effort within a workout. */
export interface Segment {
  id: string;
  blockType: 'segment';
  segmentType: SegmentType;
  label?: string;
  /**
   * Optional user-facing name for this segment, such as "Push-ups".
   * Does not replace activity type, purpose, target, or intensity.
   */
  customName?: string;
  target: SegmentTarget;
  intensity?: Intensity;
  effort?: number; // 1-10 numeric intensity
  targetPace?: number; // min/mile target pace
  paceVariationSeconds?: number; // ±N seconds allowed around targetPace
  targetHeartRate?: number; // bpm heart rate target (ceiling for 'below', lower bound for 'range')
  hrTargetMode?: 'below' | 'range' | 'zone'; // how the HR target is interpreted
  hrTargetMax?: number; // upper bound bpm for 'range' mode
  hrTargetZone?: number; // zone id (1-5) for 'zone' mode
  audioOverrides?: SegmentAudioOverrides;
  /**
   * Optional activity override. When absent, activity is resolved from the
   * segment type, surrounding segments, and the workout default.
   */
  activityType?: import('./activityType').ActivityType;
}

/** A group of blocks repeated a number of times. */
export interface RepeatGroup {
  id: string;
  blockType: 'repeat';
  repetitions: number;
  name?: string;
  blocks: WorkoutBlock[];
}

/** A block in a workout: either a single segment or a repeat group. */
export type WorkoutBlock = Segment | RepeatGroup;

// ── Legacy types (deprecated — kept for migration and downstream compat) ─

/** @deprecated Use SegmentType + Intensity instead. */
export type IntervalType = 'warmup' | 'hard' | 'easy' | 'cooldown';


// ── Workout definition ───────────────────────────────────────────────

/** Where a workout's structure came from, when it wasn't built by hand. */
export type WorkoutOrigin = 'ai_voice' | 'imported' | 'next_run_suggestion';

/** A sender's finished result, carried in a share link. */
export interface SharedResult {
  durationMs: number;
  distanceMeters?: number;
  /** Interval consistency score, 0-100 (see intervalConsistency). */
  consistency?: number;
  /** Average pace of each work rep, seconds per mile. */
  repPaces?: number[];
}

export type ChallengeType = 'time' | 'consistency';

/** Who shared an imported workout, and the result they posted with it. */
export interface SharedFrom {
  code?: string;
  senderName?: string;
  result?: SharedResult;
  /** Set on challenges: what the runs are compared on. */
  challengeType?: ChallengeType;
  /** The recipient changed the structure, so runs can't be compared with the sender's. */
  modified?: boolean;
}

export interface WorkoutDefinition {
  id: string;
  name: string;
  blocks: WorkoutBlock[];
  targetDistanceMeters?: number;
  category?: WorkoutCategory;
  origin?: WorkoutOrigin;
  sharedFrom?: SharedFrom;
  isFavorite?: boolean;
  /** When the workout was pinned. Used to show the most recently pinned first. */
  pinnedAt?: number;
  /** When this configuration was last actually started. Pin, edit, preview, and schedule do not update this. */
  lastUsedAt?: number;
  createdAt: number;
  updatedAt: number;
  /**
   * Overall workout classification. Absent means 'running' (backward compat).
   * Mixed-activity workouts store 'multisport'. Segment-level activity is
   * resolved independently.
   */
  activityType?: import('./activityType').WorkoutClassification;
}

// ── Label presets ────────────────────────────────────────────────────

/** Label presets grouped by segment type. */
export const SEGMENT_LABEL_OPTIONS: Record<SegmentType, readonly string[]> = {
  warmup: ['Warm Up', 'Easy Jog', 'Walk', 'Stride', 'Drills'],
  run: ['Run', 'Sprint', 'Stride', 'Tempo', 'Race Pace', 'Threshold', 'Hill', 'Speed', 'Build Up', 'Fartlek', 'Steady'],
  recovery: ['Walk', 'Jog', 'Recovery', 'Easy Run', 'Rest', 'Reset', 'Float'],
  rest: ['Rest', 'Stop'],
  cooldown: ['Cool Down', 'Easy Jog', 'Walk'],
  walk: ['Walk', 'Power Walk', 'Easy Walk'],
  bike: ['Bike', 'Ride', 'Spin', 'Easy Ride'],
  strength: ['Strength', 'Circuit', 'Bodyweight', 'Weights'],
  transition: ['Transition', 'Changeover'],
} as const;


// ── Flattened interval (engine execution shape) ──────────────────────

/** One segment of a block, as spoken in the block's summary. */
export interface BlockSegmentSummary {
  label: string;
  durationSeconds: number;
  distanceMeters?: number;
  /** Omitted for easy segments, which the summary doesn't qualify. */
  intensity?: Intensity;
}

/** A flattened interval ready for the engine to execute sequentially. */
export interface FlatInterval {
  type: IntervalType;
  durationSeconds: number;
  distanceMeters?: number;
  label: string;
  /** Optional custom name copied from the source segment. */
  customName?: string;
  effort?: number;
  targetPace?: number;
  targetHeartRate?: number;
  hrTargetMode?: 'below' | 'range' | 'zone';
  hrTargetMax?: number;
  index: number;
  blockName?: string;
  blockNumber: number;
  setNumber: number;
  totalSets: number;
  isFirstInSet: boolean;
  isFirstInBlock: boolean;
  blockSegments: BlockSegmentSummary[];
  blockIntervalCount: number;
  /** New: the segment type from the block model. */
  segmentType: SegmentType;
  /** New: the named intensity from the block model. */
  intensity?: Intensity;
  /** Manual target: no time or distance limit, ends when the runner taps Skip. */
  openEnded?: boolean;
  /** Per-segment audio overrides, carried through from the Segment model. */
  audioOverrides?: SegmentAudioOverrides;
  /** True when this interval was appended dynamically after the planned workout completed. */
  freeRunContinuation?: boolean;
  /** Resolved physical activity. Null for rest and transition. */
  activityType?: import('./activityType').ActivityType | null;
  /** Resolved purpose, independent of activity. */
  purpose?: import('./segmentActivity').SegmentPurpose;
  /** Resolved capabilities for this interval. */
  capabilities?: import('./activityType').ActivityCapabilities;
  /** Original segment id, used to match mid-workout edits. */
  segmentId?: string;
  /** True when this repeat group contains at least one custom-named segment. */
  blockHasCustomNames?: boolean;
}

// ── Engine state ─────────────────────────────────────────────────────

export type EnginePhase = 'idle' | 'running' | 'paused' | 'finished';

export interface EngineState {
  phase: EnginePhase;
  intervals: FlatInterval[];
  currentIndex: number;
  intervalEndsAt: number;
  pausedRemaining: number;
  totalElapsedMs: number;
  startedAt: number;
}

// ── Mid-workout audio mute ────────────────────────────────────────────

/** How long audio alerts are muted for. */
export type MuteDuration =
  | { type: 'minutes'; minutes: number }
  | { type: 'next_segment' }
  | { type: 'remainder' };

/** Runtime audio mute override applied during a workout. */
export interface AudioMuteOverride {
  /** Whether all audio is currently muted. */
  allMuted: boolean;
  /** When the mute expires (epoch ms). Null for segment/remainder mutes. */
  expiresAt: number | null;
  /** The mute type for auto-clearing logic. */
  muteDuration: MuteDuration | null;
  /** Independent per-category mutes (e.g. HR alerts muted while keeping segment announcements). */
  categoryMutes: {
    heartRateAlerts?: boolean;
    paceAlerts?: boolean;
    segmentAnnouncements?: boolean;
    countdowns?: boolean;
    timeUpdates?: boolean;
    distanceUpdates?: boolean;
  };
}

export const DEFAULT_AUDIO_MUTE: AudioMuteOverride = {
  allMuted: false,
  expiresAt: null,
  muteDuration: null,
  categoryMutes: {},
};

// ── GPS & history ────────────────────────────────────────────────────

export interface RoutePoint {
  lat: number;
  lng: number;
  alt: number | null;
  ts: number;
  /** Cumulative distance in meters from the odometer at this fix. */
  dist: number;
  /** OS-reported (Doppler) speed in m/s, if available. Added in 1.14.0. */
  spd?: number | null;
  /** Horizontal accuracy in meters reported by the OS. Added in 1.14.0. */
  acc?: number | null;
  /** GPS leg index. Discontinuities between legs must not be drawn as a continuous route. */
  leg?: number;
  /** Activity recorded at this point, when known. */
  activityType?: import('./activityType').ActivityType;
}

export interface IntervalSplit {
  label: string;
  type: IntervalType;
  plannedDurationSec: number;
  actualDurationMs: number;
  distanceMeters: number | null;
  avgPaceMinPerMile: number | null;
  avgPaceMinPerKm: number | null;
  targetPace: number | undefined;
  targetHeartRate?: number;
  effort: number | undefined;
  /** Segment type of the interval; absent on splits recorded before heart rate support. */
  segmentType?: SegmentType;
  /** Workout time when the interval started, excluding pauses (ms). */
  startElapsedMs?: number;
  /** Workout time when the interval ended, excluding pauses (ms). */
  endElapsedMs?: number;
  avgHr?: number;
  maxHr?: number;
  /** Recovery and rest only: how far heart rate fell over the interval (bpm). */
  hrRecoveryDrop?: number;
  /** True when this split was recorded during post-workout free-run continuation. */
  freeRunContinuation?: boolean;
  /** Resolved activity for this executed segment. Null for rest/transition. */
  activityType?: import('./activityType').ActivityType | null;
  /** Resolved purpose of the executed segment. */
  purpose?: import('./segmentActivity').SegmentPurpose;
  /** Original segment id when known. */
  segmentId?: string;
  /** Snapshot of the custom name at execution time, if one was set. */
  customName?: string;
}

// ── Workout Tags ─────────────────────────────────────────────────────

export type WorkoutTagCategory = 'feel' | 'type';

export interface WorkoutTagGroup {
  category: WorkoutTagCategory;
  label: string;
  icon: string;
  tags: readonly string[];
}

// Tag names match earlier presets so existing history keeps its colors.
// Anything more specific (weather, company, terrain) belongs in notes.
export const WORKOUT_TAG_GROUPS: readonly WorkoutTagGroup[] = [
  {
    category: 'feel',
    label: 'How It Felt',
    icon: 'heart-outline',
    tags: ['Strong', 'Good', 'OK', 'Tough'],
  },
  {
    category: 'type',
    label: 'Run Type',
    icon: 'footsteps-outline',
    tags: ['Easy Day', 'Long Run', 'Tempo', 'Speed Work', 'Race', 'Trail', 'Treadmill', 'Stroller'],
  },
] as const;

export const ALL_PRESET_TAGS: readonly string[] = WORKOUT_TAG_GROUPS.flatMap((g) => g.tags);

export const WORKOUT_NOTES_MAX_LENGTH = 1000;

// ── Quick Start & Completed Workout ──────────────────────────────────

export type QuickStartType =
  | 'free_run'
  | 'distance'
  | 'timed'
  | 'intervals'
  | 'tempo'
  | 'easy_run'
  | 'run_walk'
  | 'custom'
  | 'indoor_bike'
  | 'strength'
  | 'circuit'
  | 'brick';

/** Conditions at the end of a run, from Apple WeatherKit. Stored in metric. */
export interface RunWeather {
  /** WeatherKit condition code, e.g. "PartlyCloudy". */
  conditionCode: string;
  temperatureC: number;
  feelsLikeC: number;
  /** Relative humidity, 0–1. */
  humidity: number;
  windSpeedKph: number;
  windGustKph?: number;
  precipitationMmPerHour: number;
  uvIndex: number;
  daylight: boolean;
  /** When WeatherKit observed these conditions (epoch ms). */
  observedAt: number;
}

export interface CompletedWorkout {
  id: string;
  workoutId: string;
  workoutName: string;
  completedAt: number;
  /** Last local edit (tags, notes, etc.); used by cloud sync to pick the newer copy. */
  updatedAt?: number;
  totalDurationMs: number;
  splits?: IntervalSplit[];
  totalDistanceMeters?: number;
  route?: RoutePoint[];
  tags?: string[];
  notes?: string;
  /** Set once the run has been uploaded, so it isn't uploaded twice. */
  stravaActivityId?: number;
  configuration?: WorkoutDefinition;
  templateId?: string;
  planWorkoutId?: string;
  quickStartType?: QuickStartType;
  /** Only GPS runs have weather: it's looked up at the route's last point. */
  weather?: RunWeather;
  /** Recorded when a heart rate monitor was connected. */
  heartRate?: WorkoutHeartRate;
  /** Shadow odometer diagnostics (present when distanceAlgorithm was 'shadow'). Added in 1.14.0. */
  shadowDiagnostics?: {
    positionalMeters: number;
    movingCount: number;
    stationaryCount: number;
    speedComparisons?: { ts: number; dopplerMps: number; positionalMps: number; bias: number }[];
  };
  /**
   * Classification of what was actually performed. Absent means 'running'.
   * Mixed-activity workouts store 'multisport'. Later edits to the planned
   * workout must not change this value.
   */
  activityType?: import('./activityType').WorkoutClassification;
  /** Per-activity durations from executed splits, in milliseconds. */
  activityDurationsMs?: Partial<Record<import('./activityType').ActivityType | 'transition' | 'rest', number>>;
  /** Eligible running distance from executed running splits, in meters. */
  runningDistanceMeters?: number;
  /** Eligible walking distance from executed walking splits, in meters. */
  walkingDistanceMeters?: number;
}

// ── Settings ─────────────────────────────────────────────────────────

export type AudioCueMode = 'voice' | 'beeps' | 'both' | 'silent';
export type TimeRemainingInterval = 0 | 15 | 30 | 45 | 60 | 120;
/** Step for total-elapsed-time callouts (seconds). */
export type TimeCalloutStep = 60 | 120 | 300 | 600;
export type VoiceEngine = 'device' | 'premium';
/**
 * How SplitCue handles competing audio (music, podcasts) during cues.
 * - 'mix': No interference — cues play alongside other audio.
 * - 'duck': Lower the volume of other audio during cues.
 * - 'pause': Pause other audio during cues, resume when the cue finishes.
 */
export type AudioInterruptionMode = 'mix' | 'duck' | 'pause';

export interface AppSettings {
  audioCueMode: AudioCueMode;
  hapticEnabled: boolean;
  countdownWarningSeconds: number[];
  keepScreenOn: boolean;
  timeRemainingInterval: TimeRemainingInterval;
  progressCueBasis: ProgressCueBasis;
  progressCueDistance: CueDistancePreset;
  voiceIdentifier: string | null;
  voiceEngine: VoiceEngine;
  premiumVoiceId: string;
  /** How competing audio is handled during cues. */
  audioInterruptionMode: AudioInterruptionMode;
  /** @deprecated Use audioInterruptionMode instead. Kept for migration. */
  duckOtherAudio: boolean;

  // ── Tracking (what SplitCue measures) ──
  /** Whether GPS pace/distance tracking is on. */
  paceTrackingEnabled: boolean;
  paceWindow: PaceWindowSize;
  paceUnit: PaceUnit;
  /** Whether heart rate recording is on. */
  hrRecordEnabled: boolean;

  // ── Audio guidance (what SplitCue communicates) ──
  /** Whether to play transition cues between segments. */
  transitionCueEnabled: boolean;
  /** Whether pace is announced during runs (requires GPS tracking). */
  paceAnnounceEnabled: boolean;
  paceCueFrequency: PaceCueFrequency;
  paceCueBasis: ProgressCueBasis;
  paceCueDistance: CueDistancePreset;
  paceCueOnlyWithTarget: boolean;
  /** Whether heart rate is announced during runs (requires HR recording). */
  hrAnnounceEnabled: boolean;
  hrAnnouncementFrequency: HrAnnouncementFrequency;
  hrAnnouncementFormat: HrAnnouncementFormat;
  /** Announce total distance covered at regular intervals during any run. */
  distanceCalloutEnabled: boolean;
  distanceCalloutStep: CueDistancePreset;
  /** Announce total elapsed time at regular intervals during any run. */
  timeCalloutEnabled: boolean;
  timeCalloutStep: TimeCalloutStep;

  // ── Target alerts ──
  /** Whether pace target alerts are enabled during workouts. */
  paceAlertEnabled: boolean;
  /** Whether heart rate target alerts are enabled during workouts. */
  hrAlertEnabled: boolean;

  // ── Notifications ──
  /** Show a local notification when a workout finishes in the background. */
  workoutCompleteNotification: boolean;

  // ── Other ──
  stravaAutoUpload: boolean;
  splitDistance: SplitDistancePreset;
  /**
   * Which distance algorithm drives cumulative distance, interval transitions,
   * and saved workout distance.
   * - 'speed': Production speed-integration-first odometer (default).
   * - 'positional': Accuracy-aware positional Haversine odometer (candidate).
   * - 'shadow': Production is authoritative; positional runs in parallel and
   *   stores lightweight diagnostics for comparison.
   */
  distanceAlgorithm: DistanceAlgorithm;

  // ── Derived / legacy (set by normalizeSettings, do not write directly) ──
  /** @deprecated Derived from paceTrackingEnabled + paceAnnounceEnabled. */
  paceMode: DataMode;
  /** @deprecated Derived from hrRecordEnabled + hrAnnounceEnabled. */
  hrMode: DataMode;
}

export type DistanceAlgorithm = 'speed' | 'positional' | 'shadow';

export const DEFAULT_SETTINGS: AppSettings = {
  audioCueMode: 'both',
  hapticEnabled: true,
  countdownWarningSeconds: [10],
  keepScreenOn: true,
  timeRemainingInterval: 60,
  progressCueBasis: 'auto',
  progressCueDistance: 'full',
  voiceIdentifier: null,
  voiceEngine: 'premium',
  premiumVoiceId: DEFAULT_PREMIUM_VOICE_ID,
  audioInterruptionMode: 'duck',
  duckOtherAudio: true,
  // Tracking
  paceTrackingEnabled: true,
  paceWindow: 30,
  paceUnit: 'minPerMile',
  hrRecordEnabled: true,
  // Audio guidance
  transitionCueEnabled: true,
  paceAnnounceEnabled: true,
  paceCueFrequency: 30,
  paceCueBasis: 'auto',
  paceCueDistance: 'half',
  paceCueOnlyWithTarget: false,
  hrAnnounceEnabled: false,
  hrAnnouncementFrequency: 60,
  hrAnnouncementFormat: 'long',
  distanceCalloutEnabled: false,
  distanceCalloutStep: 'full',
  timeCalloutEnabled: false,
  timeCalloutStep: 300,
  // Target alerts
  paceAlertEnabled: true,
  hrAlertEnabled: true,
  // Notifications
  workoutCompleteNotification: true,
  // Other
  stravaAutoUpload: false,
  splitDistance: 'full',
  distanceAlgorithm: 'speed',
  // Derived (set by normalizeSettings)
  paceMode: 'announce',
  hrMode: 'record',
};

// ── Segment helpers ──────────────────────────────────────────────────

function resolvedCustomName(value: string | undefined): string | undefined {
  const trimmed = value?.replace(/\s+/g, ' ').trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, 50);
}

function resolvedSegmentLabel(seg: Segment): string {
  return resolvedCustomName(seg.customName) || seg.label || defaultSegmentLabel(seg.segmentType);
}

/** Default user-facing label for a segment type. */
export function defaultSegmentLabel(st: SegmentType): string {
  switch (st) {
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

/** Map a SegmentType + Intensity to the legacy IntervalType for engine/color compat. */
export function segmentToIntervalType(st: SegmentType, intensity?: Intensity): IntervalType {
  switch (st) {
    case 'warmup': return 'warmup';
    case 'cooldown': return 'cooldown';
    case 'rest':
    case 'recovery':
    case 'walk':
    case 'transition': return 'easy';
    case 'run':
    case 'bike':
    case 'strength':
      if (!intensity) return 'hard';
      return (intensity === 'recovery' || intensity === 'easy') ? 'easy' : 'hard';
  }
}

/** Get the durationSeconds for a segment (0 for distance/manual targets). */
function segmentDuration(seg: Segment): number {
  return seg.target.type === 'time' ? (seg.target.durationSeconds ?? 0) : 0;
}

/** Get the distanceMeters for a segment (undefined for time/manual targets). */
function segmentDistance(seg: Segment): number | undefined {
  return seg.target.type === 'distance' ? seg.target.distanceMeters : undefined;
}

/** Map named intensity to a numeric effort (1-10). */
export function intensityToEffort(intensity?: Intensity): number | undefined {
  if (!intensity) return undefined;
  switch (intensity) {
    case 'recovery': return 2;
    case 'easy': return 3;
    case 'moderate': return 5;
    case 'tempo': return 7;
    case 'hard': return 8;
    case 'sprint': return 10;
  }
}

/** Map a numeric effort (1-10) to the nearest named intensity. */
export function effortToIntensity(effort: number): Intensity {
  if (effort <= 2) return 'recovery';
  if (effort <= 3) return 'easy';
  if (effort <= 5) return 'moderate';
  if (effort <= 7) return 'tempo';
  if (effort <= 9) return 'hard';
  return 'sprint';
}

// ── Speech helpers ───────────────────────────────────────────────────

export function formatDurationForSpeech(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins > 0 && secs > 0) {
    return `${mins} ${mins === 1 ? 'minute' : 'minutes'} ${secs} ${secs === 1 ? 'second' : 'seconds'}`;
  } else if (mins > 0) {
    return `${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
  }
  return `${secs} ${secs === 1 ? 'second' : 'seconds'}`;
}

export function formatTime(totalSeconds: number): string {
  const mins = Math.floor(Math.abs(totalSeconds) / 60);
  const secs = Math.floor(Math.abs(totalSeconds) % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ── Distance helpers ─────────────────────────────────────────────────

export const METERS_PER_MILE = 1609.344;
export const METERS_PER_KM = 1000;
export const DISTANCE_INTERVAL_MAX_MS = 12 * 60 * 60 * 1000;

export const RACE_DISTANCES = {
  '5K': 5000,
  '10K': 10000,
  'Half Marathon': 21097,
  'Marathon': 42195,
} as const;

export function isDistanceInterval(interval: { durationSeconds: number; distanceMeters?: number }): boolean {
  return !!(interval.distanceMeters && interval.distanceMeters > 0 && !interval.durationSeconds);
}

/** Whether an interval has no time limit: it ends on distance, or when the runner taps Skip. */
export function isUntimedInterval(interval: { durationSeconds: number; distanceMeters?: number; openEnded?: boolean }): boolean {
  return isDistanceInterval(interval) || !!interval.openEnded;
}

export function formatDistanceForSpeech(meters: number): string {
  if (Math.abs(meters - METERS_PER_MILE) < 10) return '1 mile';
  if (Math.abs(meters - METERS_PER_MILE * 0.5) < 10) return 'half mile';
  if (Math.abs(meters - METERS_PER_MILE * 0.25) < 10) return 'quarter mile';
  if (Math.abs(meters - 400) < 5) return '400 meters';
  if (Math.abs(meters - 800) < 5) return '800 meters';
  if (Math.abs(meters - 1000) < 5) return '1 kilometer';
  if (Math.abs(meters - 5000) < 50) return '5 K';
  if (Math.abs(meters - 10000) < 100) return '10 K';
  if (Math.abs(meters - 21097) < 100) return 'half marathon';
  if (Math.abs(meters - 42195) < 200) return 'marathon';
  if (meters >= METERS_PER_MILE) {
    const miles = meters / METERS_PER_MILE;
    const rounded = Math.round(miles * 10) / 10;
    return `${rounded} ${rounded === 1 ? 'mile' : 'miles'}`;
  }
  if (meters >= 1000) {
    const km = meters / METERS_PER_KM;
    return `${Math.round(km * 10) / 10} kilometers`;
  }
  return `${Math.round(meters)} meters`;
}

/**
 * Speak a cue distance in the runner's unit.
 * Mile steps use quarter-mile words ("half mile", "1 and a quarter miles").
 * Kilometer steps use meters under 1 km, then whole and half kilometers.
 */
export function formatCueDistanceForSpeech(
  meters: number,
  unit: 'minPerMile' | 'minPerKm',
): string {
  if (unit === 'minPerMile') {
    const quarters = Math.round((meters / METERS_PER_MILE) * 4);
    const whole = Math.floor(quarters / 4);
    const rem = ((quarters % 4) + 4) % 4;
    if (whole <= 0) {
      if (rem === 1) return 'quarter mile';
      if (rem === 2) return 'half mile';
      if (rem === 3) return 'three quarters of a mile';
      return formatDistanceForSpeech(meters);
    }
    if (rem === 0) return `${whole} ${whole === 1 ? 'mile' : 'miles'}`;
    const fraction = rem === 1 ? 'a quarter' : rem === 2 ? 'a half' : 'three quarters';
    return `${whole} and ${fraction} miles`;
  }

  if (meters < METERS_PER_KM) return `${Math.round(meters)} meters`;
  const quarters = Math.round((meters / METERS_PER_KM) * 4);
  const whole = Math.floor(quarters / 4);
  const rem = ((quarters % 4) + 4) % 4;
  if (whole <= 0) return `${Math.round(meters)} meters`;
  if (rem === 0) return `${whole} ${whole === 1 ? 'kilometer' : 'kilometers'}`;
  if (rem === 2) return `${whole} and a half kilometers`;
  return `${quarters / 4} kilometers`;
}

export function formatDistanceShort(meters: number, unit: 'minPerMile' | 'minPerKm'): string {
  if (unit === 'minPerMile') {
    return `${(meters / METERS_PER_MILE).toFixed(2)} mi`;
  }
  return `${(meters / METERS_PER_KM).toFixed(2)} km`;
}

// ── Flatten ──────────────────────────────────────────────────────────

/** Summarize a segment for spoken block summaries. */
function summarizeSegment(seg: Segment, withIntensity: boolean): BlockSegmentSummary {
  return {
    label: resolvedSegmentLabel(seg),
    durationSeconds: segmentDuration(seg),
    distanceMeters: segmentDistance(seg),
    intensity: withIntensity && seg.intensity !== 'easy' ? seg.intensity : undefined,
  };
}

/**
 * Recursively flatten a list of WorkoutBlocks into sequential FlatIntervals.
 * RepeatGroups expand their children N times.
 */
function flattenBlockTree(
  blocks: WorkoutBlock[],
  startIdx: number,
  startBlockNumber: number,
): { items: FlatInterval[]; nextIdx: number; nextBlockNumber: number } {
  const items: FlatInterval[] = [];
  let idx = startIdx;
  let blockNum = startBlockNumber;

  for (const block of blocks) {
    if (block.blockType === 'segment') {
      const seg = block;
      items.push({
        type: segmentToIntervalType(seg.segmentType, seg.intensity),
        durationSeconds: segmentDuration(seg),
        distanceMeters: segmentDistance(seg),
        label: resolvedSegmentLabel(seg),
        customName: resolvedCustomName(seg.customName),
        effort: seg.effort ?? (seg.intensity ? intensityToEffort(seg.intensity) : undefined),
        targetPace: seg.targetPace,
        targetHeartRate: seg.targetHeartRate,
        hrTargetMode: seg.hrTargetMode,
        hrTargetMax: seg.hrTargetMax,
        index: idx++,
        blockName: undefined,
        blockNumber: blockNum,
        setNumber: 1,
        totalSets: 1,
        isFirstInSet: true,
        isFirstInBlock: true,
        blockSegments: [summarizeSegment(seg, false)],
        blockIntervalCount: 1,
        segmentType: seg.segmentType,
        intensity: seg.intensity,
        openEnded: seg.target.type === 'manual' || undefined,
        audioOverrides: seg.audioOverrides,
        segmentId: seg.id,
        activityType: seg.activityType,
      });
      blockNum++;
    } else {
      const rg = block;
      const innerSegments = collectSegments(rg.blocks);
      const summary = innerSegments.map((s) => summarizeSegment(s, true));
      const blockHasCustomNames = innerSegments.some((s) => resolvedCustomName(s.customName) != null);

      for (let r = 0; r < rg.repetitions; r++) {
        let innerIdx = 0;
        for (const inner of rg.blocks) {
          if (inner.blockType === 'segment') {
            const seg = inner;
            items.push({
              type: segmentToIntervalType(seg.segmentType, seg.intensity),
              durationSeconds: segmentDuration(seg),
              distanceMeters: segmentDistance(seg),
              label: resolvedSegmentLabel(seg),
              customName: resolvedCustomName(seg.customName),
              blockHasCustomNames,
              effort: seg.effort ?? (seg.intensity ? intensityToEffort(seg.intensity) : undefined),
              targetPace: seg.targetPace,
              targetHeartRate: seg.targetHeartRate,
              hrTargetMode: seg.hrTargetMode,
              hrTargetMax: seg.hrTargetMax,
              index: idx++,
              blockName: rg.name,
              blockNumber: blockNum,
              setNumber: r + 1,
              totalSets: rg.repetitions,
              isFirstInSet: innerIdx === 0,
              isFirstInBlock: innerIdx === 0 && r === 0,
              blockSegments: summary,
              blockIntervalCount: innerSegments.length,
              segmentType: seg.segmentType,
              intensity: seg.intensity,
              openEnded: seg.target.type === 'manual' || undefined,
              audioOverrides: seg.audioOverrides,
              segmentId: seg.id,
              activityType: seg.activityType,
            });
            innerIdx++;
          } else {
            const nested = flattenBlockTree([inner], idx, blockNum);
            for (const fi of nested.items) {
              fi.blockNumber = blockNum;
              fi.setNumber = r + 1;
              fi.totalSets = rg.repetitions;
            }
            items.push(...nested.items);
            idx = nested.nextIdx;
            innerIdx += nested.items.length;
          }
        }
      }
      blockNum++;
    }
  }

  return { items, nextIdx: idx, nextBlockNumber: blockNum };
}

/** Collect all top-level segments from a list of blocks (for summaries). */
function collectSegments(blocks: WorkoutBlock[]): Segment[] {
  if (!Array.isArray(blocks)) return [];
  const result: Segment[] = [];
  for (const b of blocks) {
    if (b.blockType === 'segment') result.push(b);
    else result.push(...collectSegments(b.blocks));
  }
  return result;
}

/** Flatten a WorkoutDefinition into an ordered list of FlatIntervals. */
export function flattenWorkout(def: WorkoutDefinition): FlatInterval[] {
  if (!Array.isArray(def.blocks) || def.blocks.length === 0) return [];
  const result = flattenBlockTree(def.blocks, 0, 1);
  return applyResolvedActivityToIntervals(def, result.items);
}

/** Calculate total duration of a workout in seconds. */
export function totalWorkoutSeconds(def: WorkoutDefinition): number {
  return flattenWorkout(def).reduce((sum, i) => sum + i.durationSeconds, 0);
}

/** Pace assumed for distance intervals without a target pace, in min/mile (about 6:13/km). */
export const ESTIMATE_PACE_MIN_PER_MILE = 10;

/**
 * Planned run time in seconds. Distance intervals have no duration of their
 * own, so they're estimated from their target pace (or a typical easy pace).
 * Manual intervals have no plan and add nothing.
 */
export function estimatedPlannedSeconds(
  intervals: Pick<FlatInterval, 'durationSeconds' | 'distanceMeters' | 'targetPace'>[],
): number {
  const total = intervals.reduce((sum, i) => {
    if (i.durationSeconds > 0) return sum + i.durationSeconds;
    if (i.distanceMeters && i.distanceMeters > 0) {
      const pace = i.targetPace && i.targetPace > 0 ? i.targetPace : ESTIMATE_PACE_MIN_PER_MILE;
      return sum + (i.distanceMeters / METERS_PER_MILE) * pace * 60;
    }
    return sum;
  }, 0);
  return Math.round(total);
}

// ── Block tree walkers ───────────────────────────────────────────────

/** Recursively walk the block tree, calling fn on every Segment. */
function walkSegments(blocks: WorkoutBlock[], fn: (seg: Segment, repeatMultiplier: number) => void, multiplier = 1): void {
  if (!Array.isArray(blocks)) return;
  for (const b of blocks) {
    if (b.blockType === 'segment') {
      fn(b, multiplier);
    } else {
      walkSegments(b.blocks, fn, multiplier * b.repetitions);
    }
  }
}

/** Whether a workout has any distance-based features. */
export function hasDistanceFeature(def: WorkoutDefinition): boolean {
  if (def.targetDistanceMeters) return true;
  let found = false;
  walkSegments(def.blocks, (seg) => {
    if (seg.target.type === 'distance' && seg.target.distanceMeters && seg.target.distanceMeters > 0) {
      found = true;
    }
  });
  return found;
}

/** Distance features that the resolved activity can actually execute. */
export function hasExecutableDistanceFeature(def: WorkoutDefinition): boolean {
  return flattenWorkout(def).some(
    (interval) =>
      !!interval.distanceMeters &&
      interval.distanceMeters > 0 &&
      (interval.capabilities?.supportsDistance ?? true),
  ) || (!!def.targetDistanceMeters && flattenWorkout(def).some((i) => i.capabilities?.supportsDistance));
}

/**
 * Number of work efforts in the workout: 'run' segments, counted once per
 * repetition. Warmup, cooldown, recovery, and rest don't count.
 */
export function workRepCount(def: WorkoutDefinition): number {
  let count = 0;
  walkSegments(def.blocks, (seg, mult) => {
    if (seg.segmentType === 'run') count += mult;
  });
  return count;
}

/** Total target distance for the workout (if any). */
export function totalWorkoutDistanceMeters(def: WorkoutDefinition): number | null {
  if (def.targetDistanceMeters) return def.targetDistanceMeters;
  let total = 0;
  walkSegments(def.blocks, (seg, mult) => {
    if (seg.target.type === 'distance' && seg.target.distanceMeters) {
      total += seg.target.distanceMeters * mult;
    }
  });
  return total > 0 ? total : null;
}

// ── Duration display ─────────────────────────────────────────────────

/**
 * Workout structure types for the preview header:
 * - 'time': all segments are time-based → "30:00"
 * - 'distance': all segments are distance-based → "5.00 mi"
 * - 'open_ended': all segments are manual → "Open-ended"
 * - 'mixed_time_distance': mix of time + distance → "10 min + 3 mi"
 * - 'timed_and_open': time/distance segments plus manual → "Open-ended · 10 min of timed segments"
 */
export type DurationDisplayType =
  | 'time'
  | 'distance'
  | 'open_ended'
  | 'mixed_time_distance'
  | 'timed_and_open';

export interface DurationDisplay {
  type: DurationDisplayType;
  /** Short header label (e.g. "Total duration", "Duration", "Total distance"). */
  label: string;
  /** Formatted value (e.g. "30:00", "Open-ended", "5.00 mi"). */
  value: string;
  /** Optional subtitle shown under the value (e.g. "Run until you're ready to stop."). */
  subtitle?: string;
}

/**
 * Analyze a workout's completion criteria and return the appropriate
 * header label + value for display in previews and summaries.
 */
export function workoutDurationDisplay(
  def: WorkoutDefinition,
  paceUnit: 'minPerMile' | 'minPerKm' = 'minPerMile',
): DurationDisplay {
  let totalTimeSec = 0;
  let totalDistMeters = 0;
  let hasTime = false;
  let hasDistance = false;
  let hasManual = false;

  walkSegments(def.blocks, (seg, mult) => {
    switch (seg.target.type) {
      case 'time':
        hasTime = true;
        totalTimeSec += (seg.target.durationSeconds ?? 0) * mult;
        break;
      case 'distance':
        hasDistance = true;
        totalDistMeters += (seg.target.distanceMeters ?? 0) * mult;
        break;
      case 'manual':
        hasManual = true;
        break;
    }
  });

  const hasTimed = hasTime || hasDistance;

  // Pure open-ended (no timed segments at all)
  if (hasManual && !hasTimed) {
    return {
      type: 'open_ended',
      label: 'Duration',
      value: 'Open-ended',
      subtitle: 'Continue until you\u2019re ready to stop.',
    };
  }

  // Open-ended with some timed segments
  if (hasManual && hasTimed) {
    const parts: string[] = [];
    if (totalTimeSec > 0) {
      const mins = Math.round(totalTimeSec / 60);
      parts.push(`${mins} min`);
    }
    if (totalDistMeters > 0) {
      parts.push(formatDistanceShort(totalDistMeters, paceUnit));
    }
    return {
      type: 'timed_and_open',
      label: 'Duration',
      value: 'Open-ended',
      subtitle: parts.length > 0
        ? `${parts.join(' + ')} of timed segments`
        : undefined,
    };
  }

  // Pure distance (no time segments)
  if (hasDistance && !hasTime) {
    return {
      type: 'distance',
      label: 'Total distance',
      value: formatDistanceShort(totalDistMeters, paceUnit),
    };
  }

  // Mixed time + distance
  if (hasTime && hasDistance) {
    const mins = Math.round(totalTimeSec / 60);
    return {
      type: 'mixed_time_distance',
      label: 'Total duration',
      value: `${mins} min + ${formatDistanceShort(totalDistMeters, paceUnit)}`,
    };
  }

  // Pure time-based (default)
  return {
    type: 'time',
    label: 'Total duration',
    value: formatTime(totalTimeSec),
  };
}

// ── Workout categorization ───────────────────────────────────────────

/** 'other' is for workouts whose type can't be determined; never guess 'easy'. */
export type WorkoutCategory = 'easy' | 'tempo' | 'intervals' | 'long_run' | 'race' | 'other';

export const WORKOUT_CATEGORIES: readonly WorkoutCategory[] = [
  'easy', 'tempo', 'intervals', 'long_run', 'race', 'other',
];

const LEGACY_CATEGORY_MAP: Record<string, WorkoutCategory> = {
  distance: 'easy',
  timed: 'easy',
};

/** Normalize a stored or AI-provided category; undefined when unrecognized. */
export function parseWorkoutCategory(value: unknown): WorkoutCategory | undefined {
  if (typeof value !== 'string') return undefined;
  const v = value.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if ((WORKOUT_CATEGORIES as readonly string[]).includes(v)) return v as WorkoutCategory;
  return LEGACY_CATEGORY_MAP[v];
}

export function categorizeWorkout(def: WorkoutDefinition): WorkoutCategory {
  return parseWorkoutCategory(def.category) ?? inferCategory(def);
}

/**
 * Pin the effective category onto a copy that's leaving its original context
 * (e.g. a calendar workout saved to My Workouts), so later edits to the name
 * or blocks don't silently reclassify it.
 */
export function withResolvedCategory(def: WorkoutDefinition): WorkoutDefinition {
  const category = categorizeWorkout(def);
  return { ...def, category: category === 'other' ? undefined : category };
}

const CATEGORY_KEYWORDS: [RegExp, WorkoutCategory][] = [
  [/\b(race(?!\s*pace)|time[\s-]?trial|parkrun)\b/i, 'race'],
  [/\blong[\s-]?run\b/i, 'long_run'],
  [/\b(tempo|threshold|lactate|cruise)\b/i, 'tempo'],
  [/\b(intervals?|repeats?|reps|fartlek|hills?|track|speed|vo2|ladder|pyramid)\b/i, 'intervals'],
  [/\blong\b/i, 'long_run'],
  [/\b(easy|recovery|shake[\s-]?out|aerobic|base)\b/i, 'easy'],
];

function categoryFromText(text: string | undefined): WorkoutCategory | undefined {
  if (!text) return undefined;
  return CATEGORY_KEYWORDS.find(([re]) => re.test(text))?.[1];
}

const HARDISH_INTENSITIES: ReadonlySet<Intensity> = new Set(['moderate', 'tempo', 'hard', 'sprint']);

function inferCategory(def: WorkoutDefinition): WorkoutCategory {
  // What the workout is called is the clearest statement of what it is.
  const fromName = categoryFromText(def.name);
  if (fromName) return fromName;

  if (def.targetDistanceMeters) {
    const d = def.targetDistanceMeters;
    const isRaceDist =
      Math.abs(d - 5000) < 100 ||
      Math.abs(d - 10000) < 100 ||
      Math.abs(d - 21097) < 200 ||
      Math.abs(d - 42195) < 300;
    if (isRaceDist) return 'race';
  }

  if (!Array.isArray(def.blocks) || def.blocks.length === 0) return 'other';

  const hasRepeats = def.blocks.some(
    (b) => b.blockType === 'repeat' && b.repetitions > 1 && b.blocks.length > 1
  );
  const repeatGroups = def.blocks.filter((b) => b.blockType === 'repeat');
  if (hasRepeats || repeatGroups.length > 1) return 'intervals';

  const runs: Segment[] = [];
  let runSeconds = 0;
  let runMeters = 0;
  walkSegments(def.blocks, (seg, mult) => {
    if (seg.segmentType !== 'run') return;
    runs.push(seg);
    if (seg.target.type === 'time') runSeconds += (seg.target.durationSeconds ?? 0) * mult;
    if (seg.target.type === 'distance') runMeters += (seg.target.distanceMeters ?? 0) * mult;
  });
  if (runs.length === 0) return 'other';

  const hardish = runs.filter((s) => s.intensity && HARDISH_INTENSITIES.has(s.intensity));
  if (hardish.length > 0) {
    const fast = hardish.some((s) => s.intensity === 'hard' || s.intensity === 'sprint');
    return hardish.length > 1 && fast ? 'intervals' : 'tempo';
  }

  // Segments with a target pace but no named intensity (common in AI workouts)
  // are often named for what they are.
  for (const seg of runs) {
    const fromLabel = categoryFromText(seg.label);
    if (fromLabel) return fromLabel;
  }

  const noHardSignal = runs.every(
    (s) => s.intensity === 'easy' || s.intensity === 'recovery' || (!s.intensity && s.targetPace == null),
  );
  if (noHardSignal && (runSeconds >= 2700 || runMeters >= 8000)) return 'long_run';
  if (runs.every((s) => s.intensity === 'easy' || s.intensity === 'recovery')) return 'easy';

  return 'other';
}

// ── Block construction helpers ───────────────────────────────────────

/** Create a new Segment with sensible defaults. */
export function createSegment(
  segmentType: SegmentType = 'run',
  overrides?: Partial<Omit<Segment, 'id' | 'blockType'>>,
): Segment {
  return {
    id: generateId(),
    blockType: 'segment',
    segmentType,
    target: { type: 'time', durationSeconds: segmentType === 'rest' ? 60 : 180 },
    ...overrides,
  };
}

/** Starting values for a newly added segment of each type. */
export const SEGMENT_DEFAULTS: Record<SegmentType, { durationSeconds: number; intensity?: Intensity }> = {
  warmup: { durationSeconds: 600, intensity: 'easy' },
  run: { durationSeconds: 300, intensity: 'moderate' },
  recovery: { durationSeconds: 120, intensity: 'recovery' },
  rest: { durationSeconds: 60, intensity: 'recovery' },
  cooldown: { durationSeconds: 300, intensity: 'easy' },
  walk: { durationSeconds: 300, intensity: 'easy' },
  bike: { durationSeconds: 1200, intensity: 'easy' },
  strength: { durationSeconds: 180, intensity: 'moderate' },
  transition: { durationSeconds: 120, intensity: 'recovery' },
};

/** Create a new Segment using the per-type smart defaults. */
export function createDefaultSegment(segmentType: SegmentType): Segment {
  const d = SEGMENT_DEFAULTS[segmentType];
  const openEnded = segmentType === 'strength' || segmentType === 'transition';
  return createSegment(segmentType, {
    target: openEnded
      ? { type: 'manual' }
      : { type: 'time', durationSeconds: d.durationSeconds },
    intensity: d.intensity,
    effort: intensityToEffort(d.intensity),
  });
}

/** Create a new RepeatGroup with default run + recovery. */
export function createRepeatGroup(
  repetitions = 4,
  overrides?: Partial<Omit<RepeatGroup, 'id' | 'blockType'>>,
): RepeatGroup {
  return {
    id: generateId(),
    blockType: 'repeat',
    repetitions,
    blocks: [
      createSegment('run', { intensity: 'hard', target: { type: 'time', durationSeconds: 180 } }),
      createSegment('recovery', { target: { type: 'time', durationSeconds: 120 } }),
    ],
    ...overrides,
  };
}
