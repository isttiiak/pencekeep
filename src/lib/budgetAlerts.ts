import { formatBudgetPct, getEventBudgetAlertLevel } from './events'
import { formatCurrency, round2 } from './utils'
import type { BudgetWithLimit } from '@/hooks/useBudgets'
import type { Transaction } from '@/types/expense.types'
import type { FinEvent } from '@/types/event.types'

// Budgets that need attention: 80% used, or used up. Shown on Home and, the
// moment one gets there, as a message (hooks/useBudgetAlerts.ts).

export interface BudgetAlert {
  key: string
  kind: 'category' | 'event'
  /** The category's or event's id */
  id: string
  name: string
  spent: number
  limit: number
  /** Below zero when overspent */
  left: number
  level: 'warning' | 'exceeded'
  pct: string
}

function spendBy(txns: Transaction[], field: 'category_id' | 'event_id'): Map<string, number> {
  const map = new Map<string, number>()
  for (const t of txns) {
    const id = t[field]
    if (t.type === 'Expense' && id) map.set(id, round2((map.get(id) ?? 0) + Number(t.amount)))
  }
  return map
}

/** monthTxns: this month's entries. eventTxns: every entry of an event, whatever its date. */
export function findBudgetAlerts({ budgets, monthTxns, events, eventTxns }: {
  budgets: BudgetWithLimit[]
  monthTxns: Transaction[]
  events: FinEvent[]
  eventTxns: Transaction[]
}): BudgetAlert[] {
  const byCategory = spendBy(monthTxns, 'category_id')
  const byEvent = spendBy(eventTxns, 'event_id')

  const build = (kind: BudgetAlert['kind'], id: string, name: string, spent: number, limit: number): BudgetAlert | null => {
    if (!Number.isFinite(limit) || limit <= 0) return null
    const use = { budgetUsedPct: Math.round((spent / limit) * 1e6) / 1e4, isOverBudget: spent > limit }
    const level = getEventBudgetAlertLevel(use)
    if (level === 'ok') return null
    return { key: `${kind}:${id}`, kind, id, name, spent, limit, left: round2(limit - spent), level, pct: formatBudgetPct(use) }
  }

  return [
    ...budgets.map((b) => build('category', b.category_id, b.category?.name ?? 'Budget', byCategory.get(b.category_id) ?? 0, b.effective_limit)),
    ...events.filter((e) => e.status === 'active').map((e) => build('event', e.id, e.name, byEvent.get(e.id) ?? 0, Number(e.budget ?? 0))),
  ]
    .filter((a) => a !== null)
    .sort((a, b) => b.spent / b.limit - a.spent / a.limit)
}

/** Alerts that are new, or went from nearly used to used up */
export function raisedAlerts(before: BudgetAlert[], now: BudgetAlert[]): BudgetAlert[] {
  const levels = new Map(before.map((a) => [a.key, a.level]))
  return now.filter((a) => levels.get(a.key) !== a.level && levels.get(a.key) !== 'exceeded')
}

export function alertStatus(a: BudgetAlert): string {
  if (a.left < 0) return `${formatCurrency(-a.left)} over`
  return a.left === 0 ? 'All used' : `${formatCurrency(a.left)} left`
}

export function alertMessage(a: BudgetAlert): string {
  if (a.left < 0) return `${a.name} is over budget by ${formatCurrency(-a.left)}`
  return a.left === 0 ? `The ${a.name} budget is all used` : `${a.name} is at ${a.pct} of its budget, ${formatCurrency(a.left)} left`
}
