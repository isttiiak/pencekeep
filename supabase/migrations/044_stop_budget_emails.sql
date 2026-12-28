-- ============================================================
-- 044_stop_budget_emails.sql
-- Idempotent: safe to re-run. Changes no rows, tables or policies.
--
-- Budget warnings are shown in the app now, so the daily email check stops. It
-- used up the email service's daily limit, and it came after the money was
-- spent. Weekly, monthly and year-end summaries are not affected.
--
-- profiles.notify_budget_alerts, budget_alert_log and event_budget_alert_log
-- stay, because app versions from before this one still read the setting. They
-- are no longer used.
--
-- Can be run before or after deploying the new app version and the updated
-- notifications function.
-- Undo: deploy the notifications function from v2.16.0, then run
--   select cron.schedule('budget-alerts-daily', '0 3 * * *',
--     'select private.send_notification_job(''budget'')');
-- ============================================================

DO $$
BEGIN
  IF to_regclass('cron.job') IS NULL THEN RETURN; END IF;
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'budget-alerts-daily';
END;
$$;
