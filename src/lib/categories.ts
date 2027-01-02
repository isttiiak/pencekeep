import type { Category } from '@/types/expense.types'

const norm = (s: string) => s.trim().toLowerCase()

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

/** Replaces the database's unique-rule message, which means nothing to a user. */
export function readableCategoryError(error: { code?: string; message: string }, message: string): Error {
  return new Error(error.code === '23505' ? message : error.message)
}
