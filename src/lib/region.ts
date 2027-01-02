// What people pay with, by country. Pencekeep is for Bangladesh *and* everyone
// else: BD users keep bKash/Nagad/Rocket, BD banks and ৳ as first-class
// defaults, a chosen set of countries has its own lists, and everyone else gets
// a global one. The country follows the profile's currency, so changing the
// currency in Data Preferences switches the lists and keeps what the user added
// (lib/paymentMethodPrefs.ts).

export type Region = 'bd' | 'global'

export function regionForCurrency(currency: string | null | undefined): Region {
  return currency === 'BDT' ? 'bd' : 'global'
}

// Wallets are stored as "MFS - <name>" whatever the region — the prefix is
// what PaymentMethodPicker / getMethodGroup use to recognise the group.
export const WALLET_PREFIX = 'MFS - '

export interface PaymentPreset {
  currency: string | null // null = everywhere without a list of its own
  country: string
  walletLabel: string
  wallets: string[] // most used first: a new household starts with the first two
  bankAccounts: string[]
}

// Apple Pay and Google Pay are left out where they only pass on a card: the
// money leaves the card's bank, and that is what a balance needs to know.
// Never rename or remove a name once released, or the entries paid with it
// drop out of the list and its balance splits in two. Adding is fine.
export const PAYMENT_PRESETS: PaymentPreset[] = [
  {
    currency: 'BDT', country: 'Bangladesh', walletLabel: 'MFS',
    wallets: ['MFS - bKash', 'MFS - Nagad', 'MFS - Rocket', 'MFS - Upay'],
    bankAccounts: ['BRAC Bank Savings', 'Islami Bank', 'Prime Bank', 'Dutch Bangla Bank', 'City Bank', 'Sonali Bank', 'Eastern Bank', 'Other'],
  },
  {
    currency: 'INR', country: 'India', walletLabel: 'UPI / wallet',
    wallets: ['MFS - PhonePe', 'MFS - Google Pay', 'MFS - Paytm'],
    bankAccounts: ['SBI', 'HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Other'],
  },
  {
    currency: 'PKR', country: 'Pakistan', walletLabel: 'Wallet',
    wallets: ['MFS - JazzCash', 'MFS - Easypaisa', 'MFS - SadaPay', 'MFS - NayaPay'],
    bankAccounts: ['HBL', 'Meezan Bank', 'UBL', 'MCB Bank', 'Other'],
  },
  {
    currency: 'USD', country: 'United States', walletLabel: 'Wallet',
    wallets: ['MFS - Zelle', 'MFS - Venmo', 'MFS - PayPal', 'MFS - Cash App'],
    bankAccounts: ['Chase', 'Bank of America', 'Wells Fargo', 'Citibank', 'Other'],
  },
  {
    currency: 'CAD', country: 'Canada', walletLabel: 'Wallet',
    wallets: ['MFS - Interac e-Transfer', 'MFS - PayPal', 'MFS - Wise'],
    bankAccounts: ['RBC', 'TD Bank', 'Scotiabank', 'BMO', 'CIBC', 'Other'],
  },
  {
    currency: 'GBP', country: 'United Kingdom', walletLabel: 'Wallet',
    wallets: ['MFS - PayPal', 'MFS - Revolut', 'MFS - Wise'],
    bankAccounts: ['Monzo', 'Barclays', 'HSBC', 'Lloyds Bank', 'NatWest', 'Other'],
  },
  {
    currency: 'EUR', country: 'Euro area', walletLabel: 'Wallet',
    wallets: ['MFS - PayPal', 'MFS - Revolut', 'MFS - Wise'],
    bankAccounts: ['Main bank account', 'Savings account', 'Other'],
  },
  {
    currency: 'SEK', country: 'Sweden', walletLabel: 'Wallet',
    wallets: ['MFS - Swish', 'MFS - PayPal', 'MFS - Revolut'],
    bankAccounts: ['Swedbank', 'SEB', 'Nordea', 'Handelsbanken', 'Other'],
  },
  {
    currency: 'AUD', country: 'Australia', walletLabel: 'Wallet',
    wallets: ['MFS - PayPal', 'MFS - Wise'],
    bankAccounts: ['CommBank', 'Westpac', 'NAB', 'ANZ', 'Other'],
  },
  {
    currency: 'SGD', country: 'Singapore', walletLabel: 'Wallet',
    wallets: ['MFS - PayNow', 'MFS - GrabPay', 'MFS - PayLah!'],
    bankAccounts: ['DBS', 'POSB', 'OCBC', 'UOB', 'Other'],
  },
  {
    currency: 'MYR', country: 'Malaysia', walletLabel: 'E-wallet',
    wallets: ["MFS - Touch 'n Go", 'MFS - GrabPay', 'MFS - ShopeePay'],
    bankAccounts: ['Maybank', 'CIMB Bank', 'Public Bank', 'RHB Bank', 'Other'],
  },
  {
    currency: 'AED', country: 'United Arab Emirates', walletLabel: 'Wallet',
    wallets: ['MFS - e& money', 'MFS - Careem Pay', 'MFS - Payit'],
    bankAccounts: ['Emirates NBD', 'FAB', 'ADCB', 'Mashreq', 'Dubai Islamic Bank', 'Other'],
  },
  {
    currency: 'SAR', country: 'Saudi Arabia', walletLabel: 'Wallet',
    wallets: ['MFS - STC Bank'],
    bankAccounts: ['Al Rajhi Bank', 'SNB', 'Riyad Bank', 'Alinma Bank', 'Other'],
  },
]

const GLOBAL_PRESET: PaymentPreset = {
  currency: null, country: 'Other countries', walletLabel: 'Wallet',
  wallets: ['MFS - PayPal', 'MFS - Wise', 'MFS - Revolut', 'MFS - Apple Pay', 'MFS - Google Pay'],
  bankAccounts: ['Main bank account', 'Savings account', 'Other'],
}

export const ALL_PRESETS = [...PAYMENT_PRESETS, GLOBAL_PRESET]

export function presetForCurrency(currency: string | null | undefined): PaymentPreset {
  return PAYMENT_PRESETS.find((p) => p.currency === currency) ?? GLOBAL_PRESET
}

/** What a household in this currency can pay with. The same list as create_household() (050). */
export function householdMethods(currency: string): string[] {
  return ['Cash', ...presetForCurrency(currency).wallets.slice(0, 2).map(formatPaymentMethod), 'Card', 'Bank Transfer']
}

// "MFS - bKash" → "bKash". Everything else is shown as stored.
export function formatPaymentMethod(method: string): string {
  return method.startsWith(WALLET_PREFIX) ? method.slice(WALLET_PREFIX.length) : method
}

/** Combine formatted payment method and distinct account label for compact metadata display. */
export function formatPaymentMeta(method?: string | null, account?: string | null): string | null {
  const methodLabel = method ? formatPaymentMethod(method) : null
  const accountLabel = account && account !== method ? account : null
  const parts = [methodLabel, accountLabel].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : null
}

// ── Detection (used once, on a new account's first sign-in) ──────────────

// ISO 3166 country → ISO 4217 currency for the countries Pencekeep users most
// often come from. Anything unmapped falls back to USD; the user can change it.
const COUNTRY_CURRENCY: Record<string, string> = {
  BD: 'BDT', IN: 'INR', PK: 'PKR', NP: 'NPR', LK: 'LKR',
  US: 'USD', CA: 'CAD', GB: 'GBP', AU: 'AUD', NZ: 'NZD',
  SG: 'SGD', MY: 'MYR', JP: 'JPY', CN: 'CNY', KR: 'KRW',
  AE: 'AED', SA: 'SAR', QA: 'QAR', KW: 'KWD', OM: 'OMR', BH: 'BHD',
  SE: 'SEK', DK: 'DKK', NO: 'NOK', CH: 'CHF',
  DE: 'EUR', FR: 'EUR', IT: 'EUR', ES: 'EUR', NL: 'EUR', IE: 'EUR', FI: 'EUR',
  AT: 'EUR', BE: 'EUR', PT: 'EUR', GR: 'EUR', LU: 'EUR', EE: 'EUR', LV: 'EUR', LT: 'EUR',
}

// Timezone → country, for browsers whose language tag has no region ("en").
const TIMEZONE_COUNTRY: Record<string, string> = {
  'Asia/Dhaka': 'BD', 'Asia/Kolkata': 'IN', 'Asia/Calcutta': 'IN', 'Asia/Karachi': 'PK',
  'Asia/Kathmandu': 'NP', 'Asia/Colombo': 'LK', 'Asia/Singapore': 'SG', 'Asia/Kuala_Lumpur': 'MY',
  'Asia/Tokyo': 'JP', 'Asia/Shanghai': 'CN', 'Asia/Seoul': 'KR', 'Asia/Dubai': 'AE', 'Asia/Riyadh': 'SA',
  'Asia/Qatar': 'QA', 'Asia/Kuwait': 'KW', 'Europe/London': 'GB', 'Europe/Dublin': 'IE',
  'Europe/Stockholm': 'SE', 'Europe/Copenhagen': 'DK', 'Europe/Oslo': 'NO', 'Europe/Zurich': 'CH',
  'Europe/Berlin': 'DE', 'Europe/Paris': 'FR', 'Europe/Rome': 'IT', 'Europe/Madrid': 'ES',
  'Europe/Amsterdam': 'NL', 'Europe/Helsinki': 'FI', 'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU',
  'Pacific/Auckland': 'NZ', 'America/Toronto': 'CA', 'America/Vancouver': 'CA',
}

export function detectTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

export function detectCountry(
  languages: readonly string[] = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [],
  timezone: string = detectTimezone(),
): string | null {
  // The timezone is the better signal for where someone actually is — an
  // international student keeps their home language setting abroad.
  if (TIMEZONE_COUNTRY[timezone]) return TIMEZONE_COUNTRY[timezone]
  if (timezone.startsWith('America/')) return 'US'
  for (const tag of languages) {
    const region = tag.split('-')[1]
    if (region && /^[A-Z]{2}$/i.test(region)) return region.toUpperCase()
  }
  return null
}

export function currencyForCountry(country: string | null): string {
  return (country && COUNTRY_CURRENCY[country]) || 'USD'
}

export function detectSettings(): { currency: string; timezone: string; region: Region } {
  const timezone = detectTimezone()
  const currency = currencyForCountry(detectCountry(undefined, timezone))
  return { currency, timezone, region: regionForCurrency(currency) }
}

/** For example "Bangladesh (BDT)", or "Qatari Riyal (QAR)" where the currency has no list of its own. */
export function currencyLabel(code: string): string {
  const country = PAYMENT_PRESETS.find((p) => p.currency === code)?.country
  if (country) return `${country} (${code})`
  const name = new Intl.DisplayNames(['en'], { type: 'currency' }).of(code)
  return name && name !== code ? `${name} (${code})` : code
}
