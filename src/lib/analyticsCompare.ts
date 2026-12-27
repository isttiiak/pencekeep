import type { AITransaction } from './aiHouseholdShare'
import { addMonths, formatMonth, inPeriod, monthEnd, monthsBetween, sumAmounts, type AnalyticsPeriod } from './analyticsPeriod'
import { parseDate, round2, toISODateString } from './utils'

// Compares a period of the Analytics page with an earlier one of the same length

export interface DateRange {
  from: string
  to: string
  label: string
}

export interface ComparisonRange {
  kind: 'previous' | 'last_year'
  current: DateRange
  base: DateRange
}

// Someone who starts within the first week still has a month worth comparing
const START_GRACE_DAYS = 7

function rangeLabel(from: string, to: string): string {
  const [first, last] = [from.slice(0, 7), to.slice(0, 7)]
  if (from.endsWith('-01') && to === monthEnd(last)) {
    return first === last ? formatMonth(first) : `${formatMonth(first)} – ${formatMonth(last)}`
  }
  const day = (iso: string, year: boolean) =>
    parseDate(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) })
  return `${day(from, from.slice(0, 4) !== to.slice(0, 4))} – ${day(to, true)}`
}

const makeRange = (from: string, to: string): DateRange => ({ from, to, label: rangeLabel(from, to) })

// The same day in another month, or that month's last day when it is shorter.
// The last day of a month maps to the last day, so a finished month stays whole.
function shiftEnd(date: string, months: number): string {
  const target = addMonths(date.slice(0, 7), months)
  const end = monthEnd(target)
  if (date === monthEnd(date.slice(0, 7))) return end
  const same = `${target}-${date.slice(8)}`
  return same < end ? same : end
}

// Earlier ranges the period can fairly be compared with. A period still in
// progress is cut at today, and the earlier range at the same day. A range the
// user's history doesn't cover is left out, because it would look like a rise.
export function comparisonRanges(
  period: AnalyticsPeriod,
  firstDate: string | null,
  today: Date = new Date(),
): ComparisonRange[] {
  const todayIso = toISODateString(today)
  if (!firstDate || period.from > todayIso) return []
  const to = period.to < todayIso ? period.to : todayIso
  const length = monthsBetween(period.startMonth, to.slice(0, 7)).length
  const current = makeRange(period.from, to)

  const build = (kind: ComparisonRange['kind'], back: number): ComparisonRange | null => {
    const start = addMonths(period.startMonth, -back)
    if (firstDate > `${start}-${String(START_GRACE_DAYS).padStart(2, '0')}`) return null
    return { kind, current, base: makeRange(`${start}-01`, shiftEnd(to, -back)) }
  }

  // Twelve months back is the previous period and last year at once. Anything
  // longer would overlap with itself.
  return [
    length === 12 ? null : build('previous', length),
    length <= 12 ? build('last_year', 12) : null,
  ].filter((r) => r !== null)
}

export interface AmountChange {
  key: string
  name: string
  kind: 'Category' | 'Event' | 'Your share'
  before: number
  now: number
  diff: number
}

export interface Comparison extends ComparisonRange {
  spent: { before: number; now: number; diff: number }
  income: { before: number; now: number; diff: number }
  /** Largest change first; together they add up to the change in spending */
  changes: AmountChange[]
}

// Each expense belongs to one group only, so nothing is counted twice
function groupOf(t: AITransaction): Pick<AmountChange, 'key' | 'name' | 'kind'> {
  if (t.shared_expense_id) {
    const name = t.householdName ?? 'Household'
    return { key: `household:${name}`, name, kind: 'Your share' }
  }
  if (t.event_id) return { key: `event:${t.event_id}`, name: t.event?.name ?? 'Event', kind: 'Event' }
  return { key: `category:${t.category_id ?? ''}`, name: t.category?.name ?? 'Uncategorised', kind: 'Category' }
}

export function compareRanges(txns: AITransaction[], range: ComparisonRange): Comparison {
  const now = txns.filter((t) => inPeriod(t.txn_date, range.current))
  const before = txns.filter((t) => inPeriod(t.txn_date, range.base))

  const groups = new Map<string, AmountChange>()
  const add = (list: AITransaction[], side: 'now' | 'before') => {
    for (const t of list) {
      if (t.type !== 'Expense') continue
      const g = groupOf(t)
      const row = groups.get(g.key) ?? { ...g, before: 0, now: 0, diff: 0 }
      row[side] = round2(row[side] + t.amount)
      groups.set(g.key, row)
    }
  }
  add(now, 'now')
  add(before, 'before')

  const total = (type: 'Expense' | 'Income') => {
    const [b, n] = [sumAmounts(before, type), sumAmounts(now, type)]
    return { before: b, now: n, diff: round2(n - b) }
  }
  return {
    ...range,
    spent: total('Expense'),
    income: total('Income'),
    changes: [...groups.values()]
      .map((g) => ({ ...g, diff: round2(g.now - g.before) }))
      .filter((g) => g.diff !== 0)
      .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.name.localeCompare(b.name)),
  }
}

export function percentChange(before: number, now: number): string {
  if (before === 0) return now === 0 ? '0%' : 'New'
  const pct = ((now - before) / before) * 100
  if (pct !== 0 && Math.abs(pct) < 1) return '<1%'
  // Only a drop to nothing is a full 100%
  if (now > 0 && pct < 0 && Math.round(pct) === -100) return '>99%'
  return `${Math.abs(Math.round(pct))}%`
}
