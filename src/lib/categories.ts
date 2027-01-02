import { LOCAL_CATEGORIES } from '@/lib/constants'
import type { Category } from '@/types/expense.types'

const norm = (s: string) => s.trim().toLowerCase()

/** "Food › Groceries", but plain "Coffee" when the group has the same name. */
export function categoryLabel(c: Pick<Category, 'name' | 'main_group'>, separator = ' › '): string {
  return norm(c.name) === norm(c.main_group) ? c.name : `${c.main_group}${separator}${c.name}`
}

/** The group as it is already written ("food" → "Food"), so a typed name doesn't start a second one. */
export function existingGroupName(categories: Category[], group: string): string {
  return categories.find((c) => norm(c.main_group) === norm(group))?.main_group ?? group.trim()
}

/** Another category with the same name in the same group, ignoring case. */
export function findSameCategory(
  categories: Category[], name: string, group: string, exceptId?: string,
): Category | undefined {
  return categories.find((c) => c.id !== exceptId && norm(c.name) === norm(name) && norm(c.main_group) === norm(group))
}

// Common categories an account may be missing, because the starting list changed
// (047, 050) after it was made or because they were deleted. `covered` finds one the
// user already has under another name.
const SUGGESTIONS: (Pick<Category, 'name' | 'main_group' | 'type'> & { covered: RegExp })[] = [
  { name: 'Groceries',                main_group: 'Food',          type: 'Expense', covered: /grocer|bazar|bazaar/i },
  { name: 'Snacks',                   main_group: 'Food',          type: 'Expense', covered: /snack|snak/i },
  { name: 'Rent',                     main_group: 'Housing',       type: 'Expense', covered: /\brent\b|housing/i },
  { name: 'Household',                main_group: 'Household',     type: 'Expense', covered: /household|\bhome\b|cleaning/i },
  { name: 'Electricity, Gas & Water', main_group: 'Utility',       type: 'Expense', covered: /electric/i },
  { name: 'Travel',                   main_group: 'Transport',     type: 'Expense', covered: /travel|holiday|vacation/i },
  { name: 'Personal Care',            main_group: 'Personal Care', type: 'Expense', covered: /personal care|beauty|toiletr|cosmetic/i },
  { name: 'Subscriptions',            main_group: 'Subscriptions', type: 'Expense', covered: /subscri/i },
  { name: 'Family Support',           main_group: 'Giving',        type: 'Expense', covered: /family|parents/i },
  { name: 'Insurance',                main_group: 'Insurance',     type: 'Expense', covered: /insurance/i },
  { name: 'Freelance',                main_group: 'Income',        type: 'Income',  covered: /freelanc/i },
  { name: 'Refund',                   main_group: 'Income',        type: 'Income',  covered: /refund|cash ?back/i },
]

// The same for the country's own ones
const LOCAL_COVERED: Record<string, RegExp> = {
  'Auto Rickshaw': /rick?sha|\bauto\b/i, 'Rickshaw Fare': /rick?sha/i, 'House Help': /house ?help|maid|domestic/i,
  'Council Tax': /council/i, 'Car & Parking': /\bcar\b|parking|vehicle/i, 'Visa & Documents': /visa|immigration/i,
}

/** Common categories the user has nothing like yet. */
export function missingCategories(categories: Category[], withIncome: boolean, currency?: string) {
  const local = LOCAL_CATEGORIES
    .filter((c) => currency && c.currencies.includes(currency))
    .map(({ name, main_group }) => ({ name, main_group, type: 'Expense' as const, covered: LOCAL_COVERED[name] }))
  return [...local, ...SUGGESTIONS]
    .filter((s) => (withIncome || s.type === 'Expense')
      && !categories.some((c) => c.type === s.type && (s.covered.test(c.name) || s.covered.test(c.main_group))))
    .map(({ name, main_group, type }) => ({ name, main_group, type }))
}

/** Replaces the database's unique-rule message, which means nothing to a user. */
export function readableCategoryError(error: { code?: string; message: string }, message: string): Error {
  return new Error(error.code === '23505' ? message : error.message)
}
