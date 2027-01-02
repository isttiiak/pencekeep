import { describe, expect, it } from 'vitest'
import { existingGroupName, findSameCategory, readableCategoryError } from './categories'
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

  it('finds the same name only in the same group, and not the category itself', () => {
    expect(findSameCategory(cats, 'groceries ', 'FOOD')?.id).toBe('a')
    expect(findSameCategory(cats, 'Groceries', 'Transport')).toBeUndefined()
    expect(findSameCategory(cats, 'Groceries', 'Food', 'a')).toBeUndefined()
  })

  it('explains a duplicate, and keeps other errors', () => {
    expect(readableCategoryError({ code: '23505', message: 'duplicate key' }, 'Already there').message).toBe('Already there')
    expect(readableCategoryError({ message: 'no connection' }, 'Already there').message).toBe('no connection')
  })
})
