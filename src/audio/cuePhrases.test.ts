import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { missingPaceAnnouncement } from './cuePhrases';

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
