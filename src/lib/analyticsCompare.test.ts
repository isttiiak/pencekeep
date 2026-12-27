import { describe, expect, it } from 'vitest'
import { compareRanges, comparisonRanges, percentChange } from './analyticsCompare'
import { resolvePeriod } from './analyticsPeriod'
import { buildRangeContext } from './aiRange'
import type { AITransaction } from './aiHouseholdShare'
import { setActiveCurrency } from './utils'

const today = new Date(2026, 11, 28)
const period = (preset: Parameters<typeof resolvePeriod>[0], opts = {}) => resolvePeriod(preset, { today, ...opts })
const ranges = (p: ReturnType<typeof period>, first = '2020-01-01', now = today) =>
  comparisonRanges(p, first, now).map((r) => [r.kind, r.current.from, r.current.to, r.base.from, r.base.to])

let n = 0
const txn = (txn_date: string, amount: number, over: Partial<AITransaction> = {}) => ({
  id: String(n++), user_id: 'u', category_id: 'food', category: { name: 'Food' }, txn_date, type: 'Expense', amount,
  description: 'secret note', payment_method: null, account: null, event_id: null, created_at: '', ...over,
}) as AITransaction

describe('comparisonRanges', () => {
  it('compares a month in progress with the same days', () => {
    expect(ranges(period('this_month'))).toEqual([
      ['previous', '2026-12-01', '2026-12-28', '2026-11-01', '2026-11-28'],
      ['last_year', '2026-12-01', '2026-12-28', '2025-12-01', '2025-12-28'],
    ])
    expect(ranges(period('last_3'))[0]).toEqual(['previous', '2026-10-01', '2026-12-28', '2026-07-01', '2026-09-28'])
  })

  it('compares finished months whole, whatever their length', () => {
    expect(ranges(period('month', { month: '2026-02' }))[0]).toEqual(['previous', '2026-02-01', '2026-02-28', '2026-01-01', '2026-01-31'])
    expect(ranges(period('month', { month: '2026-03' }))[0]).toEqual(['previous', '2026-03-01', '2026-03-31', '2026-02-01', '2026-02-28'])
    // The 30th has no match in February
    const march30 = new Date(2026, 2, 30)
    expect(ranges(resolvePeriod('this_month', { today: march30 }), '2020-01-01', march30)[0][4]).toBe('2026-02-28')
  })

  it('shows twelve months once and never overlaps itself', () => {
    expect(ranges(period('this_year')).map((r) => r[0])).toEqual(['last_year'])
    expect(ranges(period('custom', { from: '2025-01', to: '2026-06' })).map((r) => r[0])).toEqual(['previous'])
  })

  it('leaves out ranges the history does not cover', () => {
    expect(ranges(period('this_month'), '2026-11-20')).toEqual([])
    expect(ranges(period('this_month'), '2026-11-05').map((r) => r[0])).toEqual(['previous'])
    expect(comparisonRanges(period('this_month'), null, today)).toEqual([])
    expect(ranges(period('month', { month: '2027-03' }))).toEqual([])
  })
})

describe('compareRanges', () => {
  it('puts each expense in one group, and the changes add up', () => {
    const c = compareRanges([
      txn('2026-11-10', 300), txn('2026-12-10', 100), txn('2026-11-29', 999),
      txn('2026-12-05', 500, { event_id: 'ev', event: { id: 'ev', name: 'Trip' } as AITransaction['event'] }),
      txn('2026-12-06', 50, { category_id: null, shared_expense_id: 'x', householdName: 'Flat' }),
      txn('2026-12-01', 80, { category_id: 'same', category: { name: 'Same' } as AITransaction['category'] }),
      txn('2026-11-01', 80, { category_id: 'same', category: { name: 'Same' } as AITransaction['category'] }),
      txn('2026-12-02', 1000, { type: 'Income' }),
    ], comparisonRanges(period('this_month'), '2026-11-01', today)[0])
    expect(c.spent).toEqual({ before: 380, now: 730, diff: 350 })
    expect(c.income).toEqual({ before: 0, now: 1000, diff: 1000 })
    expect(c.changes.map((x) => [x.name, x.kind, x.diff])).toEqual([
      ['Trip', 'Event', 500], ['Food', 'Category', -200], ['Flat', 'Your share', 50],
    ])
    expect(c.changes.reduce((s, x) => s + x.diff, 0)).toBe(c.spent.diff)
  })

  it('writes percentages', () => {
    expect([percentChange(0, 5), percentChange(0, 0), percentChange(200, 100), percentChange(1000, 1001)]).toEqual(['New', '0%', '50%', '<1%'])
    expect([percentChange(11071.5, 28.5), percentChange(100, 0), percentChange(100, 199.7)]).toEqual(['>99%', '100%', '100%'])
  })
})

describe('buildRangeContext', () => {
  it('stays short for ten years and never sends single entries', () => {
    setActiveCurrency('BDT')
    const txns: AITransaction[] = []
    for (let y = 2017; y <= 2026; y++) {
      for (let m = 1; m <= 12; m++) {
        for (let c = 0; c < 40; c++) {
          txns.push(txn(`${y}-${String(m).padStart(2, '0')}-05`, 10 + c, { category_id: `c${c}`, category: { name: `Category ${c}` } as AITransaction['category'] }))
        }
        txns.push(txn(`${y}-${String(m).padStart(2, '0')}-06`, 5, { event_id: `e${y}${m}`, event: { name: `Trip ${y} ${m}` } as AITransaction['event'] }))
      }
    }
    const text = buildRangeContext(txns, period('all_time', { firstMonth: '2017-01' }), { today })!
    expect(text.length).toBeLessThan(3500)
    expect(text).not.toContain('secret note')
    expect(text).toContain('2017: spent')
    expect(text).toContain('No earlier period to compare with.')
    expect(buildRangeContext(txns, period('last_12'), { today })!.length).toBeLessThan(3500)
  })

  it('gives finished totals, months without spending and the comparison', () => {
    setActiveCurrency('BDT')
    const text = buildRangeContext([txn('2026-08-01', 100), txn('2026-10-03', 400), txn('2026-12-03', 200)], period('last_3'), { today, expensesOnly: true })!
    expect(text).toMatch(/Total spent: ৳600/)
    expect(text).toMatch(/2026-11: spent ৳0/)
    expect(text).not.toContain('Income')
    expect(buildRangeContext([], period('last_3'), { today })).toBeNull()
  })

  it('ranks months and adds up shares, so the model has nothing to work out', () => {
    setActiveCurrency('BDT')
    const cat = (name: string) => ({ category_id: name, category: { name } as AITransaction['category'] })
    const text = buildRangeContext([
      txn('2026-01-05', 200, cat('A')), txn('2026-03-05', 260, cat('B')), txn('2026-04-05', 300, cat('C')),
      txn('2026-05-05', 100, cat('D')), txn('2026-06-05', 40, cat('E')),
      txn('2026-12-05', 60, { ...cat('F'), shared_expense_id: 'x', householdName: 'Flat' }),
      txn('2026-12-06', 40, { ...cat('F'), shared_expense_id: 'y', householdName: 'Home' }),
    ], period('this_year'), { today })!
    expect(text).toMatch(/Highest first: April 2026 ৳300, March 2026 ৳260, January 2026 ৳200\n/)
    expect(text).toMatch(/Lowest with any spending: June 2026 ৳40\n/)
    expect(text).toContain('Months with no spending: 6 of 12')
    expect(text).toMatch(/Top 3 together: ৳760 \(76%\)\. All other categories together: ৳240 \(24%\)/)
    expect(text).toMatch(/all together ৳100, 10% of the total/)
    expect(text).toMatch(/Spent more than income by: ৳1,000/)
    expect(buildRangeContext([txn('2026-10-02', 5), txn('2026-12-05', 60, cat('A'))], period('this_month'), { today })).toMatch(/A: ৳60 now, nothing in 1 Nov – 28 Nov 2026/)
  })
})
