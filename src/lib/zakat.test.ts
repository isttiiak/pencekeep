import { describe, expect, it } from 'vitest'
import { computeZakat, hijriDate, nextZakatDate, readZakatSettings, type ZakatSettings, type ZakatSources } from './zakat'
import { ZAKAT_REFERENCES } from './zakatReferences'
import type { Investment } from '@/types/investment.types'
import type { PersonWithLedgers } from '@/types/ledger.types'

const TODAY = '2027-01-02'
// Silver nisab: 612.36 g × 200 = 122,472
const settings = (over: Partial<ZakatSettings> = {}) => ({ ...readZakatSettings({}, 'BDT'), silverPrice: 200, silverPriceKarat: 24, goldPriceKarat: 24, ...over })
const run = (over: Partial<ZakatSettings> = {}, sources: Partial<ZakatSources> = {}) =>
  computeZakat(settings(over), { balance: 0, today: TODAY, ...sources })

function person(id: string, type: 'Lent' | 'Debt', entries: [number, string?][], paid = 0): PersonWithLedgers {
  return {
    id, name: id,
    ledgers: entries.map(([total_amount, due_date]) => ({ ledger_type: type, total_amount, due_date: due_date ?? null, start_date: '2026-01-01' })),
    payments: paid ? [{ ledger_type: type, amount: paid, payment_date: '2026-06-01' }] : [],
  } as unknown as PersonWithLedgers
}
const investment = (id: string, category: string, market_value: number) =>
  ({ id, name: id, category, market_value, committed_amount: market_value, start_date: '2026-01-01', payments: [], returns: [] }) as unknown as Investment

describe('computeZakat', () => {
  it('is 2.5% of everything once the minimum is reached, not only the part above it', () => {
    expect(run({}, { balance: 200000 })).toMatchObject({ nisab: 122472, isDue: true, zakat: 5000, left: 5000 })
  })

  it('is due at exactly the minimum and not just below it', () => {
    expect(run({}, { balance: 122472 }).isDue).toBe(true)
    expect(run({}, { balance: 122471.99 })).toMatchObject({ isDue: false, zakat: 0 })
  })

  it('matches the hadith: 5 of 200 dirhams, half of 20 dinars', () => {
    expect(run({ basis: 'amount', nisabAmount: 200 }, { balance: 200 }).zakat).toBe(5)
    expect(run({ basis: 'amount', nisabAmount: 20 }, { balance: 20 }).zakat).toBe(0.5)
  })

  it('says nothing about whether it is due while the price is missing', () => {
    expect(run({ silverPrice: null }, { balance: 900000 })).toMatchObject({ nisab: null, isDue: null, zakat: 0 })
  })

  it('uses the weight, price or amount the user sets', () => {
    expect(run({ silverGrams: 595 }).nisab).toBe(119000)
    expect(run({ basis: 'gold', goldPrice: 11000, goldPriceKarat: 22 }).nisab).toBe(1049760) // 87.48 g at 12,000 for pure gold
    expect(run({ basis: 'amount', nisabAmount: 150000 }).nisab).toBe(150000)
  })

  it('uses the higher rate for a calendar year', () => {
    expect(run({ year: 'solar' }, { balance: 200000 }).zakat).toBe(5154)
    expect(run({ year: 'solar', solarRate: 2.58 }, { balance: 200000 }).zakat).toBe(5160)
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

  it('counts loans still owed, and never more than what is left', () => {
    const persons = [person('a', 'Lent', [[5000]], 2000), person('b', 'Lent', [[4000]])]
    expect(run({}, { persons }).lent.map((l) => l.counted)).toEqual([3000, 4000])
    expect(run({ lent: { a: 4500, b: 0 } }, { persons }).lent.map((l) => l.counted)).toEqual([3000, 0])
  })

  it('takes off debts due within a year, not later ones', () => {
    const later = '2029-01-01'
    expect(run({}, { persons: [person('a', 'Debt', [[1000], [9000, later]])] }).debts[0]).toMatchObject({ total: 10000, suggested: 1000 })
    expect(run({}, { persons: [person('a', 'Debt', [[1000], [9000, later]], 4000)] }).debts[0].suggested).toBe(0)
    expect(run({}, { persons: [person('a', 'Debt', [[1000, '2027-06-01']])] }).debts[0].suggested).toBe(1000)
  })

  it('asks how an investment is held, except for deposits and bonds', () => {
    const investments = [investment('fd', 'Fixed Deposit', 1000), investment('st', 'Stocks', 1000), investment('re', 'Real Estate', 1000)]
    expect(run({}, { investments })).toMatchObject({ undecided: 2, totalAssets: 1000 })
    const chosen = run({ investments: { st: { how: 'long' }, re: { how: 'none' }, fd: { how: 'amount', amount: 900 } } }, { investments })
    expect(chosen).toMatchObject({ undecided: 0, totalAssets: 1150 })
  })

  it('counts what people without an account type in', () => {
    const typed = { otherLent: 1000, otherInvestments: 2000, otherLongTerm: 4000, otherDebts: 500 }
    expect(run(typed, { balance: null })).toMatchObject({ totalAssets: 4000, totalDeductions: 500, net: 3500 })
    expect(readZakatSettings({ ...settings(typed) }, 'USD')).toMatchObject({ otherLent: 0, otherInvestments: 0, otherLongTerm: 0, otherDebts: 0 })
  })

  it('takes off bills and what was already paid, and never goes below zero', () => {
    expect(run({ bills: 50000, paid: 1000 }, { balance: 250000 })).toMatchObject({ net: 200000, zakat: 5000, left: 4000 })
    expect(run({ paid: 9000 }, { balance: 200000 }).left).toBe(0)
    expect(run({ bills: 500 }, { balance: 100 }).net).toBe(0)
  })

  it('uses the amount the user typed instead of the balance, and ignores one below zero', () => {
    expect(run({ cash: 300 }, { balance: 100 }).cash).toBe(300)
    expect(run({}, { balance: -50 }).cash).toBe(0)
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
    const saved = settings({ basis: 'gold', goldPrice: 9, otherCash: 50, gold: [{ karat: 22, grams: 5, worn: true }] })
    expect(readZakatSettings(saved, 'USD')).toMatchObject({
      currency: 'USD', basis: 'gold', goldPrice: null, silverPrice: null, otherCash: 0, gold: [{ grams: 5 }],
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
