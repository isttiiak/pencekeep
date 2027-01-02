// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import CategoryCombobox from './CategoryCombobox'
import MergeCategoriesModal from './MergeCategoriesModal'
import { useDemoStore } from '@/stores/demoStore'
import type { Category } from '@/types/expense.types'

const demo = () => useDemoStore.getState()
const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>)

describe('tidying categories', () => {
  beforeEach(() => demo().enterDemo())
  afterEach(() => demo().exitDemo())

  it('moves entries, rules and nothing else into the category that is kept', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const categories = demo().categories
    const before = demo().transactions.length
    const moving = demo().transactions.filter((t) => t.category_id === 'c2' || t.category_id === 'c7').length
    const food = demo().transactions.filter((t) => t.category_id === 'c1').length
    const foodBudget = demo().budgets.find((b) => b.category_id === 'c1')
    wrap(<MergeCategoriesModal from={categories.find((c) => c.id === 'c2')!} categories={categories} onClose={onClose} />)

    expect(screen.queryByText('Income › Salary')).not.toBeInTheDocument()
    expect(screen.queryByText(/Hotel/)).not.toBeInTheDocument()
    await user.click(screen.getByLabelText(/Uber\/Pathao/))
    await user.selectOptions(screen.getByLabelText('Keep this category'), 'Food')
    expect(await screen.findByText(new RegExp(`^${moving} entries move to Food`))).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Merge 2 into Food' }))

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(demo().categories.some((c) => c.id === 'c2' || c.id === 'c7')).toBe(false)
    expect(demo().transactions).toHaveLength(before)
    expect(demo().transactions.filter((t) => t.category_id === 'c1' && t.category?.name === 'Food')).toHaveLength(food + moving)
    expect(demo().budgets.find((b) => b.category_id === 'c1')).toEqual(foodBudget)
    expect(demo().budgets.some((b) => b.category_id === 'c2')).toBe(false)
  })

  it('shows the most used categories first once the list is long', async () => {
    const user = userEvent.setup()
    const own = demo().categories.filter((c) => !c.event_id && c.type === 'Expense')
    const extra = ['A', 'B', 'C', 'D'].map((n): Category => ({ ...own[0], id: n, name: `Unused ${n}`, main_group: 'Other' }))
    const onChange = vi.fn()
    wrap(<CategoryCombobox value="" onChange={onChange} categories={[...extra, ...own]} txnType="Expense" />)
    await user.click(screen.getByRole('button', { name: /Select category/ }))
    const top = await screen.findByRole('group', { name: 'Most used' })
    expect(within(top).getAllByRole('button')[0]).toHaveTextContent('Food')
    expect(within(top).queryByText(/Unused/)).not.toBeInTheDocument()
    await user.type(screen.getByPlaceholderText('Search categories…'), 'unused')
    expect(screen.queryByRole('group', { name: 'Most used' })).not.toBeInTheDocument()
  })
})
