// What a new Bangladesh account starts with. Short on purpose: long lists go unused,
// and the user adds what they need. Keep in step with the database, see AGENTS.md.
export const DEFAULT_CATEGORIES = [
  { name: 'Food',                      main_group: 'Food',           type: 'Expense' as const },
  { name: 'Groceries',                 main_group: 'Food',           type: 'Expense' as const },
  { name: 'Restaurants',               main_group: 'Food',           type: 'Expense' as const },
  { name: 'Snacks',                    main_group: 'Food',           type: 'Expense' as const },
  { name: 'Fruits',                    main_group: 'Food',           type: 'Expense' as const },
  { name: 'Coffee',                    main_group: 'Food',           type: 'Expense' as const },
  { name: 'Rickshaw Fare',             main_group: 'Transport',      type: 'Expense' as const },
  { name: 'Bus Fare',                  main_group: 'Transport',      type: 'Expense' as const },
  { name: 'Uber/Pathao',               main_group: 'Transport',      type: 'Expense' as const },
  { name: 'Other Transport',           main_group: 'Transport',      type: 'Expense' as const },
  { name: 'Travel',                    main_group: 'Transport',      type: 'Expense' as const },
  { name: 'Rent',                      main_group: 'Housing',        type: 'Expense' as const },
  { name: 'Household',                 main_group: 'Household',      type: 'Expense' as const },
  { name: 'Phone Bill',                main_group: 'Utility',        type: 'Expense' as const },
  { name: 'Internet Bill',             main_group: 'Utility',        type: 'Expense' as const },
  { name: 'Electricity, Gas & Water',  main_group: 'Utility',        type: 'Expense' as const },
  { name: 'Medical',                   main_group: 'Medical',        type: 'Expense' as const },
  { name: 'Personal Care',             main_group: 'Personal Care',  type: 'Expense' as const },
  { name: 'Education',                 main_group: 'Education',      type: 'Expense' as const },
  { name: 'Entertainment',             main_group: 'Entertainment',  type: 'Expense' as const },
  { name: 'Subscriptions',             main_group: 'Subscriptions',  type: 'Expense' as const },
  { name: 'Shopping',                  main_group: 'Shopping',       type: 'Expense' as const },
  { name: 'Gift',                      main_group: 'Giving',         type: 'Expense' as const },
  { name: 'Donate',                    main_group: 'Giving',         type: 'Expense' as const },
  { name: 'Family Support',            main_group: 'Giving',         type: 'Expense' as const },
  { name: 'Others',                    main_group: 'Others',         type: 'Expense' as const },
  { name: 'Cashout Charge',            main_group: 'Others',         type: 'Expense' as const },
  { name: 'Salary',                    main_group: 'Income',         type: 'Income' as const },
  { name: 'Freelance',                 main_group: 'Income',         type: 'Income' as const },
  { name: 'Business',                  main_group: 'Income',         type: 'Income' as const },
  { name: 'Family Support Received',   main_group: 'Income',         type: 'Income' as const },
  { name: 'Gift Received',             main_group: 'Income',         type: 'Income' as const },
] as const

// What a new account outside Bangladesh gets on top of the shared list (050), by currency
export const LOCAL_CATEGORIES: { currencies: string[]; name: string; main_group: string }[] = [
  { currencies: ['INR'], name: 'Auto Rickshaw', main_group: 'Transport' },
  { currencies: ['PKR'], name: 'Rickshaw Fare', main_group: 'Transport' },
  { currencies: ['INR', 'PKR'], name: 'House Help', main_group: 'Household' },
  { currencies: ['GBP'], name: 'Council Tax', main_group: 'Housing' },
  { currencies: ['USD', 'CAD', 'AUD', 'MYR', 'AED', 'SAR'], name: 'Car & Parking', main_group: 'Transport' },
  { currencies: ['AED', 'SAR'], name: 'Visa & Documents', main_group: 'Others' },
]

export const PAYMENT_METHODS = [
  'Cash',
  'MFS - bKash',
  'MFS - Nagad',
  'MFS - Rocket',
  'Bank Transfer',
  'Card',
] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export const ACCOUNTS = [
  'Cash',
  'bKash',
  'Nagad',
  'Rocket',
  'BRAC Bank Savings',
  'Prime Bank',
  'Islami Bank',
  'Dutch Bangla Bank',
  'City Bank',
  'Other',
] as const
export type Account = (typeof ACCOUNTS)[number]

// The accounts come from the user's own list (lib/paymentMethodPrefs.ts), not from here
const BANK_ACCOUNTS = ['BRAC Bank Savings', 'Islami Bank', 'Prime Bank', 'Dutch Bangla Bank', 'City Bank', 'Other'] as Account[]

// UI grouping: method group → specific methods + default accounts
export const PAYMENT_METHOD_GROUPS = {
  Cash: {
    label: 'Cash', icon: '💵',
    methods: ['Cash'] as PaymentMethod[],
    accounts: ['Cash'] as Account[],
    autoAccount: 'Cash' as Account,
  },
  MFS: {
    label: 'MFS', icon: '📱',
    methods: ['MFS - bKash', 'MFS - Nagad', 'MFS - Rocket'] as PaymentMethod[],
    accounts: ['bKash', 'Nagad', 'Rocket'] as Account[],
    autoAccount: null,
  },
  Card: {
    label: 'Card', icon: '💳',
    methods: ['Card'] as PaymentMethod[],
    accounts: BANK_ACCOUNTS,
    autoAccount: null,
  },
  'Bank Transfer': {
    label: 'Bank Transfer', icon: '🏦',
    methods: ['Bank Transfer'] as PaymentMethod[],
    accounts: BANK_ACCOUNTS,
    autoAccount: null,
  },
} as const

export type PaymentMethodGroup = keyof typeof PAYMENT_METHOD_GROUPS

export function getMethodGroup(method: string | null | undefined): PaymentMethodGroup | null {
  if (!method) return null
  for (const [group, cfg] of Object.entries(PAYMENT_METHOD_GROUPS)) {
    if ((cfg.methods as readonly string[]).includes(method)) return group as PaymentMethodGroup
  }
  // User-added MFS providers are saved as "MFS - <name>" (PaymentMethodPicker)
  if (method.startsWith('MFS - ')) return 'MFS'
  return null
}

export const RELATIONSHIPS = [
  'Friend',
  'Family',
  'Business Partner',
  'Colleague',
  'Self',
  'Other',
] as const
export type Relationship = (typeof RELATIONSHIPS)[number]

export const TXN_TYPES = ['Expense', 'Income'] as const
export type TxnType = (typeof TXN_TYPES)[number]

export const LEDGER_TYPES = ['Lent', 'Debt'] as const
export type LedgerType = (typeof LEDGER_TYPES)[number]

// BDT first (the original audience), then the currencies lib/region.ts can
// detect for international students and families abroad.
export const CURRENCIES = [
  'BDT', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'SGD', 'MYR', 'JPY', 'CNY', 'KRW',
  'INR', 'PKR', 'NPR', 'LKR', 'AED', 'SAR', 'QAR', 'KWD', 'OMR', 'BHD', 'SEK', 'DKK', 'NOK', 'CHF',
] as const
export type Currency = (typeof CURRENCIES)[number]

export const LEDGER_STATUSES = ['Pending', 'Partial', 'Settled'] as const
export type LedgerStatus = (typeof LEDGER_STATUSES)[number]

export const RECURRING_CADENCES = ['Weekly', 'Monthly', 'Yearly'] as const
export type RecurringCadence = (typeof RECURRING_CADENCES)[number]

// ── Groq AI models ───────────────────────────────────────────────────────
// Groq periodically decommissions free-tier models without much notice —
// llama-3.1-8b-instant, the app's original default, was shut down 2026-08-16
// (see TODO.md §1.1). Keeping the active choice in localStorage (via
// lib/groq.ts's getGroqModel/setGroqModel) rather than hardcoded means the
// next deprecation is a Settings change, not a code change + redeploy.
export interface GroqModelOption {
  id: string
  label: string
  description: string
}

export const GROQ_MODELS: GroqModelOption[] = [
  {
    id: 'openai/gpt-oss-20b',
    label: 'GPT-OSS 20B (Fast)',
    description: 'Default. Fast and free-tier friendly. Best for quick suggestions, digests, and analysis.',
  },
  {
    id: 'openai/gpt-oss-120b',
    label: 'GPT-OSS 120B (Smarter)',
    description: 'Larger, more capable model. Better for Chat and the Goal Planner, though slower with lower free-tier throughput.',
  },
]

export const DEFAULT_GROQ_MODEL = GROQ_MODELS[0].id

// Only reads receipt photos, so it isn't offered in Settings. Groq calls it a
// preview and may replace it: check console.groq.com/docs/vision if it stops working.
export const GROQ_VISION_MODEL = 'qwen/qwen3.8-27b'
