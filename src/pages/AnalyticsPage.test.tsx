// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import AnalyticsPage from './AnalyticsPage'
import { useDemoStore } from '@/stores/demoStore'
import { formatCurrency, setActiveCurrency, toISODateString } from '@/lib/utils'
import type { Transaction } from '@/types/expense.types'

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children, className }: { to: string; children: React.ReactNode; className?: string }) => (
    <a href={to} className={className}>{children}</a>
  ),
}))

describe('AnalyticsPage No-Spend Calendar', () => {
  beforeEach(() => {
    setActiveCurrency('BDT')
    useDemoStore.getState().enterDemo()
  })

  afterEach(() => {
    useDemoStore.getState().exitDemo()
  })

  it('marks future days in the current month as upcoming instead of achieved no-spend', async () => {
    const now = new Date()
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
    const tomorrow = now.getDate() + 1
    // Only assert future cell if today isn't the very last day of the month
    if (tomorrow > daysInMonth) return

    const user = userEvent.setup()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    render(
      <QueryClientProvider client={qc}>
        <AnalyticsPage />
      </QueryClientProvider>,
    )

    await user.click(screen.getByRole('button', { name: /Habits & Budget/i }))

    const tomorrowStr = toISODateString(new Date(now.getFullYear(), now.getMonth(), tomorrow))
    const hasSpendTomorrow = useDemoStore
      .getState()
      .transactions.some((t) => t.type === 'Expense' && t.txn_date === tomorrowStr)

    if (!hasSpendTomorrow) {
      const futureCell = await screen.findByRole('img', { name: `Day ${tomorrow}: upcoming` })
      expect(futureCell).toHaveClass('nsc-future')
      expect(futureCell).not.toHaveClass('nsc-no-spend')
      expect(futureCell.querySelector('.nsc-day-mark')?.textContent).toBe('')
    }
  })

  it('renders the dedicated AI Advisor tab', async () => {
    const user = userEvent.setup()
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <AnalyticsPage />
      </QueryClientProvider>,
    )

    await user.click(screen.getByRole('button', { name: /AI Advisor/i }))
    expect(await screen.findByText(/Connect your free Groq key/i)).toBeInTheDocument()
  })
})

describe('AnalyticsPage period', () => {
  const now = new Date()
  const lastYear = now.getFullYear() - 1
  const txn = (id: string, txn_date: string, amount: number, extra: Partial<Transaction> = {}) => ({
    id, user_id: 'demo', category_id: null, txn_date, type: 'Expense', amount, description: null,
    payment_method: null, account: null, created_at: `${txn_date}T00:00:00Z`, ...extra,
  }) as Transaction

  const renderWith = (transactions: Transaction[]) => {
    useDemoStore.setState({ transactions })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AnalyticsPage />
      </QueryClientProvider>,
    )
  }
  const kpi = (label: string) => screen.getByText(label, { selector: '.analytics-kpi-label' }).parentElement!

  beforeEach(() => {
    localStorage.clear()
    setActiveCurrency('BDT')
    useDemoStore.getState().enterDemo()
  })
  afterEach(() => {
    useDemoStore.getState().exitDemo()
  })

  it('counts every entry in the chosen period', async () => {
    renderWith([
      txn('a', toISODateString(new Date(now.getFullYear(), now.getMonth(), 1)), 100),
      txn('b', toISODateString(new Date(now.getFullYear(), now.getMonth() - 2, 1)), 250),
      txn('c', `${lastYear - 1}-01-15`, 4000),
    ])
    await waitFor(() => expect(kpi('Spent this month')).toHaveTextContent(formatCurrency(100)))
    await userEvent.selectOptions(screen.getByLabelText('Period'), 'last_3')
    expect(kpi('Spent')).toHaveTextContent(formatCurrency(350))
    await userEvent.selectOptions(screen.getByLabelText('Period'), 'all_time')
    expect(kpi('Spent')).toHaveTextContent(formatCurrency(4350))
  })

  it('shows the full year total for a month in an earlier year', async () => {
    renderWith([txn('a', `${lastYear}-01-10`, 700), txn('b', `${lastYear}-02-10`, 300)])
    await userEvent.selectOptions(screen.getByLabelText('Period'), 'month')
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: `${lastYear}-02` } })
    await waitFor(() => expect(kpi(`${lastYear} total spent`)).toHaveTextContent(formatCurrency(1000)))
    expect(kpi(`Spent in Feb ${lastYear}`)).toHaveTextContent(formatCurrency(300))
  })

  it('does not count household money copied to personal expenses', async () => {
    const today = toISODateString(now)
    renderWith([
      txn('mine', today, 500),
      txn('share', today, 300, { shared_expense_id: 'e1' }),
      txn('paid', today, 500, { settlement_id: 's1' }),
      txn('received', today, 200, { settlement_id: 's2', type: 'Income' }),
    ])
    await waitFor(() => expect(kpi('Spent this month')).toHaveTextContent(formatCurrency(500)))
    expect(kpi('Income this month')).toHaveTextContent(formatCurrency(0))
  })

  it('compares with the period before only when the history covers it', async () => {
    const lastMonth = toISODateString(new Date(now.getFullYear(), now.getMonth() - 1, 1))
    renderWith([txn('a', toISODateString(now), 500), txn('b', lastMonth, 200)])
    const card = (await screen.findByText('What changed')).closest('.analytics-card') as HTMLElement
    expect(card).toHaveTextContent(`${formatCurrency(300)} more (150%)`)
    expect(card).toHaveTextContent(`+${formatCurrency(300)}`)
    expect(screen.queryByRole('button', { name: 'Last year' })).not.toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Period'), 'all_time')
    expect(screen.queryByText('What changed')).not.toBeInTheDocument()
  })

  describe('what to count', () => {
    // Two households: one in the active currency, one not. The user's share is 400 of 1,000.
    const useHouseholds = (date: string) => {
      const [first, second] = Object.values(useDemoStore.getState().households)
      const detail = (d: typeof first, name: string, currency: string) => {
        const me = d.members.find((m) => m.user_id === 'demo')!
        const other = d.members.find((m) => m.user_id !== 'demo')!
        return {
          ...d,
          household: { ...d.household, name, currency },
          expenses: [{
            ...d.expenses[0], id: `${name}-e`, amount: 1000, expense_date: date, category: 'Rent', paid_by: me.id,
            splits: [
              { ...d.expenses[0].splits[0], member_id: me.id, share: 400 },
              { ...d.expenses[0].splits[0], member_id: other.id, share: 600 },
            ],
          }],
        }
      }
      useDemoStore.setState({
        households: {
          [first.household.id]: detail(first, 'Dhaka Flat', 'BDT'),
          [second.household.id]: detail(second, 'London Flat', 'GBP'),
        } as ReturnType<typeof useDemoStore.getState>['households'],
      })
    }
    const today = toISODateString(now)
    const event = { id: 'ev', name: 'Sylhet Trip' } as Transaction['event']
    const button = (name: string) => screen.getByRole('button', { name })

    it('adds events and the own household share separately or together', async () => {
      useHouseholds(today)
      renderWith([txn('a', today, 100), txn('b', today, 50, { event_id: 'ev', event })])
      const spent = (n: number) => waitFor(() => expect(kpi('Spent this month')).toHaveTextContent(formatCurrency(n)))

      await spent(150)
      expect(button('Events')).toHaveAttribute('aria-pressed', 'true')
      const household = await screen.findByRole('button', { name: 'Household' })
      expect(household).toHaveAttribute('aria-pressed', 'false')

      await userEvent.click(household)
      await spent(550)
      expect(screen.getByText('Dhaka Flat')).toBeInTheDocument()
      expect(screen.getByText('Sylhet Trip')).toBeInTheDocument()
      expect(screen.getByText(/Not counted.*London Flat \(GBP\)/)).toBeInTheDocument()

      await userEvent.click(button('Events'))
      await spent(500)
      expect(JSON.parse(localStorage.getItem('pencekeep_analytics_sources')!)).toEqual({ events: false, household: true })
    })

    it('counts a share only in the month of the expense', async () => {
      localStorage.setItem('pencekeep_analytics_sources', JSON.stringify({ events: true, household: true }))
      useHouseholds(toISODateString(new Date(now.getFullYear(), now.getMonth() - 1, 5)))
      renderWith([txn('a', today, 100)])
      await waitFor(() => expect(kpi('Spent this month')).toHaveTextContent(formatCurrency(100)))
      await userEvent.selectOptions(screen.getByLabelText('Period'), 'last_3')
      expect(kpi('Spent')).toHaveTextContent(formatCurrency(500))
    })
  })
})
