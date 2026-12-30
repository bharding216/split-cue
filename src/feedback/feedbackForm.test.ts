import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  beginFeedbackSubmit,
  buildFeedbackSubmitBody,
  canSubmitFeedback,
  createInitialFeedbackForm,
  FEEDBACK_PLACEHOLDER,
  feedbackAnalyticsMetadata,
  feedbackPrompt,
  finishFeedbackSubmitFailure,
  finishFeedbackSubmitSuccess,
  followUpEmailError,
  FOLLOW_UP_EMAIL_INVALID,
  FOLLOW_UP_EMAIL_REQUIRED,
  setFeedbackEmail,
  setFeedbackMessage,
  setFollowUp,
  toggleSentiment,
} from './feedbackForm';
import { parseFeedbackSubmission } from './feedbackPayload';

const extras = {
  appVersion: '1.14.0',
  platform: 'ios',
  osVersion: '18.0',
  deviceModel: 'iPhone',
  screen: 'settings',
};

describe('feedback form initial state', () => {
  it('starts with no sentiment, empty message, and follow-up unchecked', () => {
    const state = createInitialFeedbackForm();
    assert.equal(state.sentiment, null);
    assert.equal(state.message, '');
    assert.equal(state.followUp, false);
    assert.equal(state.email, '');
    assert.equal(state.submitted, false);
    assert.equal(canSubmitFeedback(state), false);
    assert.equal(feedbackPrompt(state.sentiment), 'What\'s on your mind?');
  });

  it('prepopulates an authenticated email without enabling follow-up', () => {
    const state = createInitialFeedbackForm('runner@example.com');
    assert.equal(state.email, 'runner@example.com');
    assert.equal(state.followUp, false);
  });
});

describe('sentiment selection', () => {
  it('selects, changes, and deselects a sentiment', () => {
    let state = createInitialFeedbackForm();
    state = toggleSentiment(state, 'frustrated');
    assert.equal(state.sentiment, 'frustrated');

    state = toggleSentiment(state, 'love');
    assert.equal(state.sentiment, 'love');

    state = toggleSentiment(state, 'love');
    assert.equal(state.sentiment, null);
  });

  it('updates the prompt for each sentiment and keeps the placeholder', () => {
    assert.equal(feedbackPrompt(null), 'What\'s on your mind?');
    assert.equal(feedbackPrompt('frustrated'), 'What\'s getting in your way?');
    assert.equal(feedbackPrompt('meh'), 'What could be better?');
    assert.equal(feedbackPrompt('okay'), 'What\'s missing?');
    assert.equal(feedbackPrompt('happy'), 'What\'s working well?');
    assert.equal(feedbackPrompt('love'), 'What are you loving?');
    assert.equal(
      FEEDBACK_PLACEHOLDER,
      'Tell me anything. Bugs, ideas, little annoyances... I\'m all ears.',
    );
  });

  it('preserves entered feedback when sentiment changes', () => {
    let state = setFeedbackMessage(createInitialFeedbackForm(), 'The GPS jumped on the bridge.');
    state = toggleSentiment(state, 'meh');
    state = toggleSentiment(state, 'happy');
    state = toggleSentiment(state, 'happy');
    assert.equal(state.message, 'The GPS jumped on the bridge.');
    assert.equal(state.sentiment, null);
  });
});

describe('submission eligibility', () => {
  it('allows sentiment-only submissions', () => {
    const state = toggleSentiment(createInitialFeedbackForm(), 'okay');
    assert.equal(canSubmitFeedback(state), true);
    const body = buildFeedbackSubmitBody(state, extras);
    assert.equal(body.sentiment, 'okay');
    assert.equal(body.message, null);
    assert.equal(body.category, undefined);
  });

  it('allows text-only submissions', () => {
    const state = setFeedbackMessage(createInitialFeedbackForm(), 'Audio cues feel well timed.');
    assert.equal(canSubmitFeedback(state), true);
    const body = buildFeedbackSubmitBody(state, extras);
    assert.equal(body.sentiment, null);
    assert.equal(body.message, 'Audio cues feel well timed.');
  });

  it('rejects whitespace-only notes when no sentiment is selected', () => {
    const state = setFeedbackMessage(createInitialFeedbackForm(), '   ');
    assert.equal(canSubmitFeedback(state), false);
  });
});

describe('email opt-in and validation', () => {
  it('does not require email unless follow-up is selected', () => {
    const state = toggleSentiment(createInitialFeedbackForm(), 'happy');
    assert.equal(followUpEmailError(state), null);
    assert.equal(canSubmitFeedback(state), true);
  });

  it('requires a valid email when follow-up is requested', () => {
    let state = setFollowUp(toggleSentiment(createInitialFeedbackForm(), 'happy'), true);
    assert.equal(followUpEmailError(state), FOLLOW_UP_EMAIL_REQUIRED);
    assert.equal(canSubmitFeedback(state), false);

    state = setFeedbackEmail(state, 'not-an-email');
    assert.equal(followUpEmailError(state), FOLLOW_UP_EMAIL_INVALID);
    assert.equal(canSubmitFeedback(state), false);

    state = setFeedbackEmail(state, 'runner@example.com');
    assert.equal(followUpEmailError(state), null);
    assert.equal(canSubmitFeedback(state), true);

    const body = buildFeedbackSubmitBody(state, extras);
    assert.equal(body.email, 'runner@example.com');
    assert.equal(body.open_to_followup, true);
  });
});

describe('successful submission, confirmation, and retry', () => {
  it('prevents duplicate submits and shows confirmation after success', () => {
    let state = toggleSentiment(createInitialFeedbackForm(), 'love');
    const started = beginFeedbackSubmit(state);
    assert.ok(started);
    assert.equal(started.submitting, true);
    assert.equal(beginFeedbackSubmit(started), null);

    state = finishFeedbackSubmitSuccess(started);
    assert.equal(state.submitted, true);
    assert.equal(state.submitting, false);
    assert.equal(canSubmitFeedback(state), false);
  });

  it('returns to a retryable form after failure', () => {
    const started = beginFeedbackSubmit(
      setFeedbackMessage(createInitialFeedbackForm(), 'The pause button is hard to hit.'),
    );
    assert.ok(started);
    const failed = finishFeedbackSubmitFailure(started);
    assert.equal(failed.submitting, false);
    assert.equal(failed.submitted, false);
    assert.equal(failed.message, 'The pause button is hard to hit.');
    assert.equal(canSubmitFeedback(failed), true);
  });
});

describe('analytics metadata', () => {
  it('omits feedback text and email addresses', () => {
    const state = setFeedbackEmail(
      setFollowUp(
        setFeedbackMessage(toggleSentiment(createInitialFeedbackForm(), 'meh'), 'Too many taps.'),
        true,
      ),
      'runner@example.com',
    );
    const metadata = feedbackAnalyticsMetadata(state, { screen: 'settings' });
    assert.deepEqual(metadata, {
      sentiment: 'meh',
      has_message: true,
      open_to_followup: true,
      screen: 'settings',
    });
    assert.equal('message' in metadata, false);
    assert.equal('email' in metadata, false);
  });
});

describe('payload parsing and backward compatibility', () => {
  it('accepts legacy category and message submissions', () => {
    const parsed = parseFeedbackSubmission({
      category: 'bug',
      message: 'The map froze after the warmup.',
      open_to_followup: true,
      email: 'runner@example.com',
    });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.value.legacy, true);
    assert.equal(parsed.value.category, 'bug');
    assert.equal(parsed.value.sentiment, null);
    assert.equal(parsed.value.message, 'The map froze after the warmup.');
  });

  it('still applies the legacy quality gate', () => {
    const parsed = parseFeedbackSubmission({
      category: 'other',
      message: 'Hi',
    });
    assert.equal(parsed.ok, false);
  });

  it('accepts sentiment-only and text-only payloads from the new client', () => {
    const sentimentOnly = parseFeedbackSubmission({
      sentiment: 'frustrated',
      message: null,
      open_to_followup: false,
    });
    assert.equal(sentimentOnly.ok, true);
    if (sentimentOnly.ok) {
      assert.equal(sentimentOnly.value.legacy, false);
      assert.equal(sentimentOnly.value.category, null);
      assert.equal(sentimentOnly.value.message, null);
    }

    const textOnly = parseFeedbackSubmission({
      sentiment: null,
      message: 'Love the lock-screen controls.',
    });
    assert.equal(textOnly.ok, true);
    if (textOnly.ok) {
      assert.equal(textOnly.value.sentiment, null);
      assert.equal(textOnly.value.message, 'Love the lock-screen controls.');
    }
  });

  it('rejects empty new submissions and invalid sentiment', () => {
    assert.equal(parseFeedbackSubmission({ sentiment: null, message: '' }).ok, false);
    assert.equal(parseFeedbackSubmission({ sentiment: 'ecstatic', message: 'Hi there' }).ok, false);
  });

  it('rejects an invalid follow-up email on new submissions', () => {
    const parsed = parseFeedbackSubmission({
      sentiment: 'happy',
      open_to_followup: true,
      email: 'nope',
    });
    assert.equal(parsed.ok, false);
  });
});
