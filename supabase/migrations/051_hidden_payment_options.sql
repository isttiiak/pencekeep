-- ============================================================
-- 051_hidden_payment_options.sql
-- Idempotent: safe to re-run. Changes no existing rows.
--
-- profiles.payment_hidden: wallets and banks the user has hidden. They stay in
-- their list in Data Preferences and can be shown again, but aren't offered
-- when adding an entry. NULL = nothing hidden. The existing
-- "profiles_own_data" policy covers the column.
--
-- Run this before deploying the app version that uses it. The previous
-- version keeps working after it, and the new one keeps hidden options on the
-- device until it has run.
-- Undo: ALTER TABLE public.profiles DROP COLUMN payment_hidden;
-- ============================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS payment_hidden text[] CHECK (cardinality(payment_hidden) <= 400);

NOTIFY pgrst, 'reload schema';
