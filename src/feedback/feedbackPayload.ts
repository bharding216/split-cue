/**
 * Shared feedback payload rules for the in-app sheet and tests.
 *
 * Older app versions send a required category + message.
 * Newer versions send optional sentiment independently of classification.
 */

import { isValidEmailAddress } from './emailValidation';

export const FEEDBACK_CATEGORIES = ['bug', 'idea', 'other'] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_SENTIMENTS = ['frustrated', 'meh', 'okay', 'happy', 'love'] as const;
export type FeedbackSentiment = (typeof FEEDBACK_SENTIMENTS)[number];

export const MAX_FEEDBACK_MESSAGE = 5000;
export const MAX_FEEDBACK_EMAIL = 254;

const LEGACY_MIN_MESSAGE_LENGTH = 10;
const LEGACY_MIN_WORD_COUNT = 2;

export interface FeedbackSubmissionInput {
  category?: unknown;
  sentiment?: unknown;
  message?: unknown;
  email?: unknown;
  open_to_followup?: unknown;
}

export interface ParsedFeedbackSubmission {
  category: FeedbackCategory | null;
  sentiment: FeedbackSentiment | null;
  message: string | null;
  email: string | null;
  openToFollowup: boolean;
  legacy: boolean;
}

export type ParseFeedbackResult =
  | { ok: true; value: ParsedFeedbackSubmission }
  | { ok: false; error: string; status: number };

export function isFeedbackCategory(value: unknown): value is FeedbackCategory {
  return typeof value === 'string' && (FEEDBACK_CATEGORIES as readonly string[]).includes(value);
}

export function isFeedbackSentiment(value: unknown): value is FeedbackSentiment {
  return typeof value === 'string' && (FEEDBACK_SENTIMENTS as readonly string[]).includes(value);
}

export function isValidFeedbackEmail(value: string): boolean {
  return isValidEmailAddress(value);
}

function optionalTrimmedString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function isLegacyPayload(body: FeedbackSubmissionInput): boolean {
  return body.sentiment === undefined && isFeedbackCategory(body.category);
}

/**
 * Validate a submit-feedback body.
 *
 * Legacy clients keep the original category, message, and quality-gate rules.
 * New clients may send sentiment, written feedback, or both, with no category.
 */
export function parseFeedbackSubmission(body: FeedbackSubmissionInput): ParseFeedbackResult {
  const legacy = isLegacyPayload(body);
  const openToFollowup = Boolean(body.open_to_followup);
  const email = optionalTrimmedString(body.email);
  const message = optionalTrimmedString(body.message);

  if (legacy) {
    const category = body.category as FeedbackCategory;
    if (!message || message.length > MAX_FEEDBACK_MESSAGE) {
      return { ok: false, error: 'Message is required (max 5000 chars)', status: 400 };
    }
    const words = message.split(/\s+/).filter((word) => word.length > 0);
    if (message.length < LEGACY_MIN_MESSAGE_LENGTH || words.length < LEGACY_MIN_WORD_COUNT) {
      return {
        ok: false,
        error: 'Please provide a bit more detail so we can help.',
        status: 400,
      };
    }
    if (email && email.length > MAX_FEEDBACK_EMAIL) {
      return { ok: false, error: 'Email is too long', status: 400 };
    }
    return {
      ok: true,
      value: {
        category,
        sentiment: null,
        message,
        email,
        openToFollowup,
        legacy: true,
      },
    };
  }

  if (body.category != null && body.category !== '' && !isFeedbackCategory(body.category)) {
    return { ok: false, error: 'Invalid category', status: 400 };
  }

  let sentiment: FeedbackSentiment | null = null;
  if (body.sentiment != null && body.sentiment !== '') {
    if (!isFeedbackSentiment(body.sentiment)) {
      return { ok: false, error: 'Invalid sentiment', status: 400 };
    }
    sentiment = body.sentiment;
  }

  if (message && message.length > MAX_FEEDBACK_MESSAGE) {
    return { ok: false, error: 'Message is too long (max 5000 chars)', status: 400 };
  }

  if (!sentiment && !message) {
    return { ok: false, error: 'Add a sentiment or a short note before sending.', status: 400 };
  }

  if (email && email.length > MAX_FEEDBACK_EMAIL) {
    return { ok: false, error: 'Email is too long', status: 400 };
  }

  // New clients validate follow-up email before sending. Older follow-up
  // payloads may omit email, so only reject an email that was actually sent.
  if (email && !isValidFeedbackEmail(email)) {
    return { ok: false, error: 'Enter a valid email so I can write back.', status: 400 };
  }

  return {
    ok: true,
    value: {
      category: isFeedbackCategory(body.category) ? body.category : null,
      sentiment,
      message,
      email,
      openToFollowup,
      legacy: false,
    },
  };
}

export const SENTIMENT_EMAIL_LABELS: Record<FeedbackSentiment, string> = {
  frustrated: '😤 Frustrated',
  meh: '😕 Meh',
  okay: '😐 It\'s okay',
  happy: '😊 Happy',
  love: '🤩 Love it',
};

export const CATEGORY_EMAIL_LABELS: Record<FeedbackCategory, string> = {
  bug: '🐛 Bug Report',
  idea: '💡 Feature Idea',
  other: '💬 Other Feedback',
};
