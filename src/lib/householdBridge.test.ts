import { describe, expect, it } from 'vitest'
import { isCurrencyCompatible, isHouseholdCopy } from './householdBridge'
import { useDemoStore } from '@/stores/demoStore'
import { DEMO_HOUSEHOLD, DEMO_MEMBER_ID } from '@/lib/demoHousehold'

describe('isCurrencyCompatible', () => {
  it('matches equal currencies case-insensitively with whitespace trimmed', () => {
    expect(isCurrencyCompatible('BDT', 'BDT')).toBe(true)
    expect(isCurrencyCompatible(' bdt ', 'BDT')).toBe(true)
    expect(isCurrencyCompatible('GBP', 'gbp')).toBe(true)
  })

  it('returns false for mismatched or empty currencies', () => {
    expect(isCurrencyCompatible('GBP', 'BDT')).toBe(false)
    expect(isCurrencyCompatible('', 'BDT')).toBe(false)
    expect(isCurrencyCompatible('BDT', '  ')).toBe(false)
  })
})

describe('isHouseholdCopy', () => {
  it('is true for a copied share or payment, and false for a normal entry', () => {
    expect(isHouseholdCopy({ shared_expense_id: 'e1' })).toBe(true)
    expect(isHouseholdCopy({ shared_expense_id: null, settlement_id: 's1' })).toBe(true)
    expect(isHouseholdCopy({ shared_expense_id: null, settlement_id: null })).toBe(false)
    expect(isHouseholdCopy({})).toBe(false)
  })
})

describe('demoStore household personal link lifecycle', () => {
  it('returns IDs, preserves link columns on transactions, and clears links on delete', () => {
    const store = useDemoStore.getState()
    store.enterDemo()
    const hhId = store.createHousehold({ name: 'Dhaka Flat', currency: 'BDT' })
    const expenseId = store.saveSharedExpense({
      household_id: hhId,
      paid_by: DEMO_MEMBER_ID,
      amount: 1000,
      description: 'Internet bill',
      category: 'Utilities',
      expense_date: '2026-10-10',
      notes: null,
      splits: [{ member_id: DEMO_MEMBER_ID, share: 1000 }],
    })
    expect(expenseId).toBeTruthy()

    const settlementId = store.saveSettlement({
      household_id: hhId,
      from_member: DEMO_MEMBER_ID,
      to_member: 'demo-m2',
      amount: 500,
      settled_on: '2026-10-11',
      note: null,
    })
    expect(settlementId).toBeTruthy()

    store.addTransaction({
      id: 'txn-se',
      user_id: 'demo',
      type: 'Expense',
      amount: 1000,
      category_id: 'c8',
      description: 'Internet bill (Household: Dhaka Flat)',
      txn_date: '2026-10-10',
      payment_method: null,
      account: null,
      event_id: null,
      shared_expense_id: expenseId,
      settlement_id: null,
      created_at: '',
    })
    store.addTransaction({
      id: 'txn-st',
      user_id: 'demo',
      type: 'Expense',
      amount: 500,
      category_id: 'c8',
      description: 'Settled with Sara (Household: Dhaka Flat)',
      txn_date: '2026-10-11',
      payment_method: null,
      account: null,
      event_id: null,
      shared_expense_id: null,
      settlement_id: settlementId,
      created_at: '',
    })

    store.updateTransaction('txn-se', { amount: 1200 })
    const updatedSe = useDemoStore.getState().transactions.find((t) => t.id === 'txn-se')
    expect(updatedSe?.amount).toBe(1200)
    expect(updatedSe?.shared_expense_id).toBe(expenseId)

    store.deleteSharedExpense({ id: expenseId, householdId: hhId })
    const afterDeleteExpense = useDemoStore.getState().transactions.find((t) => t.id === 'txn-se')
    expect(afterDeleteExpense).toBeDefined()
    expect(afterDeleteExpense?.shared_expense_id).toBeNull()

    store.deleteSettlement({ id: settlementId, householdId: hhId })
    const afterDeleteSettlement = useDemoStore.getState().transactions.find((t) => t.id === 'txn-st')
    expect(afterDeleteSettlement).toBeDefined()
    expect(afterDeleteSettlement?.settlement_id).toBeNull()

    // Ensure seed household wasn't touched
    expect(useDemoStore.getState().households[DEMO_HOUSEHOLD.household.id]).toBeDefined()

    store.exitDemo()
  })
})
