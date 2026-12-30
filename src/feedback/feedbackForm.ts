/**
 * Pure feedback-sheet state helpers. Kept free of React Native so Node tests
 * can cover initial state, sentiment, prompts, validation, and submission.
 */

import {
  isValidFeedbackEmail,
  type FeedbackSentiment,
} from './feedbackPayload';

export type { FeedbackSentiment };

export interface SentimentOption {
  value: FeedbackSentiment;
  emoji: string;
  label: string;
}

export const SENTIMENT_OPTIONS: SentimentOption[] = [
  { value: 'frustrated', emoji: '😤', label: 'Frustrated' },
  { value: 'meh', emoji: '😕', label: 'Meh' },
  { value: 'okay', emoji: '😐', label: 'It\'s okay' },
  { value: 'happy', emoji: '😊', label: 'Happy' },
  { value: 'love', emoji: '🤩', label: 'Love it' },
];

export const FEEDBACK_PLACEHOLDER =
  'Tell me anything. Bugs, ideas, little annoyances... I\'m all ears.';

export const FOLLOW_UP_EMAIL_REQUIRED = 'Enter your email so I can write back.';
export const FOLLOW_UP_EMAIL_INVALID = 'Enter a valid email so I can write back.';

const PROMPTS: Record<FeedbackSentiment, string> = {
  frustrated: 'What\'s getting in your way?',
  meh: 'What could be better?',
  okay: 'What\'s missing?',
  happy: 'What\'s working well?',
  love: 'What are you loving?',
};

export interface FeedbackFormState {
  sentiment: FeedbackSentiment | null;
  message: string;
  followUp: boolean;
  email: string;
  submitting: boolean;
  submitted: boolean;
}

export function createInitialFeedbackForm(authenticatedEmail?: string | null): FeedbackFormState {
  return {
    sentiment: null,
    message: '',
    followUp: false,
    email: authenticatedEmail?.trim() ?? '',
    submitting: false,
    submitted: false,
  };
}

export function feedbackPrompt(sentiment: FeedbackSentiment | null): string {
  return sentiment ? PROMPTS[sentiment] : 'What\'s on your mind?';
}

/** Select a sentiment, or deselect it when the same option is tapped again. */
export function toggleSentiment(
  state: FeedbackFormState,
  sentiment: FeedbackSentiment,
): FeedbackFormState {
  return {
    ...state,
    sentiment: state.sentiment === sentiment ? null : sentiment,
  };
}

export function setFeedbackMessage(state: FeedbackFormState, message: string): FeedbackFormState {
  return { ...state, message };
}

export function setFollowUp(state: FeedbackFormState, followUp: boolean): FeedbackFormState {
  return { ...state, followUp };
}

export function setFeedbackEmail(state: FeedbackFormState, email: string): FeedbackFormState {
  return { ...state, email };
}

export function hasWrittenFeedback(message: string): boolean {
  return message.trim().length > 0;
}

export function followUpEmailError(state: FeedbackFormState): string | null {
  if (!state.followUp) return null;
  const email = state.email.trim();
  if (!email) return FOLLOW_UP_EMAIL_REQUIRED;
  if (!isValidFeedbackEmail(email)) return FOLLOW_UP_EMAIL_INVALID;
  return null;
}

export function canSubmitFeedback(state: FeedbackFormState): boolean {
  if (state.submitting || state.submitted) return false;
  if (!state.sentiment && !hasWrittenFeedback(state.message)) return false;
  return followUpEmailError(state) == null;
}

export function beginFeedbackSubmit(state: FeedbackFormState): FeedbackFormState | null {
  if (!canSubmitFeedback(state)) return null;
  return { ...state, submitting: true };
}

export function finishFeedbackSubmitSuccess(state: FeedbackFormState): FeedbackFormState {
  return { ...state, submitting: false, submitted: true };
}

export function finishFeedbackSubmitFailure(state: FeedbackFormState): FeedbackFormState {
  return { ...state, submitting: false, submitted: false };
}

export function buildFeedbackSubmitBody(
  state: FeedbackFormState,
  extras: {
    appVersion: string | null;
    platform: string | null;
    osVersion: string | null;
    deviceModel: string | null;
    screen: string | null;
  },
): Record<string, unknown> {
  const message = state.message.trim();
  return {
    sentiment: state.sentiment,
    message: message || null,
    email: state.followUp && state.email.trim() ? state.email.trim() : null,
    open_to_followup: state.followUp,
    app_version: extras.appVersion,
    platform: extras.platform,
    os_version: extras.osVersion,
    device_model: extras.deviceModel,
    screen: extras.screen,
  };
}

/** Product analytics metadata — never includes feedback text or email. */
export function feedbackAnalyticsMetadata(
  state: Pick<FeedbackFormState, 'sentiment' | 'message' | 'followUp'>,
  extra?: Record<string, unknown>,
): Record<string, unknown> {
  return {
    sentiment: state.sentiment,
    has_message: hasWrittenFeedback(state.message),
    open_to_followup: state.followUp,
    ...extra,
  };
}
