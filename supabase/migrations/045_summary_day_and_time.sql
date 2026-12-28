-- ============================================================
-- 045_summary_day_and_time.sql
-- Idempotent: safe to re-run. Changes no entries.
--
-- People choose when their summary emails arrive:
--   1. profiles.summary_week_end: the last day of their week, 0 = Sunday to
--      6 = Saturday. The weekly email goes out on it. NULL = the usual day for
--      their time zone (defaultWeekEnd() in the app and the Edge Function).
--   2. profiles.summary_time: the time for every summary email, in the user's
--      own time zone.
--   3. The email job runs every 15 minutes in place of once a day, because
--      "21:29" comes at a different moment in each time zone. The minutes match
--      the :29 times the app offers, also for zones 30 or 45 minutes off.
--
-- Deploy the updated notifications function right after running this. The older
-- function keeps working in between: the log stops repeats.
-- Undo: deploy the older function, then run
--   select cron.schedule('summary-emails', '10 3 * * *',
--     'select private.send_notification_job(''summaries'')');
--   The two columns can stay; the older function and app ignore them.
-- ============================================================

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS summary_week_end smallint
  CHECK (summary_week_end BETWEEN 0 AND 6);
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS summary_time time NOT NULL DEFAULT '21:29';

-- Only changes a job that exists, so skipping 005 still means no email jobs.
DO $$
BEGIN
  IF to_regclass('cron.job') IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'summary-emails') THEN
    PERFORM cron.schedule('summary-emails', '14,29,44,59 * * * *', 'select private.send_notification_job(''summaries'')');
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
