// Auto-generated from Supabase — run `supabase gen types typescript` to regenerate.
// This is a placeholder until the Supabase project is created.

export interface UserProfile {
  id: string
  email: string
  full_name: string | null
  avatar_url: string | null
  currency: string
  timezone: string
  created_at: string
  deleted_at: string | null
  notify_weekly_digest: boolean
  notify_monthly_digest: boolean
  // 039; absent on databases that haven't run it
  notify_year_end?: boolean
  email_hide_amounts?: boolean
  // 045; absent on databases that haven't run it. week_end: 0 = Sunday, null =
  // the usual day for the timezone. time comes back as 'HH:MM:SS'
  summary_week_end?: number | null
  summary_time?: string
  transaction_mode: 'expenses_only' | 'both'
  // What the total balance counts besides everyday and household money (034);
  // absent on databases that haven't run it
  balance_include_ledger?: boolean
  balance_include_investments?: boolean
  // The user's own wallet and bank lists (046), null = the defaults; absent on
  // databases that haven't run it. Read them through lib/paymentMethodPrefs.ts
  payment_wallets?: string[] | null
  payment_banks?: string[] | null
  payment_hidden?: string[] | null // 051
  // null = new account not yet onboarded (016_onboarding_region.sql); absent
  // on databases that haven't run 016, which the app treats as onboarded
  onboarded_at?: string | null
}
