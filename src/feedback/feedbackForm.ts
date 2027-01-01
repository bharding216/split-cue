/**
 * Pure feedback-sheet state helpers. Kept free of React Native so Node tests
 * can cover initial state, sentiment, prompts, validation, and submission.
 */

import {
  isValidFeedbackEmail,
  type FeedbackSentiment,
} from './feedbackPayload';
import { normalizeEmail, suggestEmailCorrection } from './emailValidation';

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

export const FOLLOW_UP_EMAIL_REQUIRED = 'Add your email so I can get back to you.';
export const FOLLOW_UP_EMAIL_INVALID = 'That email doesn\'t look quite right.';
export const FOLLOW_UP_EMAIL_SUGGESTION_ACCEPT = 'Use suggestion';
export const FOLLOW_UP_EMAIL_SUGGESTION_DISMISS = 'Keep mine';

export function followUpEmailSuggestionMessage(suggestedEmail: string): string {
  return `Did you mean ${suggestedEmail}?`;
}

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
  const email = normalizeEmail(state.email);
  if (!email) return FOLLOW_UP_EMAIL_REQUIRED;
  if (!isValidFeedbackEmail(email)) return FOLLOW_UP_EMAIL_INVALID;
  return null;
}

export function followUpEmailSuggestion(state: FeedbackFormState): string | null {
  if (!state.followUp) return null;
  if (followUpEmailError(state)) return null;
  return suggestEmailCorrection(state.email);
}

export function hasFeedbackContent(state: FeedbackFormState): boolean {
  return Boolean(state.sentiment) || hasWrittenFeedback(state.message);
}

/** The send button can be tapped so submit-time validation can run. */
export function canAttemptFeedbackSubmit(state: FeedbackFormState): boolean {
  if (state.submitting || state.submitted) return false;
  return hasFeedbackContent(state);
}

export function canSubmitFeedback(state: FeedbackFormState): boolean {
  if (!canAttemptFeedbackSubmit(state)) return false;
  return followUpEmailError(state) == null;
}

export interface FeedbackEmailUiState {
  blurred: boolean;
  submitAttempted: boolean;
  dismissedSuggestionFor: string | null;
}

export function createInitialFeedbackEmailUiState(): FeedbackEmailUiState {
  return {
    blurred: false,
    submitAttempted: false,
    dismissedSuggestionFor: null,
  };
}

export function shouldShowFollowUpEmailError(
  state: FeedbackFormState,
  ui: FeedbackEmailUiState,
): boolean {
  if (!state.followUp) return false;
  if (!ui.blurred && !ui.submitAttempted) return false;
  if (visibleFollowUpEmailSuggestion(state, ui)) return false;
  return followUpEmailError(state) != null;
}

export function visibleFollowUpEmailSuggestion(
  state: FeedbackFormState,
  ui: FeedbackEmailUiState,
): string | null {
  if (!state.followUp) return null;
  if (!ui.blurred && !ui.submitAttempted) return null;
  const suggestion = followUpEmailSuggestion(state);
  if (!suggestion) return null;
  if (ui.dismissedSuggestionFor === normalizeEmail(state.email)) return null;
  return suggestion;
}

export function dismissFollowUpEmailSuggestion(
  state: FeedbackFormState,
  ui: FeedbackEmailUiState,
): FeedbackEmailUiState {
  return {
    ...ui,
    dismissedSuggestionFor: normalizeEmail(state.email),
  };
}

export function acceptFollowUpEmailSuggestion(
  state: FeedbackFormState,
  ui: FeedbackEmailUiState,
  suggestion: string,
): { state: FeedbackFormState; ui: FeedbackEmailUiState } {
  return {
    state: setFeedbackEmail(state, suggestion),
    ui: {
      ...ui,
      dismissedSuggestionFor: null,
      blurred: true,
    },
  };
}

export function noteFollowUpEmailEdited(
  previousEmail: string,
  nextEmail: string,
  ui: FeedbackEmailUiState,
): FeedbackEmailUiState {
  const previous = normalizeEmail(previousEmail);
  const next = normalizeEmail(nextEmail);
  return {
    blurred: false,
    submitAttempted: ui.submitAttempted && previous === next,
    dismissedSuggestionFor:
      ui.dismissedSuggestionFor && ui.dismissedSuggestionFor === next
        ? ui.dismissedSuggestionFor
        : null,
  };
}

export type FeedbackSubmitPreparation =
  | { status: 'duplicate' }
  | { status: 'missing_content' }
  | { status: 'email_required'; error: string }
  | { status: 'email_invalid'; error: string }
  | { status: 'suggestion'; suggestion: string }
  | { status: 'ready'; state: FeedbackFormState };

export function prepareFeedbackSubmit(
  state: FeedbackFormState,
  ui: FeedbackEmailUiState,
  options?: { submittingLock?: boolean },
): FeedbackSubmitPreparation {
  if (options?.submittingLock || state.submitting || state.submitted) {
    return { status: 'duplicate' };
  }
  if (!hasFeedbackContent(state)) {
    return { status: 'missing_content' };
  }

  const emailError = followUpEmailError(state);
  if (emailError === FOLLOW_UP_EMAIL_REQUIRED) {
    return { status: 'email_required', error: emailError };
  }
  if (emailError === FOLLOW_UP_EMAIL_INVALID) {
    return { status: 'email_invalid', error: emailError };
  }

  const suggestion = visibleFollowUpEmailSuggestion(state, {
    ...ui,
    submitAttempted: true,
  });
  if (suggestion) {
    return { status: 'suggestion', suggestion };
  }

  return {
    status: 'ready',
    state: {
      ...state,
      email: state.followUp ? normalizeEmail(state.email) : state.email,
    },
  };
}

export function beginFeedbackSubmit(state: FeedbackFormState): FeedbackFormState | null {
  if (!canSubmitFeedback(state)) return null;
  return {
    ...state,
    email: state.followUp ? normalizeEmail(state.email) : state.email,
    submitting: true,
  };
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
    email: state.followUp && normalizeEmail(state.email) ? normalizeEmail(state.email) : null,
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
