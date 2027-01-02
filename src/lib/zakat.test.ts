import { describe, expect, it } from 'vitest'
import { computeZakat, hijriDate, nextZakatDate, readZakatSettings, pencekeepAmounts, type PencekeepSources, type ZakatSettings } from './zakat'
import { ZAKAT_REFERENCES } from './zakatReferences'
import type { HouseholdHubSummary } from '@/types/household.types'
import type { PersonWithLedgers } from '@/types/ledger.types'

const TODAY = '2027-01-02'
// Silver nisab: 612.36 g × 200 = 122,472
const settings = (over: Partial<ZakatSettings> = {}) => ({ ...readZakatSettings({}, 'BDT'), silverPrice: 200, silverPriceKarat: 24, goldPriceKarat: 24, ...over })
const run = (over: Partial<ZakatSettings> = {}) => computeZakat(settings(over))

function person(id: string, type: 'Lent' | 'Debt', entries: [number, string?][], paid = 0): PersonWithLedgers {
  return {
    id, name: id,
    ledgers: entries.map(([total_amount, due_date]) => ({ ledger_type: type, total_amount, due_date: due_date ?? null, start_date: '2026-01-01' })),
    payments: paid ? [{ ledger_type: type, amount: paid, payment_date: '2026-06-01' }] : [],
  } as unknown as PersonWithLedgers
}

describe('computeZakat', () => {
  it('is 2.5% of everything once the minimum is reached, not only the part above it', () => {
    expect(run({ cash: 200000 })).toMatchObject({ nisab: 122472, isDue: true, zakat: 5000, left: 5000 })
  })

  it('is due at exactly the minimum and not just below it', () => {
    expect(run({ cash: 122472 }).isDue).toBe(true)
    expect(run({ cash: 122471.99 })).toMatchObject({ isDue: false, zakat: 0 })
  })

  it('matches the hadith: 5 of 200 dirhams, half of 20 dinars', () => {
    expect(run({ basis: 'amount', nisabAmount: 200, cash: 200 }).zakat).toBe(5)
    expect(run({ basis: 'amount', nisabAmount: 20, cash: 20 }).zakat).toBe(0.5)
  })

  it('says nothing about whether it is due while the price is missing', () => {
    expect(run({ silverPrice: null, cash: 900000 })).toMatchObject({ nisab: null, isDue: null, zakat: 0 })
  })

  it('uses the weight, price or amount the user sets', () => {
    expect(run({ silverGrams: 595 }).nisab).toBe(119000)
    expect(run({ basis: 'gold', goldPrice: 11000, goldPriceKarat: 22 }).nisab).toBe(1049760) // 87.48 g at 12,000 for pure gold
    expect(run({ basis: 'amount', nisabAmount: 150000 }).nisab).toBe(150000)
  })

  it('uses the higher rate for a calendar year', () => {
    expect(run({ year: 'solar', cash: 200000 }).zakat).toBe(5154)
    expect(run({ year: 'solar', solarRate: 2.58, cash: 200000 }).zakat).toBe(5160)
  })

  it('counts gold by purity, and worn jewellery only if chosen', () => {
    const gold = [{ karat: 24, grams: 10, worn: false }, { karat: 18, grams: 10, worn: true }]
    expect(run({ gold, goldPrice: 1000 })).toMatchObject({ gold: 17500, goldOnly: true })
    expect(run({ gold, goldPrice: 1000, countWorn: false }).gold).toBe(10000)
    expect(run({ gold }).missingPrices).toEqual(['gold'])
  })

  it('turns every price and every piece into pure metal', () => {
    // BAJUS quotes silver at 22 karat: 3,208 a bhori is 3,499.64 for pure, and the minimum is 52.5 bhori of pure silver
    expect(run({ silverPrice: 3208 / 11.664, silverPriceKarat: 22 }).nisab).toBe(183730.91)
    expect(run({ basis: 'gold', goldPrice: 198405 / 11.664, goldPriceKarat: 22 }).nisab).toBe(1623313.64)
    // The same silver is worth the same whichever purity its price was quoted for
    const silver = [{ karat: 22.2, grams: 100 }, { karat: 24, grams: 10 }]
    expect(run({ silver }).silver).toBe(20500)
    expect(run({ silver, silverPrice: 200 * 0.925, silverPriceKarat: 22.2 }).silver).toBe(20500)
    expect(run({ silver, silverPrice: null }).missingPrices).toEqual(['silver'])
  })

  it('matches the minimums published for Pakistan', () => {
    expect(run({ silverPrice: 4702 / 11.664 }).nisab).toBe(246855)
    expect(run({ basis: 'gold', goldPrice: 380136 / 11.664 }).nisab).toBe(2851020)
  })

  it('counts loans, investments and debts as typed', () => {
    const typed = { otherLent: 1000, otherInvestments: 2000, otherLongTerm: 4000, otherDebts: 500 }
    expect(run(typed)).toMatchObject({ totalAssets: 4000, totalDeductions: 500, net: 3500 })
    expect(readZakatSettings({ ...settings(typed) }, 'USD')).toMatchObject({ otherLent: 0, otherInvestments: 0, otherLongTerm: 0, otherDebts: 0 })
  })

  it('takes off bills and what was already paid, and never goes below zero', () => {
    expect(run({ bills: 50000, paid: 1000, cash: 250000 })).toMatchObject({ net: 200000, zakat: 5000, left: 4000 })
    expect(run({ paid: 9000, cash: 200000 }).left).toBe(0)
    expect(run({ bills: 500, cash: 100 }).net).toBe(0)
  })

  it('adds and takes off the user’s own lines', () => {
    const extra = [{ name: 'Savings group', amount: 3000, takeOff: false }, { name: ' ', amount: 1000, takeOff: true }]
    expect(run({ extra })).toMatchObject({
      net: 2000, assets: [{ label: 'Savings group', amount: 3000 }], deductions: [{ label: 'Your own line', amount: 1000 }],
    })
  })
})

describe('pencekeepAmounts', () => {
  const mine = (over: Partial<PencekeepSources> = {}) => pencekeepAmounts({ balance: null, currency: 'BDT', today: TODAY, ...over })

  it('adds up what is left of loans, and only debts due within a year', () => {
    const later = '2029-01-01'
    expect(mine({ persons: [person('a', 'Lent', [[5000]], 2000), person('b', 'Lent', [[4000]])] }).lent).toBe(7000)
    expect(mine({ persons: [person('a', 'Debt', [[1000], [9000, later]])] }).debts).toBe(1000)
    expect(mine({ persons: [person('a', 'Debt', [[1000], [9000, later]], 4000)] }).debts).toBe(0)
    expect(mine({ persons: [person('a', 'Debt', [[1000, '2027-06-01']])] }).debts).toBe(1000)
  })

  it('leaves out households in another currency, and a balance below zero', () => {
    const home = (currency: string, myBalance: number) => ({ household: { currency, status: 'active' }, myBalance }) as unknown as HouseholdHubSummary
    expect(mine({ balance: -50, households: [home('BDT', 300), home('BDT', -100), home('USD', 900)] })).toEqual({ cash: 0, lent: 300, debts: 100 })
  })
})

describe('readZakatSettings', () => {
  it('keeps the rest when one value is broken', () => {
    expect(readZakatSettings({ currency: 'BDT', basis: 'copper', silverPrice: 234, lunarRate: 'x' }, 'BDT'))
      .toMatchObject({ basis: 'silver', silverPrice: 234, lunarRate: 2.5 })
    expect(readZakatSettings(null, 'BDT')).toMatchObject({ currency: 'BDT', silverGrams: 612.36, silverPriceKarat: 22, goldPriceKarat: 22 })
    expect(readZakatSettings(null, 'GBP')).toMatchObject({ silverPriceKarat: 24, goldPriceKarat: 24 })
  })

  it('drops amounts in another currency and keeps the rules', () => {
    const saved = settings({ basis: 'gold', goldPrice: 9, cash: 50, gold: [{ karat: 22, grams: 5, worn: true }] })
    expect(readZakatSettings(saved, 'USD')).toMatchObject({
      currency: 'USD', basis: 'gold', goldPrice: null, silverPrice: null, cash: 0, gold: [{ grams: 5 }],
    })
  })
})

describe('dates', () => {
  it('shows the Islamic date and finds the next one', () => {
    expect(hijriDate('2027-02-08')).toMatch(/^1 Ramadan 1448/)
    const next = nextZakatDate('2026-02-18', 'lunar', TODAY)
    expect(hijriDate(next).split(' ').slice(0, 2)).toEqual(hijriDate('2026-02-18').split(' ').slice(0, 2))
    expect(next > TODAY && next < '2027-03-01').toBe(true)
    expect(nextZakatDate('2026-02-18', 'solar', TODAY)).toBe('2027-02-18')
    expect(nextZakatDate('2024-02-29', 'solar', TODAY)).toBe('2027-02-28')
  })
})

it('has a safe, unique link for every reference', () => {
  const urls = Object.values(ZAKAT_REFERENCES).map((r) => r.url)
  expect(new Set(urls).size).toBe(urls.length)
  expect(urls.every((u) => u.startsWith('https://'))).toBe(true)
})
