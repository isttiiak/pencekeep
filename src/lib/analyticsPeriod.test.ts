import { describe, expect, it } from 'vitest'
import {
  averageMonths, buildSpendBuckets, buildTrend, elapsedDays, resolvePeriod, spendByDate, sumAmounts, topWithRest,
} from './analyticsPeriod'
import type { Transaction } from '@/types/expense.types'

const today = new Date(2026, 11, 28)
const txn = (txn_date: string, amount: number, type: 'Expense' | 'Income' = 'Expense') =>
  ({ id: `${txn_date}-${amount}`, txn_date, amount, type }) as Transaction

describe('resolvePeriod', () => {
  it.each([
    ['this_month', '2026-12-01', '2026-12-31', 1],
    ['last_month', '2026-11-01', '2026-11-30', 1],
    ['last_3', '2026-10-01', '2026-12-31', 3],
    ['last_6', '2026-07-01', '2026-12-31', 6],
    ['last_12', '2026-01-01', '2026-12-31', 12],
    ['this_year', '2026-01-01', '2026-12-31', 12],
  ] as const)('%s', (preset, from, to, months) => {
    const p = resolvePeriod(preset, { today })
    expect([p.from, p.to, p.months.length]).toEqual([from, to, months])
  })

  it('crosses a year boundary', () => {
    const p = resolvePeriod('last_3', { today: new Date(2027, 0, 31) })
    expect([p.from, p.to]).toEqual(['2026-11-01', '2027-01-31'])
  })

  it('runs all time from the first entry to this month', () => {
    expect(resolvePeriod('all_time', { today, firstMonth: '2024-03' }).from).toBe('2024-03-01')
    expect(resolvePeriod('all_time', { today, firstMonth: null }).from).toBe('2026-12-01')
    expect(resolvePeriod('all_time', { today, firstMonth: '2027-02' }).months).toEqual(['2026-12'])
  })

  it('accepts a custom range in either order and ends February correctly', () => {
    const p = resolvePeriod('custom', { today, from: '2024-02', to: '2023-12' })
    expect([p.from, p.to]).toEqual(['2023-12-01', '2024-02-29'])
  })
})

describe('averages', () => {
  it('leaves out the month in progress and months before the first entry', () => {
    const p = resolvePeriod('last_6', { today })
    expect(averageMonths(p, '2026-10', today)).toEqual(['2026-10', '2026-11'])
    expect(averageMonths(p, '2026-12', today)).toEqual(['2026-12'])
  })

  it('counts days only up to today', () => {
    expect(elapsedDays(resolvePeriod('this_month', { today }), '2020-01', today)).toBe(28)
    expect(elapsedDays(resolvePeriod('last_month', { today }), '2020-01', today)).toBe(30)
    expect(elapsedDays(resolvePeriod('last_3', { today }), '2026-11', today)).toBe(58)
  })
})

describe('buildTrend', () => {
  const txns = [txn('2026-09-05', 100), txn('2026-11-05', 50), txn('2026-11-06', 10, 'Income')]

  it('shows a month with no entries as zero', () => {
    expect(buildTrend(txns, resolvePeriod('last_6', { today }), '2026-09', today)).toEqual([
      { month: '2026-09', Expense: 100, Income: 0 },
      { month: '2026-10', Expense: 0, Income: 0 },
      { month: '2026-11', Expense: 50, Income: 10 },
      { month: '2026-12', Expense: 0, Income: 0 },
    ])
  })

  it('ends a single month at that month', () => {
    const p = resolvePeriod('month', { today, month: '2026-10' })
    expect(buildTrend(txns, p, '2026-09', today).map((d) => d.month)).toEqual(['2026-09', '2026-10'])
  })
})

describe('topWithRest', () => {
  it('keeps the full total when there are many categories', () => {
    const amounts = Object.fromEntries(Array.from({ length: 13 }, (_, i) => [`c${i}`, 13 - i]))
    const out = topWithRest(amounts, 10)
    expect(out).toHaveLength(10)
    expect(out[9]).toEqual({ name: '4 smaller categories', value: 10 })
    expect(out.reduce((s, r) => s + r.value, 0)).toBe(91)
  })

  it('leaves ten or fewer alone', () => {
    expect(topWithRest({ a: 1, b: 2 })).toEqual([{ name: 'b', value: 2 }, { name: 'a', value: 1 }])
  })
})

describe('buildSpendBuckets', () => {
  const txns = [txn('2026-10-01', 5), txn('2026-10-31', 7), txn('2026-11-01', 11), txn('2026-12-28', 13), txn('2026-12-28', 99, 'Income')]
  const total = sumAmounts(txns, 'Expense')

  it.each(['last_3', 'last_6', 'last_12'] as const)('%s bars add up to the total', (preset) => {
    const bars = buildSpendBuckets(spendByDate(txns), resolvePeriod(preset, { today }), '2026-10', today)
    expect(bars.reduce((s, b) => s + b.amount, 0)).toBe(total)
  })

  it('splits weeks on Sunday and stops at today', () => {
    const bars = buildSpendBuckets(spendByDate(txns), resolvePeriod('last_3', { today }), '2026-10', today)
    expect(bars[0]).toMatchObject({ key: '2026-10-01', amount: 5 })
    expect(bars[1].key).toBe('2026-10-04')
    expect(bars.at(-1)).toMatchObject({ key: '2026-12-27', amount: 13 })
  })

  it('has one bar per day for a single month', () => {
    expect(buildSpendBuckets(spendByDate(txns), resolvePeriod('last_month', { today }), null, today)).toHaveLength(30)
  })
})
