-- ============================================================
-- 052_zakat_settings.sql
-- Idempotent: safe to re-run. Touches no existing table or row.
--
-- zakat_settings: one row per user who saves the Zakat calculator, holding
-- the values they chose (metal prices, minimum amount, rate, what to count)
-- as JSON. The app checks the contents when it reads them (lib/zakat.ts).
-- It is private: only the user can read it, and nothing else uses it.
--
-- Run this before deploying the app version that uses it. Until it has run,
-- the calculator works but can't save.
-- Undo: DROP TABLE public.zakat_settings;
-- ============================================================

CREATE TABLE IF NOT EXISTS public.zakat_settings (
  user_id     uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  settings    jsonb NOT NULL CHECK (jsonb_typeof(settings) = 'object' AND octet_length(settings::text) <= 100000),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.zakat_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "zakat_settings_own_data" ON public.zakat_settings;
CREATE POLICY "zakat_settings_own_data" ON public.zakat_settings
  FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

REVOKE ALL ON public.zakat_settings FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.zakat_settings TO authenticated;

NOTIFY pgrst, 'reload schema';
