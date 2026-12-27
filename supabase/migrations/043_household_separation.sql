-- ============================================================
-- 043_household_separation.sql
-- Idempotent: safe to re-run. Changes no rows, tables or policies.
--
-- Household money no longer enters personal expenses. The app stops copying it
-- and no longer counts copies made earlier (transactions with a
-- shared_expense_id or settlement_id).
--
-- 1) get_my_household_shares(): the signed-in user's own share of every shared
--    expense. The row policies hide a household once someone leaves it, which
--    would remove what they really spent from their past months.
-- 2) email_summary_stats(): as in 039, but without those copies, so the summary
--    emails agree with the app.
--
-- Run this before deploying the app version that needs it, and deploy the
-- notifications function too: budget alerts skip the copies there. The previous
-- app version keeps working after it.
-- Undo: DROP FUNCTION public.get_my_household_shares();
--       then run email_summary_stats() from 039 again.
-- ============================================================

-- ── 1. The user's own shares ─────────────────────────────────
-- No other member, amount or total is returned, and the description is left out
-- once the caller is no longer in the household (as in get_my_household_cash).
CREATE OR REPLACE FUNCTION public.get_my_household_shares()
RETURNS TABLE (
  expense_id     uuid,
  household_id   uuid,
  household_name text,
  currency       text,
  expense_date   date,
  description    text,
  category       text,
  share          numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.id, h.id, h.name, h.currency, e.expense_date,
         CASE WHEN bool_or(m.status = 'active') THEN e.description END,
         e.category, sum(s.share)
    FROM public.household_members m
    JOIN public.shared_expense_splits s ON s.member_id = m.id
    JOIN public.shared_expenses e ON e.id = s.expense_id
    JOIN public.households h ON h.id = e.household_id
   WHERE auth.uid() IS NOT NULL
     AND m.user_id = auth.uid()
     AND s.share > 0
   GROUP BY e.id, h.id;
$$;

REVOKE ALL ON FUNCTION public.get_my_household_shares() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_household_shares() TO authenticated;

-- ── 2. Summary emails ────────────────────────────────────────
-- "regular" leaves out spending that belongs to an event
CREATE OR REPLACE FUNCTION public.email_summary_stats(p_user_id uuid, p_from date, p_to date)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH t AS (
    SELECT x.txn_date, x.type, x.amount, x.event_id, x.category_id, coalesce(c.name, 'Uncategorized') AS category
      FROM public.transactions x
      LEFT JOIN public.categories c ON c.id = x.category_id
     WHERE x.user_id = p_user_id AND x.txn_date BETWEEN p_from AND p_to
       AND x.shared_expense_id IS NULL AND x.settlement_id IS NULL
  )
  SELECT jsonb_build_object(
    'entries',         (SELECT count(*) FROM t),
    'expense_entries', (SELECT count(*) FROM t WHERE type = 'Expense'),
    'spend_days',      (SELECT count(DISTINCT txn_date) FROM t WHERE type = 'Expense'),
    'income',          (SELECT coalesce(sum(amount), 0) FROM t WHERE type = 'Income'),
    'spent',           (SELECT coalesce(sum(amount), 0) FROM t WHERE type = 'Expense'),
    'regular',         (SELECT coalesce(sum(amount), 0) FROM t WHERE type = 'Expense' AND event_id IS NULL),
    'first_entry',     (SELECT min(txn_date) FROM public.transactions WHERE user_id = p_user_id
                          AND shared_expense_id IS NULL AND settlement_id IS NULL),
    'categories', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', g.category_id, 'name', g.category, 'spent', g.spent, 'regular', g.regular)
                       ORDER BY g.regular DESC, g.category)
        FROM (SELECT category_id, category, sum(amount) AS spent,
                     coalesce(sum(amount) FILTER (WHERE event_id IS NULL), 0) AS regular
                FROM t WHERE type = 'Expense' GROUP BY 1, 2) g
    ), '[]'::jsonb),
    'top_day', (
      SELECT jsonb_build_object('date', txn_date, 'amount', sum(amount)) FROM t
       WHERE type = 'Expense' AND event_id IS NULL
       GROUP BY txn_date ORDER BY sum(amount) DESC, txn_date LIMIT 1
    ),
    'largest', (
      SELECT jsonb_build_object('category', category, 'amount', amount) FROM t
       WHERE type = 'Expense' AND event_id IS NULL
       ORDER BY amount DESC, txn_date LIMIT 1
    ),
    'months', coalesce((
      SELECT jsonb_agg(jsonb_build_object('month', g.m, 'spent', g.spent) ORDER BY g.m)
        FROM (SELECT to_char(txn_date, 'YYYY-MM') AS m,
                     coalesce(sum(amount) FILTER (WHERE type = 'Expense'), 0) AS spent
                FROM t GROUP BY 1) g
    ), '[]'::jsonb)
  );
$$;

-- Takes a user id, so no signed-in user may ever call it
REVOKE ALL ON FUNCTION public.email_summary_stats(uuid, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.email_summary_stats(uuid, date, date) TO service_role;

NOTIFY pgrst, 'reload schema';
