-- ============================================================
-- 046_payment_lists_and_event_categories.sql
-- Idempotent: safe to re-run. Changes no existing rows.
--
-- 1) profiles.payment_wallets, profiles.payment_banks: the user's own wallet
--    and bank lists. Until now they were kept only in the browser, which
--    clears them on sign-out, so added ones disappeared and the defaults came
--    back. NULL = never changed, use the defaults for the user's currency.
--    The existing "profiles_own_data" policy covers both columns.
-- 2) A category name must be unique per event, not across all events. 007
--    made (user_id, name, main_group) unique before events existed, and every
--    event category has main_group 'Event', so "Food" could be added to only
--    one event. Main categories keep the same rule as before.
--
-- Run this before deploying the app version that uses it. The previous
-- version keeps working after it, and the new one keeps the lists on the
-- device until it has run.
-- Undo: ALTER TABLE public.profiles DROP COLUMN payment_wallets, DROP COLUMN payment_banks;
--       The old category rule can only come back while no two events share a
--       category name:
--       ALTER TABLE public.categories ADD CONSTRAINT categories_user_name_group_unique
--         UNIQUE (user_id, name, main_group);
--       DROP INDEX public.categories_main_name_uidx, public.categories_event_name_uidx;
-- ============================================================

-- ── 1. Payment lists ─────────────────────────────────────────
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS payment_wallets text[] CHECK (cardinality(payment_wallets) <= 200),
  ADD COLUMN IF NOT EXISTS payment_banks   text[] CHECK (cardinality(payment_banks) <= 200);

-- ── 2. Category names ────────────────────────────────────────
-- The new rules come first, so there is never a moment without one
CREATE UNIQUE INDEX IF NOT EXISTS categories_main_name_uidx
  ON public.categories (user_id, name, main_group) WHERE event_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS categories_event_name_uidx
  ON public.categories (user_id, event_id, name, main_group) WHERE event_id IS NOT NULL;

ALTER TABLE public.categories DROP CONSTRAINT IF EXISTS categories_user_name_group_unique;

NOTIFY pgrst, 'reload schema';
