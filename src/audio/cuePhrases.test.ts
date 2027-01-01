import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { intervalStartCue, missingPaceAnnouncement } from './cuePhrases';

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
});
