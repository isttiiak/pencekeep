-- ============================================================
-- 048_merge_categories.sql
-- Idempotent: safe to re-run.
--
-- 1) merge_categories(): moves every transaction and recurring rule from some
--    categories to another one and deletes the emptied categories, all in one
--    step. Until now the only way to tidy up was deleting, which leaves the
--    entries uncategorised. The kept category's budget stays as it is; budgets
--    of the merged ones go with them.
-- 2) Renames "Housing (general)" to "Housing". The app added "(general)" to
--    the first category of every new group. CHANGES EXISTING ROWS: only the
--    name of categories called exactly "<group> (general)", and not where the
--    group already has a category with the plain name.
--
-- Run this before deploying the app version that uses it. The previous
-- version keeps working after it.
-- Undo: DROP FUNCTION public.merge_categories(uuid[], uuid);
--       The renames and finished merges can't be undone by a script.
-- ============================================================

-- ── 1. Merge ─────────────────────────────────────────────────
-- Returns how many transactions moved. SECURITY INVOKER: RLS applies.
CREATE OR REPLACE FUNCTION public.merge_categories(p_from uuid[], p_into uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  v_from uuid[];
  v_type text;
  v_found integer;
  v_moved integer;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;

  SELECT array_agg(DISTINCT f) INTO v_from FROM unnest(p_from) f WHERE f IS NOT NULL;
  IF v_from IS NULL THEN RAISE EXCEPTION 'Choose at least one category to merge'; END IF;
  IF p_into = ANY(v_from) THEN RAISE EXCEPTION 'A category cannot be merged into itself'; END IF;

  -- Locked in id order, so two merges at once wait instead of deadlocking
  PERFORM 1 FROM public.categories
   WHERE user_id = uid AND (id = p_into OR id = ANY(v_from)) ORDER BY id FOR UPDATE;

  SELECT type INTO v_type FROM public.categories WHERE id = p_into AND user_id = uid AND event_id IS NULL;
  IF v_type IS NULL THEN RAISE EXCEPTION 'The category to keep no longer exists'; END IF;

  SELECT count(*) INTO v_found FROM public.categories
   WHERE id = ANY(v_from) AND user_id = uid AND event_id IS NULL AND type = v_type;
  IF v_found <> cardinality(v_from) THEN
    RAISE EXCEPTION 'Only your own main categories of the same type can be merged';
  END IF;

  UPDATE public.transactions SET category_id = p_into WHERE user_id = uid AND category_id = ANY(v_from);
  GET DIAGNOSTICS v_moved = ROW_COUNT;
  UPDATE public.recurring_rules SET category_id = p_into WHERE user_id = uid AND category_id = ANY(v_from);
  DELETE FROM public.categories WHERE user_id = uid AND id = ANY(v_from);

  RETURN v_moved;
END;
$$;
REVOKE ALL ON FUNCTION public.merge_categories(uuid[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_categories(uuid[], uuid) TO authenticated;

-- ── 2. Plain names ───────────────────────────────────────────
UPDATE public.categories c
   SET name = c.main_group
 WHERE c.name = c.main_group || ' (general)'
   AND c.event_id IS NULL
   AND NOT EXISTS (
     SELECT 1 FROM public.categories o
      WHERE o.user_id = c.user_id AND o.event_id IS NULL
        AND o.main_group = c.main_group AND lower(o.name) = lower(c.main_group)
   );

NOTIFY pgrst, 'reload schema';
