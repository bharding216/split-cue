-- Optional sentiment for the redesigned in-app feedback sheet.
-- Classification (category) and written message stay available for older
-- app versions; new submissions may omit both when a sentiment is present.

ALTER TABLE public.feedback
  ADD COLUMN IF NOT EXISTS sentiment text;

ALTER TABLE public.feedback
  ALTER COLUMN category DROP NOT NULL;

ALTER TABLE public.feedback
  ALTER COLUMN message DROP NOT NULL;

ALTER TABLE public.feedback
  DROP CONSTRAINT IF EXISTS feedback_category_check;

ALTER TABLE public.feedback
  ADD CONSTRAINT feedback_category_check
  CHECK (category IS NULL OR category IN ('bug', 'idea', 'other'));

ALTER TABLE public.feedback
  DROP CONSTRAINT IF EXISTS feedback_message_check;

ALTER TABLE public.feedback
  ADD CONSTRAINT feedback_message_check
  CHECK (
    message IS NULL
    OR char_length(message) BETWEEN 1 AND 5000
  );

ALTER TABLE public.feedback
  DROP CONSTRAINT IF EXISTS feedback_sentiment_check;

ALTER TABLE public.feedback
  ADD CONSTRAINT feedback_sentiment_check
  CHECK (
    sentiment IS NULL
    OR sentiment IN ('frustrated', 'meh', 'okay', 'happy', 'love')
  );

ALTER TABLE public.feedback
  DROP CONSTRAINT IF EXISTS feedback_has_content_check;

ALTER TABLE public.feedback
  ADD CONSTRAINT feedback_has_content_check
  CHECK (message IS NOT NULL OR sentiment IS NOT NULL);

COMMENT ON COLUMN public.feedback.sentiment IS
  'Optional runner sentiment, stored independently of feedback category.';

COMMENT ON COLUMN public.feedback.category IS
  'Optional legacy classification from older app versions (bug, idea, other).';
