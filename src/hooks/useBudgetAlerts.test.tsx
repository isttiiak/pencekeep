// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useBudgetAlerts, useBudgetWarnings } from './useBudgetAlerts'
import { useCreateExpense } from './useExpenses'
import { toISODateString } from '@/lib/utils'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'

const navigate = vi.fn()
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }))

beforeEach(() => {
  useDemoStore.getState().enterDemo()
  useUIStore.setState({ toasts: [] })
})
afterEach(() => useDemoStore.getState().exitDemo())

const warnings = () => useUIStore.getState().toasts.filter((t) => t.type === 'warning').map((t) => t.message)

it('says so once when an entry reaches a budget, not when the app opens', async () => {
  const today = toISODateString(new Date())
  const old = { ...useDemoStore.getState().transactions[0], type: 'Expense' as const, txn_date: today, event_id: null }
  useDemoStore.setState({
    transactions: [{ ...old, id: 'food', category_id: 'c1', amount: 4900 }, { ...old, id: 'coffee', category_id: 'c2', amount: 100 }],
  })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const { result } = renderHook(() => {
    useBudgetWarnings()
    return { state: useBudgetAlerts(), create: useCreateExpense() }
  }, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> })

  await waitFor(() => expect(result.current.state.alerts.map((a) => a.name)).toHaveLength(1))
  expect(warnings()).toEqual([])

  const add = (amount: number) => act(async () => {
    await result.current.create.mutateAsync({
      category_id: 'c2', txn_date: today, type: 'Expense', amount, description: null, payment_method: null, account: null,
    } as Parameters<typeof result.current.create.mutateAsync>[0])
  })
  await add(1200)
  await waitFor(() => expect(warnings()).toHaveLength(1))
  expect(warnings()[0]).toContain('of its budget')
  await add(50)
  await waitFor(() => expect(result.current.state.alerts.find((a) => a.id === 'c2')?.spent).toBe(1350))
  expect(warnings()).toHaveLength(1)
  await add(400)
  await waitFor(() => expect(warnings()).toHaveLength(2))
  expect(warnings()[1]).toContain('over budget')
})
