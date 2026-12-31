import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, type WorkoutDefinition } from '../workout/workoutTypes';
import {
  CHECKING_CAPABILITIES,
  type DeviceCapabilities,
} from './types';
import {
  distanceSourceReady,
  evaluateWorkoutReadiness,
  settingsLocationStatus,
  unacknowledgedIssues,
} from './evaluateWorkoutReadiness';

function easyRun(): WorkoutDefinition {
  return {
    id: 'easy',
    name: 'Easy 45',
    category: 'easy',
    createdAt: 1,
    updatedAt: 1,
    blocks: [
      {
        id: 'run',
        blockType: 'segment',
        segmentType: 'run',
        intensity: 'easy',
        target: { type: 'time', durationSeconds: 45 * 60 },
      },
    ],
  };
}

function intervals(): WorkoutDefinition {
  return {
    id: 'ints',
    name: '6 × 800m',
    category: 'intervals',
    createdAt: 1,
    updatedAt: 1,
    blocks: [
      {
        id: 'rep',
        blockType: 'repeat',
        repetitions: 6,
        blocks: [
          {
            id: 'work',
            blockType: 'segment',
            segmentType: 'run',
            target: { type: 'distance', distanceMeters: 800 },
          },
        ],
      },
    ],
  };
}

function indoorRide(): WorkoutDefinition {
  return {
    id: 'ride',
    name: 'Indoor ride',
    activityType: 'indoor_cycling',
    createdAt: 1,
    updatedAt: 1,
    blocks: [
      {
        id: 'ride',
        blockType: 'segment',
        segmentType: 'run',
        target: { type: 'manual' },
      },
    ],
  };
}

function grantedIos(overrides: Partial<DeviceCapabilities> = {}): DeviceCapabilities {
  return {
    status: 'ready',
    location: {
      servicesEnabled: true,
      foreground: 'granted',
      background: 'granted',
      precise: 'full',
      canAskForeground: false,
      canAskBackground: false,
      lockedScreenTrackingSupported: true,
      requiresAlwaysForLockedScreen: true,
    },
    bluetooth: { status: 'ready' },
    heartRate: { paired: true, connection: 'connected', bpm: 142, noReadings: false },
    notifications: { granted: true, canAskAgain: false },
    ...overrides,
  };
}

function grantedAndroid(): DeviceCapabilities {
  const caps = grantedIos();
  return {
    ...caps,
    location: {
      ...caps.location,
      background: 'notApplicable',
      requiresAlwaysForLockedScreen: false,
      lockedScreenTrackingSupported: true,
    },
  };
}

describe('evaluateWorkoutReadiness', () => {
  it('is ready when GPS is enabled and required permissions are granted', () => {
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      capabilities: grantedIos(),
    });
    assert.equal(result.status, 'ready');
    assert.equal(result.canStart, true);
    assert.equal(result.issues.length, 0);
  });

  it('does not treat a checking snapshot as success', () => {
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      capabilities: CHECKING_CAPABILITIES,
    });
    assert.equal(result.status, 'checking');
    assert.equal(result.canStart, false);
  });

  it('warns when GPS is enabled and foreground permission is denied on a timed run', () => {
    const capabilities = grantedIos();
    capabilities.location.foreground = 'denied';
    capabilities.location.background = 'denied';
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      capabilities,
    });
    assert.equal(result.status, 'warning');
    assert.equal(result.canStart, true);
    assert.equal(result.issues[0]?.id, 'location.foreground_denied');
    assert.equal(result.issues.some((issue) => issue.id === 'location.locked_screen'), false);
    assert.equal(result.issues.some((issue) => issue.id === 'location.precise_off'), false);
  });

  it('warns when GPS is enabled and locked-screen tracking is unavailable', () => {
    const capabilities = grantedIos();
    capabilities.location.background = 'denied';
    capabilities.location.canAskBackground = true;
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      capabilities,
    });
    assert.equal(result.issues[0]?.id, 'location.locked_screen');
    assert.equal(result.issues[0]?.severity, 'warning');
    assert.match(result.issues[0]?.description ?? '', /lock your screen/i);
  });

  it('warns when precise location is disabled', () => {
    const capabilities = grantedIos();
    capabilities.location.precise = 'reduced';
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      capabilities,
    });
    assert.equal(result.issues[0]?.id, 'location.precise_off');
  });

  it('warns when device-wide location services are disabled', () => {
    const capabilities = grantedIos();
    capabilities.location.servicesEnabled = false;
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      capabilities,
    });
    assert.equal(result.issues[0]?.id, 'location.services_off');
  });

  it('does not warn about GPS when tracking is intentionally off for a timed run', () => {
    const capabilities = grantedIos();
    capabilities.location.foreground = 'denied';
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: { ...DEFAULT_SETTINGS, paceTrackingEnabled: false, progressCueBasis: 'time' },
      capabilities,
    });
    assert.equal(result.issues.some((issue) => issue.category === 'location'), false);
  });

  it('does not generate GPS warnings for an indoor bike workout', () => {
    const capabilities = grantedIos();
    capabilities.location.foreground = 'denied';
    const result = evaluateWorkoutReadiness({
      workout: indoorRide(),
      settings: DEFAULT_SETTINGS,
      capabilities,
    });
    assert.equal(result.issues.some((issue) => issue.category === 'location'), false);
  });

  it('blocks a distance-based workout without a distance source', () => {
    const capabilities = grantedIos();
    capabilities.location.foreground = 'blocked';
    const result = evaluateWorkoutReadiness({
      workout: intervals(),
      settings: DEFAULT_SETTINGS,
      capabilities,
    });
    assert.equal(result.status, 'blocked');
    assert.equal(result.canStart, false);
    assert.equal(result.issues[0]?.severity, 'blocking');
  });

  it('allows a distance-based workout when an alternative distance source exists', () => {
    const capabilities = grantedIos();
    capabilities.location.foreground = 'denied';
    const result = evaluateWorkoutReadiness({
      workout: intervals(),
      settings: { ...DEFAULT_SETTINGS, paceTrackingEnabled: false },
      capabilities,
      alternativeDistanceSourceAvailable: true,
    });
    assert.equal(result.canStart, true);
    assert.equal(distanceSourceReady({
      workout: intervals(),
      settings: { ...DEFAULT_SETTINGS, paceTrackingEnabled: false },
      capabilities,
      alternativeDistanceSourceAvailable: true,
    }), true);
  });

  it('warns when an optional heart rate monitor is disconnected', () => {
    const capabilities = grantedIos();
    capabilities.heartRate = { paired: true, connection: 'lost', bpm: null, noReadings: false };
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      capabilities,
    });
    assert.equal(result.issues[0]?.id, 'heartRate.disconnected');
    assert.equal(result.canStart, true);
  });

  it('warns when heart rate guidance is configured without a source', () => {
    const capabilities = grantedIos();
    capabilities.heartRate = { paired: false, connection: 'off', bpm: null, noReadings: false };
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: { ...DEFAULT_SETTINGS, hrAnnounceEnabled: true },
      capabilities,
    });
    assert.equal(result.issues.some((issue) => issue.id === 'heartRate.disconnected'), true);
    assert.equal(result.status, 'warning');
  });

  it('does not report a missing sensor while the monitor is connecting', () => {
    const capabilities = grantedIos();
    capabilities.heartRate = { paired: true, connection: 'connecting', bpm: null, noReadings: false };
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      capabilities,
    });
    assert.equal(result.issues.some((issue) => issue.category === 'heartRate'), false);
  });

  it('warns when Bluetooth is disabled and heart rate is relevant', () => {
    const capabilities = grantedIos();
    capabilities.bluetooth.status = 'off';
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      capabilities,
    });
    assert.equal(result.issues[0]?.id, 'bluetooth.off');
    assert.equal(result.issues.some((issue) => issue.id === 'heartRate.disconnected'), false);
  });

  it('does not warn about muted volume when the workout is intentionally silent', () => {
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: { ...DEFAULT_SETTINGS, audioCueMode: 'silent' },
      capabilities: grantedIos(),
    });
    assert.equal(result.issues.some((issue) => issue.category === 'audio'), false);
  });

  it('prioritizes blocking issues and suppresses dependent GPS warnings', () => {
    const capabilities = grantedIos();
    capabilities.location.foreground = 'denied';
    capabilities.location.precise = 'reduced';
    capabilities.location.background = 'denied';
    capabilities.heartRate = { paired: false, connection: 'off', bpm: null, noReadings: false };
    const result = evaluateWorkoutReadiness({
      workout: intervals(),
      settings: DEFAULT_SETTINGS,
      capabilities,
    });
    assert.equal(result.issues[0]?.severity, 'blocking');
    assert.equal(result.issues.filter((issue) => issue.category === 'location').length, 1);
    assert.equal(result.issues.some((issue) => issue.id === 'heartRate.disconnected'), true);
  });

  it('treats Android while-using access as enough for locked-screen tracking', () => {
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      capabilities: grantedAndroid(),
    });
    assert.equal(result.status, 'ready');
  });

  it('does not include notification issues on the workout evaluation', () => {
    const capabilities = grantedIos();
    capabilities.notifications.granted = false;
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      capabilities,
    });
    assert.equal(result.issues.some((issue) => issue.category === 'notifications'), false);
  });
});

describe('start anyway and settings status', () => {
  it('hides acknowledged warnings for the current start attempt', () => {
    const capabilities = grantedIos();
    capabilities.location.background = 'denied';
    const result = evaluateWorkoutReadiness({
      workout: easyRun(),
      settings: DEFAULT_SETTINGS,
      capabilities,
    });
    const remaining = unacknowledgedIssues(result.issues, new Set(['location.locked_screen']));
    assert.equal(remaining.length, 0);
  });

  it('keeps blocking issues even after warnings were acknowledged', () => {
    const capabilities = grantedIos();
    capabilities.location.foreground = 'denied';
    const result = evaluateWorkoutReadiness({
      workout: intervals(),
      settings: DEFAULT_SETTINGS,
      capabilities,
    });
    const remaining = unacknowledgedIssues(result.issues, new Set(['location.foreground_denied']));
    assert.equal(remaining[0]?.severity, 'blocking');
  });

  it('reports a healthy locked-screen GPS state for settings', () => {
    const status = settingsLocationStatus(grantedIos(), true);
    assert.equal(status.kind, 'healthy');
  });

  it('reports limited GPS tracking when Always access is missing', () => {
    const capabilities = grantedIos();
    capabilities.location.background = 'denied';
    const status = settingsLocationStatus(capabilities, true);
    assert.equal(status.kind, 'limited');
  });

  it('keeps GPS preference independent from denied permission', () => {
    const capabilities = grantedIos();
    capabilities.location.foreground = 'blocked';
    const status = settingsLocationStatus(capabilities, true);
    assert.equal(status.kind, 'unavailable');
  });
});
