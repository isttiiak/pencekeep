import { describe, expect, it } from 'vitest'
import { mergeHouseholdShares, spendingSources, type HouseholdShareData } from './aiHouseholdShare'
import type { Transaction } from '@/types/expense.types'

const txn = (over: Partial<Transaction>): Transaction => ({
  id: 't', user_id: 'u', category_id: null, txn_date: '2026-12-05', type: 'Expense', amount: 100,
  description: null, payment_method: null, account: null, created_at: '', ...over,
})

const data: HouseholdShareData = {
  households: [
    { id: 'h1', name: 'Flat 4B', currency: 'BDT' },
    { id: 'h2', name: 'London', currency: 'GBP' },
  ],
  shares: [
    { expenseId: 'rent', householdId: 'h1', date: '2026-12-01', description: 'Rent', category: 'Rent', share: 5000 },
    { expenseId: 'gas', householdId: 'h1', date: '2026-12-03', description: 'Gas', category: null, share: 300 },
    { expenseId: 'tea', householdId: 'h2', date: '2026-12-04', description: 'Tea', category: 'Food', share: 4 },
    { expenseId: 'zero', householdId: 'h1', date: '2026-12-04', description: 'Not mine', category: null, share: 0 },
  ],
}
const total = (txns: Transaction[]) => txns.reduce((s, t) => s + t.amount, 0)

describe('mergeHouseholdShares', () => {
  it('adds each share once, whether or not it was copied, and skips other currencies and zero shares', () => {
    const merged = mergeHouseholdShares([txn({ id: 'a', amount: 5000, shared_expense_id: 'rent' })], data, { currency: 'BDT' })
    expect(total(merged)).toBe(5300)
    expect(merged.map((t) => t.shared_expense_id)).toEqual(['gas', 'rent'])
    expect(total(mergeHouseholdShares([], data, { currency: 'BDT' }))).toBe(5300)
  })

  it('never counts copied payments, with or without household data', () => {
    const txns = [txn({ id: 'a', settlement_id: 's1' }), txn({ id: 'b', amount: 70, type: 'Income', settlement_id: 's2' }), txn({ id: 'c', amount: 10 })]
    expect(total(mergeHouseholdShares(txns, data, { currency: 'BDT' }))).toBe(5310)
    expect(total(mergeHouseholdShares(txns, undefined, { currency: 'BDT' }))).toBe(10)
  })

  it('respects the date range', () => {
    expect(mergeHouseholdShares([], data, { currency: 'BDT', from: '2026-12-04', to: '2026-12-31' })).toEqual([])
  })

  it('masks household names', () => {
    const merged = mergeHouseholdShares([], data, { currency: 'BDT', maskContacts: true })
    expect(JSON.stringify(merged)).not.toContain('Flat 4B')
    expect(merged.every((t) => t.householdName === 'Household 1')).toBe(true)
  })
})

describe('spendingSources', () => {
  it('splits every expense into exactly one source', () => {
    const merged = mergeHouseholdShares(
      [txn({ id: 'p', amount: 50 }), txn({ id: 'e', amount: 20, event_id: 'ev', event: { name: 'Trip' } as never })],
      data,
      { currency: 'BDT' },
    )
    expect(spendingSources(merged)).toEqual({
      personal: 50,
      events: [{ name: 'Trip', amount: 20 }],
      households: [{ name: 'Flat 4B', amount: 5300 }],
      total: 5370,
    })
  })
})
