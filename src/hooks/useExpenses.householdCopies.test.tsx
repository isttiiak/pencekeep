// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import ExpenseCard from '@/components/expenses/ExpenseCard'
import { useExpenses } from './useExpenses'
import { useDemoStore } from '@/stores/demoStore'
import type { Transaction } from '@/types/expense.types'

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => vi.fn() }))

const txn = (id: string, over: Partial<Transaction> = {}) => ({
  id, user_id: 'demo', category_id: null, txn_date: '2026-12-05', type: 'Expense', amount: 100,
  description: id, payment_method: null, account: null, created_at: '', ...over,
}) as Transaction

const all = [txn('mine'), txn('share', { shared_expense_id: 'e1' }), txn('payment', { settlement_id: 's1' })]

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
)
let client: QueryClient

describe('household copies made by older versions', () => {
  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    useDemoStore.getState().enterDemo()
    useDemoStore.setState({ transactions: all })
  })
  afterEach(() => useDemoStore.getState().exitDemo())

  it('are left out unless a list asks for them', async () => {
    const { result } = renderHook(() => ({
      counted: useExpenses({ from: null, to: null }).data,
      listed: useExpenses({ from: null, to: null }, { includeHouseholdCopies: true }).data,
    }), { wrapper })
    await waitFor(() => expect(result.current.listed).toHaveLength(3))
    expect(result.current.counted?.map((t) => t.id)).toEqual(['mine'])
  })

  it('are labelled and cannot be repeated', () => {
    const { rerender } = render(<ExpenseCard txn={all[1]} onEdit={vi.fn()} onRepeat={vi.fn()} />, { wrapper })
    expect(screen.getByText('Household · not counted')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Repeat' })).not.toBeInTheDocument()
    rerender(<ExpenseCard txn={all[0]} onEdit={vi.fn()} onRepeat={vi.fn()} />)
    expect(screen.queryByText('Household · not counted')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Repeat' })).toBeInTheDocument()
  })
})
