-- ============================================================
-- 050_country_presets.sql
-- Idempotent: safe to re-run. Changes no existing rows.
--
-- New accounts and households start with what people use where they live. The
-- country follows the currency, as it does in the app (src/lib/region.ts).
-- 1) Bangladesh: gains Travel, Freelance and Family Support Received, and
--    loses "Savings" as income, because savings goals do that now.
-- 2) Everywhere else: gains Snacks, Insurance and Freelance, plus a few
--    categories of the country itself, such as Council Tax in the UK.
-- 3) A new household gets payment methods for its currency. Until now every
--    household started with bKash, also in dollars.
--
-- Existing accounts and households keep what they have.
-- Keep the lists the same as src/lib/constants.ts and src/lib/region.ts; the
-- tests compare them.
--
-- The app works the same before and after this runs.
-- Undo: run the CREATE FUNCTION statements from 047, complete_onboarding()
--       from 016 and create_household() from 030 again, then
--       DROP FUNCTION private.seed_global_categories(uuid, text);
-- ============================================================

-- ── 1. Bangladesh ────────────────────────────────────────────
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
    (p_user_id, 'Travel',                   'Transport',      'Expense', true),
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
    (p_user_id, 'Freelance',                'Income',         'Income',  true),
    (p_user_id, 'Business',                 'Income',         'Income',  true),
    (p_user_id, 'Family Support Received',  'Income',         'Income',  true),
    (p_user_id, 'Gift Received',            'Income',         'Income',  true)
  ON CONFLICT DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION private.seed_default_categories(uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ── 2. Everywhere else ───────────────────────────────────────
CREATE OR REPLACE FUNCTION private.seed_global_categories(p_user_id uuid, p_currency text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.categories (user_id, name, main_group, type, is_default) VALUES
    (p_user_id, 'Groceries',                'Food',           'Expense', true),
    (p_user_id, 'Restaurants',              'Food',           'Expense', true),
    (p_user_id, 'Snacks',                   'Food',           'Expense', true),
    (p_user_id, 'Coffee',                   'Food',           'Expense', true),
    (p_user_id, 'Rent',                     'Housing',        'Expense', true),
    (p_user_id, 'Electricity, Gas & Water', 'Utility',        'Expense', true),
    (p_user_id, 'Phone Bill',               'Utility',        'Expense', true),
    (p_user_id, 'Internet Bill',            'Utility',        'Expense', true),
    (p_user_id, 'Household',                'Household',      'Expense', true),
    (p_user_id, 'Public Transport',         'Transport',      'Expense', true),
    (p_user_id, 'Taxi / Rideshare',         'Transport',      'Expense', true),
    (p_user_id, 'Fuel',                     'Transport',      'Expense', true),
    (p_user_id, 'Travel',                   'Transport',      'Expense', true),
    (p_user_id, 'Medical',                  'Medical',        'Expense', true),
    (p_user_id, 'Insurance',                'Insurance',      'Expense', true),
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
    (p_user_id, 'Freelance',                'Income',         'Income',  true),
    (p_user_id, 'Scholarship',              'Income',         'Income',  true),
    (p_user_id, 'Family Support Received',  'Income',         'Income',  true),
    (p_user_id, 'Business',                 'Income',         'Income',  true),
    (p_user_id, 'Gift Received',            'Income',         'Income',  true)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.categories (user_id, name, main_group, type, is_default)
  SELECT p_user_id, l.name, l.main_group, 'Expense', true
    FROM (VALUES
    (ARRAY['INR'], 'Auto Rickshaw', 'Transport'),
    (ARRAY['PKR'], 'Rickshaw Fare', 'Transport'),
    (ARRAY['INR', 'PKR'], 'House Help', 'Household'),
    (ARRAY['GBP'], 'Council Tax', 'Housing'),
    (ARRAY['USD', 'CAD', 'AUD', 'MYR', 'AED', 'SAR'], 'Car & Parking', 'Transport'),
    (ARRAY['AED', 'SAR'], 'Visa & Documents', 'Others')
    ) AS l(currencies, name, main_group)
   WHERE p_currency = ANY(l.currencies)
  ON CONFLICT DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION private.seed_global_categories(uuid, text) FROM PUBLIC, anon, authenticated, service_role;

-- As in 016, except that it passes the currency on
CREATE OR REPLACE FUNCTION public.complete_onboarding(p_currency text, p_timezone text, p_region text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF p_currency !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'Invalid currency'; END IF;
  IF char_length(coalesce(p_timezone, '')) NOT BETWEEN 1 AND 64 THEN RAISE EXCEPTION 'Invalid timezone'; END IF;

  -- Runs once per account. The guard is in the UPDATE itself, so two
  -- concurrent calls (the app can sign in twice in quick succession) can't
  -- both get past it: the second waits on the row lock, re-checks, and
  -- finds onboarded_at already set.
  UPDATE public.profiles
     SET currency = p_currency, timezone = p_timezone, onboarded_at = now()
   WHERE id = uid AND onboarded_at IS NULL;
  IF NOT FOUND THEN RETURN; END IF;

  IF p_region = 'global'
     AND NOT EXISTS (SELECT 1 FROM public.transactions    WHERE user_id = uid)
     AND NOT EXISTS (SELECT 1 FROM public.recurring_rules WHERE user_id = uid)
  THEN
    -- budget_limits on these rows cascade; there can't be any yet in practice
    DELETE FROM public.categories WHERE user_id = uid AND is_default;
    PERFORM private.seed_global_categories(uid, p_currency);
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.complete_onboarding(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_onboarding(text, text, text) TO authenticated;

DROP FUNCTION IF EXISTS private.seed_global_categories(uuid);

-- ── 3. Households ────────────────────────────────────────────
-- As in 030, except for the payment methods
CREATE OR REPLACE FUNCTION public.create_household(
  p_name        text,
  p_currency    text DEFAULT 'BDT',
  p_description text DEFAULT NULL,
  p_color_hex   text DEFAULT '#4FA981',
  p_invite_code text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  hid uuid;
  mid uuid;
  who text;
  v_code text;
  v_color text;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Not signed in'; END IF;
  IF nullif(btrim(p_name), '') IS NULL THEN RAISE EXCEPTION 'Household name is required'; END IF;

  v_color := coalesce(nullif(btrim(p_color_hex), ''), '#4FA981');
  IF p_invite_code IS NOT NULL AND btrim(p_invite_code) <> '' THEN
    v_code := lower(btrim(p_invite_code));
    IF v_code !~ '^[a-z0-9][a-z0-9-]{6,22}[a-z0-9]$' THEN
      RAISE EXCEPTION 'Invite code must be 8-24 lowercase letters, numbers, or hyphens';
    END IF;
    IF EXISTS (SELECT 1 FROM public.households WHERE invite_code = v_code) THEN
      RAISE EXCEPTION 'That invite code is already taken';
    END IF;
  ELSE
    v_code := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  END IF;

  SELECT coalesce(nullif(btrim(full_name), ''), split_part(email, '@', 1), 'Me')
    INTO who
    FROM public.profiles
   WHERE id = uid;

  INSERT INTO public.households (name, currency, description, color_hex, invite_code, created_by)
  VALUES (btrim(p_name), upper(btrim(coalesce(nullif(p_currency, ''), 'BDT'))), nullif(btrim(p_description), ''), v_color, v_code, uid)
  RETURNING id INTO hid;

  INSERT INTO public.household_members (household_id, user_id, name, role, color_hex)
  VALUES (hid, uid, coalesce(who, 'Me'), 'owner', '#4FA981')
  RETURNING id INTO mid;

  INSERT INTO public.household_categories (household_id, name, is_default, created_by)
  VALUES
    (hid, 'Rent', true, uid),
    (hid, 'Groceries', true, uid),
    (hid, 'Utilities', true, uid),
    (hid, 'Dining', true, uid),
    (hid, 'Transport', true, uid),
    (hid, 'Household', true, uid),
    (hid, 'Travel', true, uid),
    (hid, 'Other', true, uid);

  -- Cash, the two wallets people use most there, card and bank
  INSERT INTO public.household_payment_methods (household_id, name, is_default, created_by)
  SELECT hid, pm.name, true, uid
    FROM unnest(
      ARRAY['Cash']
      || CASE (SELECT currency FROM public.households WHERE id = hid)
            WHEN 'BDT' THEN ARRAY['bKash', 'Nagad']
            WHEN 'INR' THEN ARRAY['PhonePe', 'Google Pay']
            WHEN 'PKR' THEN ARRAY['JazzCash', 'Easypaisa']
            WHEN 'USD' THEN ARRAY['Zelle', 'Venmo']
            WHEN 'CAD' THEN ARRAY['Interac e-Transfer', 'PayPal']
            WHEN 'GBP' THEN ARRAY['PayPal', 'Revolut']
            WHEN 'EUR' THEN ARRAY['PayPal', 'Revolut']
            WHEN 'SEK' THEN ARRAY['Swish', 'PayPal']
            WHEN 'AUD' THEN ARRAY['PayPal', 'Wise']
            WHEN 'SGD' THEN ARRAY['PayNow', 'GrabPay']
            WHEN 'MYR' THEN ARRAY['Touch ''n Go', 'GrabPay']
            WHEN 'AED' THEN ARRAY['e& money', 'Careem Pay']
            WHEN 'SAR' THEN ARRAY['STC Bank']
            ELSE ARRAY['PayPal', 'Wise']
          END
      || ARRAY['Card', 'Bank Transfer']
    ) AS pm(name);

  PERFORM private.log_household_activity(
    hid, mid, coalesce(who, 'Me'), 'household_created', 'household', hid,
    format('Created household "%s"', btrim(p_name))
  );

  RETURN hid;
END;
$$;
REVOKE ALL ON FUNCTION public.create_household(text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_household(text, text, text, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
