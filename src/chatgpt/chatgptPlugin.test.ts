import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  CHATGPT_PLUGIN_URL,
  isNewlyVerifiedConnection,
} from './chatgptPlugin';

describe('CHATGPT_PLUGIN_URL', () => {
  it('points at the official SplitCue ChatGPT plugin', () => {
    assert.equal(
      CHATGPT_PLUGIN_URL,
      'https://chatgpt.com/plugins/plugin_asdk_app_6b255264a8cc819181372263e050b2a9',
    );
  });
});

describe('isNewlyVerifiedConnection', () => {
  it('does not treat the first status check as a new connection', () => {
    assert.equal(isNewlyVerifiedConnection(null, true), false);
    assert.equal(isNewlyVerifiedConnection(null, false), false);
  });

  it('tracks a connection only after a previously disconnected check', () => {
    assert.equal(isNewlyVerifiedConnection(false, true), true);
  });

  it('does not re-track an already connected account', () => {
    assert.equal(isNewlyVerifiedConnection(true, true), false);
    assert.equal(isNewlyVerifiedConnection(true, false), false);
    assert.equal(isNewlyVerifiedConnection(false, false), false);
  });
});
