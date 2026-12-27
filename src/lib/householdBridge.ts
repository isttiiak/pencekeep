import type { Transaction } from '@/types/expense.types'

// Household money never counts as personal spending or income. Older versions
// could copy a share or a payment into personal expenses: those rows stay in the
// list, labelled, but no total, budget or email counts them.
export function isHouseholdCopy(t: Pick<Transaction, 'shared_expense_id' | 'settlement_id'>): boolean {
  return Boolean(t.shared_expense_id || t.settlement_id)
}

/**
 * Returns true only when both currency codes are non-empty and match
 * case-insensitively, so amounts in different currencies are never added up.
 */
export function isCurrencyCompatible(householdCurrency: string, activeCurrency: string): boolean {
  const hh = householdCurrency.trim().toUpperCase()
  const active = activeCurrency.trim().toUpperCase()
  return hh.length > 0 && active.length > 0 && hh === active
}
