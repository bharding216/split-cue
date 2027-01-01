import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  audioCueModeFromToggles,
  beepsEnabled,
  voiceGuidanceEnabled,
} from './audioCueMode';

describe('audioCueModeFromToggles', () => {
  it('maps independent beeps and voice switches onto the stored cue mode', () => {
    assert.equal(audioCueModeFromToggles(true, true), 'both');
    assert.equal(audioCueModeFromToggles(true, false), 'beeps');
    assert.equal(audioCueModeFromToggles(false, true), 'voice');
    assert.equal(audioCueModeFromToggles(false, false), 'silent');
  });

  it('reads beeps and voice back out of each stored cue mode', () => {
    assert.equal(beepsEnabled('both'), true);
    assert.equal(voiceGuidanceEnabled('both'), true);
    assert.equal(beepsEnabled('beeps'), true);
    assert.equal(voiceGuidanceEnabled('beeps'), false);
    assert.equal(beepsEnabled('voice'), false);
    assert.equal(voiceGuidanceEnabled('voice'), true);
    assert.equal(beepsEnabled('silent'), false);
    assert.equal(voiceGuidanceEnabled('silent'), false);
  });
});
