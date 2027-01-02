-- ============================================================
-- 047_better_default_categories.sql
-- Idempotent: safe to re-run. Changes no existing rows.
--
-- The starting categories for NEW accounts. The Bangladesh list had no
-- groceries, rent or electricity, so everyday entries ended up in "Others",
-- and it had places for things most people rarely log (Dry Food, Chicken,
-- Fragrance, Laundry). Now it has 26 expense categories that cover everyday
-- spending without overlapping. The global list only gains Household and
-- Travel.
--
-- Existing accounts are left alone. They can add what they miss in Settings,
-- Data Preferences, "Suggested categories", and merge what they don't need.
--
-- Keep the first list the same as DEFAULT_CATEGORIES in src/lib/constants.ts.
--
-- The app works the same before and after this runs.
-- Undo: run the CREATE FUNCTION statements from 015 and 016 again.
-- ============================================================

-- Bangladesh
CREATE OR REPLACE FUNCTION private.seed_default_categories(p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.categories (user_id, name, main_group, type, is_default) VALUES
    (p_user_id, 'Food',                     'Food',           'Expense', true),
    (p_user_id, 'Groceries',                'Food',           'Expense', true),
    (p_user_id, 'Restaurants',              'Food',           'Expense', true),
    (p_user_id, 'Snacks',                   'Food',           'Expense', true),
    (p_user_id, 'Fruits',                   'Food',           'Expense', true),
    (p_user_id, 'Coffee',                   'Food',           'Expense', true),
    (p_user_id, 'Rickshaw Fare',            'Transport',      'Expense', true),
    (p_user_id, 'Bus Fare',                 'Transport',      'Expense', true),
    (p_user_id, 'Uber/Pathao',              'Transport',      'Expense', true),
    (p_user_id, 'Other Transport',          'Transport',      'Expense', true),
    (p_user_id, 'Rent',                     'Housing',        'Expense', true),
    (p_user_id, 'Household',                'Household',      'Expense', true),
    (p_user_id, 'Phone Bill',               'Utility',        'Expense', true),
    (p_user_id, 'Internet Bill',            'Utility',        'Expense', true),
    (p_user_id, 'Electricity, Gas & Water', 'Utility',        'Expense', true),
    (p_user_id, 'Medical',                  'Medical',        'Expense', true),
    (p_user_id, 'Personal Care',            'Personal Care',  'Expense', true),
    (p_user_id, 'Education',                'Education',      'Expense', true),
    (p_user_id, 'Entertainment',            'Entertainment',  'Expense', true),
    (p_user_id, 'Subscriptions',            'Subscriptions',  'Expense', true),
    (p_user_id, 'Shopping',                 'Shopping',       'Expense', true),
    (p_user_id, 'Gift',                     'Giving',         'Expense', true),
    (p_user_id, 'Donate',                   'Giving',         'Expense', true),
    (p_user_id, 'Family Support',           'Giving',         'Expense', true),
    (p_user_id, 'Others',                   'Others',         'Expense', true),
    (p_user_id, 'Cashout Charge',           'Others',         'Expense', true),
    (p_user_id, 'Salary',                   'Income',         'Income',  true),
    (p_user_id, 'Savings',                  'Income',         'Income',  true),
    (p_user_id, 'Business',                 'Income',         'Income',  true),
    (p_user_id, 'Gift Received',            'Income',         'Income',  true)
  ON CONFLICT DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION private.seed_default_categories(uuid) FROM PUBLIC, anon;

-- Everywhere else
CREATE OR REPLACE FUNCTION private.seed_global_categories(p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.categories (user_id, name, main_group, type, is_default) VALUES
    (p_user_id, 'Groceries',                'Food',           'Expense', true),
    (p_user_id, 'Restaurants',              'Food',           'Expense', true),
    (p_user_id, 'Coffee',                   'Food',           'Expense', true),
    (p_user_id, 'Rent',                     'Housing',        'Expense', true),
    (p_user_id, 'Electricity & Water',      'Utility',        'Expense', true),
    (p_user_id, 'Phone Bill',               'Utility',        'Expense', true),
    (p_user_id, 'Internet Bill',            'Utility',        'Expense', true),
    (p_user_id, 'Household',                'Household',      'Expense', true),
    (p_user_id, 'Public Transport',         'Transport',      'Expense', true),
    (p_user_id, 'Taxi / Rideshare',         'Transport',      'Expense', true),
    (p_user_id, 'Fuel',                     'Transport',      'Expense', true),
    (p_user_id, 'Travel',                   'Transport',      'Expense', true),
    (p_user_id, 'Medical',                  'Medical',        'Expense', true),
    (p_user_id, 'Education',                'Education',      'Expense', true),
    (p_user_id, 'Entertainment',            'Entertainment',  'Expense', true),
    (p_user_id, 'Subscriptions',            'Lifestyle',      'Expense', true),
    (p_user_id, 'Personal Care',            'Lifestyle',      'Expense', true),
    (p_user_id, 'Shopping',                 'Shopping',       'Expense', true),
    (p_user_id, 'Family Support',           'Giving',         'Expense', true),
    (p_user_id, 'Gift',                     'Giving',         'Expense', true),
    (p_user_id, 'Donate',                   'Giving',         'Expense', true),
    (p_user_id, 'Bank & Transfer Fees',     'Others',         'Expense', true),
    (p_user_id, 'Others',                   'Others',         'Expense', true),
    (p_user_id, 'Salary',                   'Income',         'Income',  true),
    (p_user_id, 'Scholarship',              'Income',         'Income',  true),
    (p_user_id, 'Family Support Received',  'Income',         'Income',  true),
    (p_user_id, 'Business',                 'Income',         'Income',  true),
    (p_user_id, 'Gift Received',            'Income',         'Income',  true)
  ON CONFLICT DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION private.seed_global_categories(uuid) FROM PUBLIC, anon;
