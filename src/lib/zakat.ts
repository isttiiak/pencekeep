import { z } from 'zod'
import { isCurrencyCompatible } from '@/lib/householdBridge'
import { investmentPosition } from '@/lib/investmentAnalytics'
import { aggregateForType } from '@/lib/ledgerAggregate'
import { addDaysISO, parseDate, round2 } from '@/lib/utils'
import type { HouseholdHubSummary } from '@/types/household.types'
import type { Investment } from '@/types/investment.types'
import type { PersonWithLedgers } from '@/types/ledger.types'

// Zakat on savings. Scholars differ on several points, so every rule here is a
// setting the user can change, and its default has a source in
// lib/zakatReferences.ts. Don't change a default without one.

export const KARATS = [24, 22, 21, 18] as const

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
const rate = z.number().min(0).max(100)

// Every field falls back on its own, so one bad value never loses the rest
const investmentRule = z.object({
  how: z.enum(['full', 'long', 'none', 'amount']),
  amount: amount.optional(),
})
export type InvestmentRule = z.infer<typeof investmentRule>

const settingsSchema = z.object({
  currency: z.string().catch(''),
  basis: z.enum(['silver', 'gold', 'amount']).catch('silver'),
  nisabAmount: optional,
  silverGrams: amount.positive().catch(NISAB_WEIGHTS[0].silver),
  goldGrams: amount.positive().catch(NISAB_WEIGHTS[0].gold),
  unit: z.enum(['gram', 'bhori', 'ounce']).catch('gram'),
  /** Per gram */
  silverPrice: optional,
  /** Per gram, for gold of `goldPriceKarat` */
  goldPrice: optional,
  goldPriceKarat: z.number().min(1).max(24).catch(24),
  priceDate: z.string().nullable().catch(null),
  year: z.enum(['lunar', 'solar']).catch('lunar'),
  lunarRate: rate.catch(2.5),
  solarRate: rate.catch(2.577),
  longTermShare: rate.catch(25),
  countWorn: z.boolean().catch(true),
  zakatDate: z.string().nullable().catch(null),
  gold: z.array(z.object({ karat: z.number().min(1).max(24), grams: amount, worn: z.boolean() })).catch([]),
  silverOwned: money,
  /** null = the balance in the app */
  cash: optional,
  otherCash: money,
  business: money,
  otherAssets: money,
  /** Chosen amounts, by person id or `h:` + household id. Missing = the suggested one */
  lent: z.record(z.string(), amount).catch({}),
  debts: z.record(z.string(), amount).catch({}),
  investments: z.record(z.string(), investmentRule).catch({}),
  bills: money,
  instalments: money,
  paid: money,
})
export type ZakatSettings = z.infer<typeof settingsSchema>

/** Reads saved settings. Amounts in another currency are dropped, and the rules are kept. */
export function readZakatSettings(saved: unknown, currency: string): ZakatSettings {
  const s = settingsSchema.parse(saved && typeof saved === 'object' ? saved : {})
  if (s.currency === currency) return s
  const fresh = settingsSchema.parse({})
  return {
    ...s, currency,
    nisabAmount: null, silverPrice: null, goldPrice: null, priceDate: null,
    cash: null, otherCash: 0, business: 0, otherAssets: 0, lent: {}, debts: {}, bills: 0, instalments: 0, paid: 0,
    investments: Object.fromEntries(Object.entries(s.investments).filter(([, r]) => r.how !== 'amount')),
    ...(s.currency === '' ? { ...fresh, currency } : {}),
  }
}

export interface ZakatItem {
  id: string
  name: string
  /** All of it */
  total: number
  /** What counts unless the user chooses another amount */
  suggested: number
  counted: number
}

export interface ZakatInvestment {
  id: string
  name: string
  category: string | null
  value: number
  atCost: boolean
  /** null = the user still has to say how they hold it */
  rule: InvestmentRule | null
  counted: number
}

export interface ZakatSources {
  /** null = the user doesn't track a balance */
  balance: number | null
  persons?: PersonWithLedgers[]
  households?: HouseholdHubSummary[]
  investments?: Investment[]
  today: string
}

// Money the user clearly owns whatever the plan. The others depend on why they hold it
const COUNT_IN_FULL = ['Fixed Deposit', 'Savings Bond']

export interface ZakatResult {
  cash: number
  gold: number
  silver: number
  lent: ZakatItem[]
  debts: ZakatItem[]
  investments: ZakatInvestment[]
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
  undecided: number
  goldOnly: boolean
  /** null = not known yet */
  isDue: boolean | null
  zakat: number
  left: number
}

export const pureGoldPrice = (s: ZakatSettings) =>
  s.goldPrice ? s.goldPrice * (24 / s.goldPriceKarat) : null

export function nisabOf(s: ZakatSettings): number | null {
  if (s.basis === 'amount') return s.nisabAmount ? round2(s.nisabAmount) : null
  if (s.basis === 'silver') return s.silverPrice ? round2(s.silverGrams * s.silverPrice) : null
  const pure = pureGoldPrice(s)
  return pure ? round2(s.goldGrams * pure) : null
}

const sum = (values: number[]) => round2(values.reduce((a, b) => a + b, 0))

function item(id: string, name: string, total: number, suggested: number, chosen: Record<string, number>): ZakatItem {
  // A chosen amount never counts more than what is left of the loan
  const counted = id in chosen ? Math.min(chosen[id], total) : suggested
  return { id, name, total: round2(total), suggested: round2(suggested), counted: round2(counted) }
}

export function computeZakat(s: ZakatSettings, { balance, persons = [], households = [], investments = [], today }: ZakatSources): ZakatResult {
  const inAYear = addDaysISO(today, s.year === 'lunar' ? 354 : 365)
  const lent: ZakatItem[] = []
  const debts: ZakatItem[] = []

  for (const p of persons) {
    const ledgers = p.ledgers.filter((l) => l.start_date <= today)
    const payments = p.payments.filter((pay) => pay.payment_date <= today)
    const of = (type: 'Lent' | 'Debt') => ledgers.filter((l) => l.ledger_type === type)
    const left = (type: 'Lent' | 'Debt') => aggregateForType(of(type), payments.filter((pay) => pay.ledger_type === type)).remaining
    const owed = left('Lent')
    if (owed > 0) lent.push(item(p.id, p.name, owed, owed, s.lent))
    const owe = left('Debt')
    if (owe > 0) {
      // Payments go to what is due first, so what is due later is what remains longest
      const later = sum(of('Debt').filter((l) => l.due_date && l.due_date > inAYear).map((l) => l.total_amount))
      debts.push(item(p.id, p.name, owe, Math.max(0, owe - later), s.debts))
    }
  }
  for (const h of households) {
    if (h.household.status !== 'active' || !isCurrencyCompatible(h.household.currency, s.currency)) continue
    const id = `h:${h.household.id}`
    if (h.myBalance > 0) lent.push(item(id, h.household.name, h.myBalance, h.myBalance, s.lent))
    if (h.myBalance < 0) debts.push(item(id, h.household.name, -h.myBalance, -h.myBalance, s.debts))
  }

  const held: ZakatInvestment[] = []
  for (const inv of investments) {
    if (inv.start_date && inv.start_date > today) continue
    const all = inv.payments ?? []
    const payments = all.filter((p) => p.payment_date <= today)
    if (all.length > 0 && payments.length === 0 && inv.market_value == null) continue
    const { currentValue, valueIsEstimate } = investmentPosition({
      ...inv, payments, returns: (inv.returns ?? []).filter((r) => r.return_date <= today),
    })
    if (currentValue <= 0) continue
    const rule = s.investments[inv.id] ?? (COUNT_IN_FULL.includes(inv.category ?? '') ? { how: 'full' as const } : null)
    const counted = !rule || rule.how === 'none' ? 0
      : rule.how === 'full' ? currentValue
        : rule.how === 'long' ? currentValue * (s.longTermShare / 100)
          : rule.amount ?? 0
    held.push({ id: inv.id, name: inv.name, category: inv.category, value: currentValue, atCost: valueIsEstimate, rule, counted: round2(counted) })
  }

  const pure = pureGoldPrice(s)
  const countedGold = s.gold.filter((g) => s.countWorn || !g.worn)
  const gold = round2(countedGold.reduce((t, g) => t + g.grams * (g.karat / 24), 0) * (pure ?? 0))
  const silver = round2(s.silverOwned * (s.silverPrice ?? 0))
  // Below zero means entries are missing, not that the user owes money
  const cash = round2(Math.max(0, s.cash ?? balance ?? 0))

  const assets = [
    { label: 'Cash and bank', amount: cash },
    { label: 'Other cash', amount: s.otherCash },
    { label: 'Gold', amount: gold },
    { label: 'Silver', amount: silver },
    { label: 'Money owed to you', amount: sum(lent.map((l) => l.counted)) },
    { label: 'Investments', amount: sum(held.map((i) => i.counted)) },
    { label: 'Business', amount: s.business },
    { label: 'Other savings', amount: s.otherAssets },
  ].filter((l) => l.amount > 0)
  const deductions = [
    { label: 'Money you owe people', amount: sum(debts.map((d) => d.counted)) },
    { label: 'Bills due now', amount: s.bills },
    { label: 'Loan instalments', amount: s.instalments },
  ].filter((l) => l.amount > 0)

  const totalAssets = sum(assets.map((l) => l.amount))
  const totalDeductions = sum(deductions.map((l) => l.amount))
  const net = round2(Math.max(0, totalAssets - totalDeductions))
  const nisab = nisabOf(s)
  const rateNow = s.year === 'lunar' ? s.lunarRate : s.solarRate
  const isDue = nisab === null ? null : net > 0 && net >= nisab
  const zakat = isDue ? round2(net * rateNow / 100) : 0
  const missingPrices: ZakatResult['missingPrices'] = []
  if (!pure && countedGold.some((g) => g.grams > 0)) missingPrices.push('gold')
  if (!s.silverPrice && s.silverOwned > 0) missingPrices.push('silver')

  return {
    cash, gold, silver, lent, debts, investments: held, assets, deductions, totalAssets, totalDeductions, net, nisab,
    rate: rateNow, missingPrices, undecided: held.filter((i) => !i.rule).length,
    goldOnly: gold > 0 && gold === totalAssets, isDue, zakat, left: round2(Math.max(0, zakat - s.paid)),
  }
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
