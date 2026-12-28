import { beforeAll, describe, expect, it } from 'vitest'
import { alertMessage, alertStatus, findBudgetAlerts, raisedAlerts } from './budgetAlerts'
import { setActiveCurrency } from './utils'
import type { BudgetWithLimit } from '@/hooks/useBudgets'
import type { FinEvent } from '@/types/event.types'
import type { Transaction } from '@/types/expense.types'

const budget = (id: string, limit: number) => ({ category_id: id, category: { name: id }, monthly_limit: 1, effective_limit: limit }) as unknown as BudgetWithLimit
const event = (id: string, limit: number | null, status = 'active') => ({ id, name: id, budget: limit, status }) as unknown as FinEvent
const spend = (amount: number, over: Partial<Transaction>) => ({ type: 'Expense', amount, category_id: null, event_id: null, ...over }) as Transaction
const find = (spent: number, limit: number) =>
  findBudgetAlerts({ budgets: [budget('Food', limit)], monthTxns: [spend(spent, { category_id: 'Food' })], events: [], eventTxns: [] })

beforeAll(() => setActiveCurrency('BDT'))

describe('findBudgetAlerts', () => {
  it('starts at 80%, and is used up at exactly 100%', () => {
    expect(find(799.99, 1000)).toEqual([])
    expect(find(800, 1000)[0]).toMatchObject({ level: 'warning', left: 200, pct: '80%' })
    expect(find(999.99, 1000)[0]).toMatchObject({ level: 'warning', pct: '99%' })
    expect(find(1000, 1000)[0]).toMatchObject({ level: 'exceeded', left: 0 })
    expect(find(50, 0)).toEqual([])
  })

  it('covers events without any category budget, and skips finished ones', () => {
    const eventTxns = ['Trip', 'Old', 'Free'].map((id) => spend(900, { event_id: id }))
    const found = findBudgetAlerts({ budgets: [], monthTxns: [], events: [event('Trip', 1000), event('Old', 1000, 'completed'), event('Free', null)], eventTxns })
    expect(found.map((a) => a.key)).toEqual(['event:Trip'])
  })

  it('leaves out income and puts the most overspent first', () => {
    const found = findBudgetAlerts({
      budgets: [budget('A', 100), budget('B', 100)], events: [], eventTxns: [],
      monthTxns: [spend(85, { category_id: 'A' }), spend(500, { category_id: 'A', type: 'Income' }), spend(150, { category_id: 'B' })],
    })
    expect(found.map((a) => [a.name, a.spent])).toEqual([['B', 150], ['A', 85]])
  })
})

describe('messages', () => {
  it('come once per step, and never for an improvement', () => {
    const [ok, near, over] = [find(1, 100), find(85, 100), find(120, 100)]
    expect(raisedAlerts(ok, near)).toHaveLength(1)
    expect(raisedAlerts(near, find(90, 100))).toEqual([])
    expect(raisedAlerts(near, over)).toHaveLength(1)
    expect(raisedAlerts(over, near)).toEqual([])
    expect(raisedAlerts(over, ok)).toEqual([])
  })

  it('say what is left or over', () => {
    expect(alertMessage(find(840, 1000)[0])).toMatch(/^Food is at 84% of its budget, ৳160 left$/)
    expect(alertMessage(find(1200, 1000)[0])).toMatch(/^Food is over budget by ৳200$/)
    expect([find(1000, 1000), find(1200, 1000)].map((a) => alertStatus(a[0]))).toEqual(['All used', '৳200 over'])
  })
})
