-- Add purchase_type column to distinguish recurring subscriptions from
-- one-time lifetime purchases. Defaults to 'subscription' so existing
-- rows are correct without a backfill.

alter table public.subscriptions
  add column if not exists purchase_type text not null default 'subscription'
    check (purchase_type in ('subscription', 'lifetime'));
