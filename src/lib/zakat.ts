import { z } from 'zod'
import { CURRENCIES } from '@/lib/constants'
import { isCurrencyCompatible } from '@/lib/householdBridge'
import { aggregateForType } from '@/lib/ledgerAggregate'
import { addDaysISO, parseDate, round2 } from '@/lib/utils'
import type { HouseholdHubSummary } from '@/types/household.types'
import type { PersonWithLedgers } from '@/types/ledger.types'

// Zakat on savings. Scholars differ on several points, so every rule here is a
// setting the user can change, and its default has a source in
// lib/zakatReferences.ts. Don't change a default without one.

// Purity is kept in karats out of 24 for both metals. Any other value from 1 to 24 is fine too
export const PURITIES = {
  gold: [
    { karat: 24, label: '24 karat (pure)' }, { karat: 22, label: '22 karat' }, { karat: 21, label: '21 karat' },
    { karat: 18, label: '18 karat' }, { karat: 14, label: '14 karat' }, { karat: 10, label: '10 karat' }, { karat: 9, label: '9 karat' },
  ],
  silver: [
    { karat: 24, label: 'Pure (999)' }, { karat: 22.2, label: 'Sterling (925)' }, { karat: 22, label: '22 karat' },
    { karat: 21, label: '21 karat' }, { karat: 18, label: '18 karat' },
  ],
} as const
export type Metal = keyof typeof PURITIES

/** How jewellers usually quote prices. In Bangladesh that is 22 karat, for silver as well as gold. */
const quotedKarat = (currency: string) => (currency === 'BDT' ? 22 : 24)

export const WEIGHT_UNITS = {
  gram: { label: 'gram', plural: 'grams', grams: 1 },
  bhori: { label: 'bhori (tola)', plural: 'bhori (tola)', grams: 11.664 },
  ounce: { label: 'troy ounce', plural: 'troy ounces', grams: 31.1035 },
} as const
export type WeightUnit = keyof typeof WEIGHT_UNITS

/** The two weights scholars give for 200 dirhams of silver and 20 dinars of gold. */
export const NISAB_WEIGHTS = [
  { silver: 612.36, gold: 87.48 },
  { silver: 595, gold: 85 },
] as const

const amount = z.number().min(0).max(1e12)
const money = amount.catch(0)
const optional = amount.nullable().catch(null)
const karat = z.number().min(1).max(24)
const rate = z.number().min(0).max(100)

// Every field falls back on its own, so one bad value never loses the rest
const settingsSchema = z.object({
  currency: z.string().catch(''),
  basis: z.enum(['silver', 'gold', 'amount']).catch('silver'),
  nisabAmount: optional,
  silverGrams: amount.positive().catch(NISAB_WEIGHTS[0].silver),
  goldGrams: amount.positive().catch(NISAB_WEIGHTS[0].gold),
  unit: z.enum(['gram', 'bhori', 'ounce']).catch('gram'),
  /** Per gram, for silver of `silverPriceKarat` */
  silverPrice: optional,
  silverPriceKarat: karat.catch(24),
  /** Per gram, for gold of `goldPriceKarat` */
  goldPrice: optional,
  goldPriceKarat: karat.catch(24),
  priceDate: z.string().nullable().catch(null),
  year: z.enum(['lunar', 'solar']).catch('lunar'),
  lunarRate: rate.catch(2.5),
  solarRate: rate.catch(2.577),
  longTermShare: rate.catch(25),
  countWorn: z.boolean().catch(true),
  zakatDate: z.string().nullable().catch(null),
  gold: z.array(z.object({ karat, grams: amount, worn: z.boolean() })).catch([]),
  silver: z.array(z.object({ karat, grams: amount })).catch([]),
  cash: money,
  business: money,
  otherAssets: money,
  otherLent: money,
  otherInvestments: money,
  otherLongTerm: money,
  otherDebts: money,
  bills: money,
  instalments: money,
  paid: money,
  /** The user's own lines */
  extra: z.array(z.object({ name: z.string().max(60), amount, takeOff: z.boolean() })).max(50).catch([]),
})
export type ZakatSettings = z.infer<typeof settingsSchema>

export function savedCurrency(saved: unknown): string | null {
  const currency = (saved as { currency?: unknown } | null)?.currency
  return typeof currency === 'string' && (CURRENCIES as readonly string[]).includes(currency) ? currency : null
}

/** Reads saved settings. Amounts in another currency are dropped, and the rules are kept. */
export function readZakatSettings(saved: unknown, currency: string): ZakatSettings {
  const s = settingsSchema.parse(saved && typeof saved === 'object' ? saved : {})
  if (s.currency === currency) return s
  return {
    ...s, currency,
    nisabAmount: null, silverPrice: null, goldPrice: null, priceDate: null,
    silverPriceKarat: quotedKarat(currency), goldPriceKarat: quotedKarat(currency),
    cash: 0, business: 0, otherAssets: 0, bills: 0,
    otherLent: 0, otherInvestments: 0, otherLongTerm: 0, otherDebts: 0, instalments: 0, paid: 0,
    extra: s.extra.map((e) => ({ ...e, amount: 0 })),
  }
}

// Kept in this browser for someone without an account, and cleared by a sign-out
// like everything else with this prefix
const GUEST_KEY = 'pencekeep_zakat_guest'

export function readGuestZakat(): unknown {
  try {
    return JSON.parse(localStorage.getItem(GUEST_KEY) ?? 'null')
  } catch {
    return null
  }
}
export const saveGuestZakat = (settings: ZakatSettings) => localStorage.setItem(GUEST_KEY, JSON.stringify(settings))
export const clearGuestZakat = () => localStorage.removeItem(GUEST_KEY)

export interface ZakatResult {
  gold: number
  silver: number
  assets: { label: string; amount: number }[]
  deductions: { label: string; amount: number }[]
  totalAssets: number
  totalDeductions: number
  net: number
  /** null = a price or an amount is missing */
  nisab: number | null
  rate: number
  /** Gold is owned but has no price, so it isn't in the total yet */
  missingPrices: ('gold' | 'silver')[]
  goldOnly: boolean
  /** null = not known yet */
  isDue: boolean | null
  zakat: number
  left: number
}

/** Per gram of pure metal, which is what the minimum weights mean. */
export const purePrice = (s: ZakatSettings, metal: Metal) => {
  const [price, quoted] = metal === 'gold' ? [s.goldPrice, s.goldPriceKarat] : [s.silverPrice, s.silverPriceKarat]
  return price ? price * (24 / quoted) : null
}

const pureGrams = (items: { karat: number; grams: number }[]) => items.reduce((t, i) => t + i.grams * (i.karat / 24), 0)

export function nisabOf(s: ZakatSettings): number | null {
  if (s.basis === 'amount') return s.nisabAmount ? round2(s.nisabAmount) : null
  const pure = purePrice(s, s.basis)
  return pure ? round2((s.basis === 'silver' ? s.silverGrams : s.goldGrams) * pure) : null
}

const sum = (values: number[]) => round2(values.reduce((a, b) => a + b, 0))

/**
 * Everything counted is typed in by the user. Nobody has to keep all their money
 * in Pencekeep, so its own numbers never enter the sum by themselves; they are
 * only offered to copy (pencekeepAmounts below).
 */
export function computeZakat(s: ZakatSettings): ZakatResult {
  const goldPrice = purePrice(s, 'gold')
  const silverPrice = purePrice(s, 'silver')
  const countedGold = s.gold.filter((g) => s.countWorn || !g.worn)
  const gold = round2(pureGrams(countedGold) * (goldPrice ?? 0))
  const silver = round2(pureGrams(s.silver) * (silverPrice ?? 0))
  const extra = (takeOff: boolean) => s.extra.filter((e) => e.takeOff === takeOff)
    .map((e) => ({ label: e.name.trim() || 'Your own line', amount: e.amount }))

  const assets = [
    { label: 'Cash and bank', amount: s.cash },
    { label: 'Gold', amount: gold },
    { label: 'Silver', amount: silver },
    { label: 'Money owed to you', amount: s.otherLent },
    { label: 'Investments', amount: sum([s.otherInvestments, s.otherLongTerm * (s.longTermShare / 100)]) },
    { label: 'Business', amount: s.business },
    { label: 'Other savings', amount: s.otherAssets },
    ...extra(false),
  ].filter((l) => l.amount > 0)
  const deductions = [
    { label: 'Money you owe people', amount: s.otherDebts },
    { label: 'Bills due now', amount: s.bills },
    { label: 'Loan instalments', amount: s.instalments },
    ...extra(true),
  ].filter((l) => l.amount > 0)

  const totalAssets = sum(assets.map((l) => l.amount))
  const totalDeductions = sum(deductions.map((l) => l.amount))
  const net = round2(Math.max(0, totalAssets - totalDeductions))
  const nisab = nisabOf(s)
  const rateNow = s.year === 'lunar' ? s.lunarRate : s.solarRate
  const isDue = nisab === null ? null : net > 0 && net >= nisab
  const zakat = isDue ? round2(net * rateNow / 100) : 0
  const missingPrices: ZakatResult['missingPrices'] = []
  if (!goldPrice && countedGold.some((g) => g.grams > 0)) missingPrices.push('gold')
  if (!silverPrice && s.silver.some((i) => i.grams > 0)) missingPrices.push('silver')

  return {
    gold, silver, assets, deductions, totalAssets, totalDeductions, net, nisab,
    rate: rateNow, missingPrices, goldOnly: gold > 0 && gold === totalAssets, isDue, zakat, left: round2(Math.max(0, zakat - s.paid)),
  }
}

export interface PencekeepSources {
  /** null = the user doesn't track a balance */
  balance: number | null
  persons?: PersonWithLedgers[]
  households?: HouseholdHubSummary[]
  currency: string
  today: string
}

/** What the account holds, for the user to copy into the calculator if they want to. */
export function pencekeepAmounts({ balance, persons = [], households = [], currency, today }: PencekeepSources) {
  const inAYear = addDaysISO(today, 365)
  let lent = 0
  let debts = 0
  for (const p of persons) {
    const ledgers = p.ledgers.filter((l) => l.start_date <= today)
    const payments = p.payments.filter((pay) => pay.payment_date <= today)
    const of = (type: 'Lent' | 'Debt') => ledgers.filter((l) => l.ledger_type === type)
    const left = (type: 'Lent' | 'Debt') => aggregateForType(of(type), payments.filter((pay) => pay.ledger_type === type)).remaining
    lent += Math.max(0, left('Lent'))
    // Payments go to what is due first, so what is due later is what remains longest
    const later = sum(of('Debt').filter((l) => l.due_date && l.due_date > inAYear).map((l) => l.total_amount))
    debts += Math.max(0, left('Debt') - later)
  }
  for (const h of households) {
    if (h.household.status !== 'active' || !isCurrencyCompatible(h.household.currency, currency)) continue
    if (h.myBalance > 0) lent += h.myBalance
    else debts -= h.myBalance
  }
  // A balance below zero means entries are missing, not that the user owes money
  return { cash: round2(Math.max(0, balance ?? 0)), lent: round2(lent), debts: round2(debts) }
}

const HIJRI = 'en-u-ca-islamic-umalqura-nu-latn'

function hijriParts(iso: string) {
  const parts = new Intl.DateTimeFormat(HIJRI, { day: 'numeric', month: 'numeric' }).formatToParts(parseDate(iso))
  const get = (type: string) => parts.find((p) => p.type === type)?.value
  return `${get('day')}/${get('month')}`
}

/** For example "1 Ramadan 1448 AH". Moon sighting can move it by a day or two. */
export function hijriDate(iso: string): string {
  return new Intl.DateTimeFormat(HIJRI, { day: 'numeric', month: 'long', year: 'numeric' }).format(parseDate(iso))
    .replace(/^(\D+) (\d+), (.*)$/, '$2 $1 $3')
}

/** The first yearly date that is not in the past. */
export function nextZakatDate(iso: string, year: ZakatSettings['year'], today: string): string {
  if (year === 'solar') {
    const [y, m, d] = iso.split('-').map(Number)
    for (let next = Math.max(y, Number(today.slice(0, 4))); ; next++) {
      const last = new Date(next, m, 0).getDate()
      const date = `${next}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`
      if (date >= today) return date
    }
  }
  const day = hijriParts(iso)
  let date = iso
  while (date < today) {
    const match = [354, 355, 353, 356].find((n) => hijriParts(addDaysISO(date, n)) === day)
    date = addDaysISO(date, match ?? 354)
  }
  return date
}
