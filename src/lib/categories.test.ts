import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { existingGroupName, findSameCategory, categoryLabel, missingCategories, readableCategoryError } from './categories'
import { DEFAULT_CATEGORIES } from './constants'
import type { Category } from '@/types/expense.types'

const cats = [
  { id: 'a', name: 'Groceries', main_group: 'Food' },
  { id: 'b', name: 'Taxi', main_group: 'Transport' },
] as Category[]

describe('categories', () => {
  it('reuses a group however it is typed', () => {
    expect(existingGroupName(cats, ' food ')).toBe('Food')
    expect(existingGroupName(cats, ' Pets ')).toBe('Pets')
  })

  it('names the group only when it adds something', () => {
    expect(categoryLabel(cats[0])).toBe('Food › Groceries')
    expect(categoryLabel({ name: 'Coffee', main_group: 'Coffee' })).toBe('Coffee')
  })

  it('finds the same name only in the same group, and not the category itself', () => {
    expect(findSameCategory(cats, 'groceries ', 'FOOD')?.id).toBe('a')
    expect(findSameCategory(cats, 'Groceries', 'Transport')).toBeUndefined()
    expect(findSameCategory(cats, 'Groceries', 'Food', 'a')).toBeUndefined()
  })

  it('explains a duplicate, and keeps other errors', () => {
    expect(readableCategoryError({ code: '23505', message: 'duplicate key' }, 'Already there').message).toBe('Already there')
    expect(readableCategoryError({ message: 'no connection' }, 'Already there').message).toBe('no connection')
  })

  it('suggests only what the user has nothing like', () => {
    const own = [
      { name: 'Kacha Bazar', main_group: 'Food', type: 'Expense' },
      { name: 'Flat', main_group: 'Housing', type: 'Expense' },
    ] as Category[]
    const names = (...args: Parameters<typeof missingCategories>) => missingCategories(...args).map((c) => c.name)
    expect(names(own, true)).toEqual(expect.arrayContaining(['Snacks', 'Household', 'Refund']))
    expect(names(own, true)).not.toContain('Groceries')
    expect(names(own, true)).not.toContain('Rent')
    expect(names(own, false)).not.toContain('Refund')
    expect(names([...DEFAULT_CATEGORIES] as unknown as Category[], false)).toEqual(['Travel'])
  })

  it('keeps the starting list the same in the app and the database', () => {
    const sql = readFileSync('supabase/migrations/047_better_default_categories.sql', 'utf8').split('-- Everywhere else')[0]
    const rows = [...sql.matchAll(/\(p_user_id, '([^']+)',\s+'([^']+)',\s+'(\w+)'/g)].map(([, name, main_group, type]) => ({ name, main_group, type }))
    expect(rows).toEqual(DEFAULT_CATEGORIES)
  })
})
