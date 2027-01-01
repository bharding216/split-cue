import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { enumerateWorkoutClips, intervalStartCue, missingPaceAnnouncement, warningCue } from './cuePhrases';
import { clipKey } from './clipKey';
import { DEFAULT_SETTINGS, type WorkoutDefinition } from '../workout/workoutTypes';
import { voiceGuidanceEnabled } from './audioCueMode';

describe('missingPaceAnnouncement', () => {
  it('announces acquiring GPS once before the first pace of a run', () => {
    assert.equal(
      missingPaceAnnouncement({
        hasHadPace: false,
        acquiringAnnounced: false,
        unavailableAnnounced: false,
      }),
      'acquiring',
    );
    assert.equal(
      missingPaceAnnouncement({
        hasHadPace: false,
        acquiringAnnounced: true,
        unavailableAnnounced: false,
      }),
      null,
    );
  });

  it('announces pace unavailable once after a lock is lost', () => {
    assert.equal(
      missingPaceAnnouncement({
        hasHadPace: true,
        acquiringAnnounced: true,
        unavailableAnnounced: false,
      }),
      'unavailable',
    );
    assert.equal(
      missingPaceAnnouncement({
        hasHadPace: true,
        acquiringAnnounced: true,
        unavailableAnnounced: true,
      }),
      null,
    );
  });
});

describe('intervalStartCue', () => {
  it('does not announce a zero-length open-ended transition as a duration', () => {
    const phrase = intervalStartCue({
      currentLabel: 'Transition',
      currentDuration: 0,
      currentPurpose: 'transition',
      nextActivity: 'running',
    });
    assert.equal(phrase?.text, "When you're ready, start your run.");
  });

  it('keeps existing running interval announcements', () => {
    const phrase = intervalStartCue({
      currentLabel: 'Run',
      currentDuration: 180,
      currentActivity: 'running',
    });
    assert.match(phrase?.text ?? '', /Starting Run for/);
  });

  it('speaks a custom exercise name without duplicating the activity label', () => {
    const phrase = intervalStartCue({
      currentLabel: 'Push-ups',
      currentCustomName: 'Push-ups',
      currentDuration: 45,
      currentActivity: 'strength',
    });
    assert.equal(phrase?.text, 'Push-ups. 45 seconds.');
    assert.doesNotMatch(phrase?.text ?? '', /Starting/);
    assert.doesNotMatch(phrase?.text ?? '', /Strength/);
  });

  it('announces an open-ended custom name without a zero duration', () => {
    const phrase = intervalStartCue({
      currentLabel: 'Plank',
      currentCustomName: 'Plank',
      currentDuration: 0,
    });
    assert.equal(phrase?.text, 'Begin plank.');
  });

  it('announces the round only at the start of a named circuit', () => {
    const first = intervalStartCue({
      currentLabel: 'Push-ups',
      currentCustomName: 'Push-ups',
      currentDuration: 45,
      isFirstInSet: true,
      setNumber: 1,
      totalSets: 3,
      blockHasCustomNames: true,
    });
    const later = intervalStartCue({
      currentLabel: 'Squats',
      currentCustomName: 'Squats',
      currentDuration: 45,
      isFirstInSet: false,
      setNumber: 1,
      totalSets: 3,
      blockHasCustomNames: true,
    });
    assert.match(first?.text ?? '', /Round 1 of 3/);
    assert.doesNotMatch(later?.text ?? '', /Round/);
  });
});

describe('circuit upcoming cues', () => {
  it('announces the upcoming custom exercise during rest', () => {
    const phrase = intervalStartCue({
      currentLabel: 'Rest',
      currentDuration: 15,
      currentPurpose: 'rest',
      nextLabel: 'Squats',
      nextCustomName: 'Squats',
      nextDuration: 45,
      blockHasCustomNames: true,
    });
    assert.match(phrase?.text ?? '', /Up next, squats/);
  });

  it('does not repeat the upcoming exercise on a short rest warning', () => {
    const phrase = warningCue({
      currentLabel: 'Rest',
      currentDuration: 15,
      currentPurpose: 'rest',
      nextLabel: 'Squats',
      nextCustomName: 'Squats',
      nextDuration: 45,
      warningSeconds: 10,
    });
    assert.equal(phrase?.text, '10 seconds.');
  });

  it('announces the final round without repeating the round on later exercises', () => {
    const phrase = intervalStartCue({
      currentLabel: 'Push-ups',
      currentCustomName: 'Push-ups',
      currentDuration: 45,
      isFirstInSet: true,
      setNumber: 3,
      totalSets: 3,
      blockHasCustomNames: true,
    });
    assert.match(phrase?.text ?? '', /Final round/);
  });

  it('keeps custom names out of silent and beep-only voice guidance', () => {
    assert.equal(voiceGuidanceEnabled('silent'), false);
    assert.equal(voiceGuidanceEnabled('beeps'), false);
    assert.equal(voiceGuidanceEnabled('voice'), true);
  });
});

describe('custom name audio cache identity', () => {
  function named(name: string): WorkoutDefinition {
    return {
      id: 'c',
      name: 'Circuit',
      createdAt: 1,
      updatedAt: 1,
      blocks: [{
        id: 's',
        blockType: 'segment',
        segmentType: 'strength',
        customName: name,
        target: { type: 'time', durationSeconds: 45 },
      }],
    };
  }

  it('changes prepared clips when a custom name changes', () => {
    const pushUps = enumerateWorkoutClips(named('Push-ups'), DEFAULT_SETTINGS).map(clipKey);
    const squats = enumerateWorkoutClips(named('Squats'), DEFAULT_SETTINGS).map(clipKey);
    assert.equal(pushUps.some((key) => key.includes('Push-ups')), true);
    assert.equal(squats.some((key) => key.includes('Squats')), true);
    assert.equal(squats.some((key) => key.includes('Push-ups')), false);
  });

  it('falls back to the default announcement when a custom name is missing', () => {
    const phrase = intervalStartCue({
      currentLabel: 'Strength',
      currentDuration: 45,
      currentActivity: 'strength',
    });
    assert.match(phrase?.text ?? '', /Starting Strength for/);
  });
});
