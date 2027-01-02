import { describe, expect, it } from 'vitest'
import { buildCategoryIndex, byUse, descriptionWords, suggestCategory } from '@/lib/categorySuggest'

const categories = [
  { id: 'food', name: 'Food', type: 'Expense' as const },
  { id: 'coffee', name: 'Coffee', type: 'Expense' as const },
  { id: 'ride', name: 'Uber/Pathao', type: 'Expense' as const },
  { id: 'others', name: 'Others', type: 'Expense' as const },
  { id: 'salary', name: 'Salary', type: 'Income' as const },
]
const txn = (description: string, category_id: string | null, type: 'Expense' | 'Income' = 'Expense') => ({ description, category_id, type })
const guess = (text: string, history: ReturnType<typeof txn>[], type: 'Expense' | 'Income' = 'Expense') =>
  suggestCategory(text, type, categories, buildCategoryIndex(history))

describe('byUse', () => {
  it('puts recent habits before old ones, and counts entries with no description', () => {
    const at = (category_id: string, txn_date: string) => ({ type: 'Expense' as const, category_id, description: null, txn_date })
    const index = buildCategoryIndex([
      at('others', '2026-01-01'), at('others', '2026-01-02'), at('others', '2026-01-03'), at('coffee', '2026-12-01'), at('coffee', '2026-12-02'), at('ride', '2026-12-03'),
    ])
    expect(byUse(categories, index).map((c) => c.id)).toEqual(['coffee', 'ride', 'others', 'food', 'salary'])
  })
})

describe('suggestCategory', () => {
  it('reuses the category of the same description, ignoring case and spacing', () => {
    expect(guess('  lunch  AT office', [txn('Lunch at office', 'food')])).toBe('food')
  })

  it('learns from words once they appear in two entries', () => {
    expect(guess('Shohoz to Banani', [txn('Shohoz home', 'ride')])).toBeNull()
    expect(guess('Shohoz to Banani', [txn('Shohoz home', 'ride'), txn('Shohoz office', 'ride')])).toBe('ride')
  })

  it("puts the user's own habit above what a word usually means", () => {
    expect(guess('Pathao to Gulshan', [])).toBe('ride')
    expect(guess('Pathao to Gulshan', [txn('Pathao home', 'others'), txn('Pathao office', 'others')])).toBe('others')
    expect(guess('chicken burger', [txn('Chicken burger Rafi', 'others'), txn('Chicken burger x2', 'others')])).toBe('others')
  })

  it('does not take a place or a brand for the thing that was bought', () => {
    const rides = [txn('Pathao to Banani', 'ride'), txn('Uber to Banani', 'ride'), txn('Pathao home', 'ride')]
    expect(guess('Dinner at Banani', rides)).toBe('food')
    expect(guess('Pathao Food order', rides)).toBe('food')
  })

  it('stays quiet when past entries disagree', () => {
    expect(guess('Shwapno', [txn('Shwapno', 'food'), txn('Shwapno', 'others')])).toBeNull()
  })

  it('works with Bengali text', () => {
    expect(descriptionWords('দুপুরের খাবার 250')).toEqual(['দুপুরের', 'খাবার'])
    expect(guess('রাতের খাবার', [txn('দুপুরের খাবার', 'food'), txn('সকালের খাবার', 'food')])).toBe('food')
  })

  it('falls back to a category named in the text', () => {
    expect(guess('coffee with Rahim', [])).toBe('coffee')
    expect(guess('others', [])).toBeNull()
  })

  it('never crosses types or suggests a category that is gone', () => {
    expect(guess('Bonus', [txn('Bonus', 'salary', 'Income')])).toBeNull()
    expect(guess('Bonus', [txn('Bonus', 'salary', 'Income')], 'Income')).toBe('salary')
    expect(guess('Netflix', [txn('Netflix', 'deleted')])).toBeNull()
  })
})
