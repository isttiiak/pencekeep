import { spendingSources, type AITransaction } from './aiHouseholdShare'
import { catBreakdown } from './aiContext'
import { averageMonths, inPeriod, sumAmounts, topWithRest, type AnalyticsPeriod } from './analyticsPeriod'
import { compareRanges, comparisonRanges, percentChange, type Comparison } from './analyticsCompare'
import { formatCurrency, round2, toISODateString } from './utils'

const MAX_CATEGORIES = 10
const MAX_SOURCES = 6
const MAX_CHANGES = 6

// Months for up to a year, then quarters, then years, so the text stays short
// however long the period is
function timeline(txns: AITransaction[], months: string[], expensesOnly: boolean): string[] {
  const keyOf = (m: string) => {
    if (months.length <= 12) return m
    if (months.length <= 36) return `${m.slice(0, 4)} Q${Math.ceil(Number(m.slice(5, 7)) / 3)}`
    return m.slice(0, 4)
  }
  const points = new Map(months.map((m) => [keyOf(m), { spent: 0, income: 0 }]))
  for (const t of txns) {
    const p = points.get(keyOf(t.txn_date.slice(0, 7)))
    if (!p) continue
    if (t.type === 'Expense') p.spent += t.amount
    else p.income += t.amount
  }
  return [...points].map(
    ([key, p]) => `  ${key}: spent ${formatCurrency(round2(p.spent))}${expensesOnly ? '' : `, income ${formatCurrency(round2(p.income))}`}`,
  )
}

function comparisonLines(c: Comparison, expensesOnly: boolean): string {
  const change = (v: { before: number; now: number; diff: number }) => {
    const pct = percentChange(v.before, v.now)
    const direction = v.diff > 0 ? 'up' : 'down'
    return `${formatCurrency(v.before)} to ${formatCurrency(v.now)}${v.diff === 0 ? ' (no change)' : pct === 'New' ? ' (new)' : ` (${direction} ${formatCurrency(Math.abs(v.diff))}, ${pct})`}`
  }
  return [
    `Compared with ${c.kind === 'last_year' ? 'the same time last year' : 'the period before'} (${c.base.label}, against ${c.current.label}):`,
    `  Total spent: ${change(c.spent)}`,
    ...(expensesOnly ? [] : [`  Income: ${change(c.income)}`]),
    ...c.changes.slice(0, MAX_CHANGES).map((g) => `  ${g.name}${g.kind === 'Category' ? '' : ` (${g.kind})`}: ${change(g)}`),
  ].join('\n')
}

// Every sum is worked out here. The model gets finished totals and no single
// entries, so a period of many years costs about as much as one month.
export function buildRangeContext(
  txns: AITransaction[],
  period: AnalyticsPeriod,
  opts: { expensesOnly?: boolean; today?: Date } = {},
): string | null {
  const today = opts.today ?? new Date()
  const expensesOnly = opts.expensesOnly === true
  const inside = txns.filter((t) => inPeriod(t.txn_date, period))
  if (!inside.some((t) => t.type === 'Expense' || !expensesOnly)) return null

  const firstDate = txns.reduce<string | null>((min, t) => (!min || t.txn_date < min ? t.txn_date : min), null)
  const firstMonth = firstDate?.slice(0, 7) ?? null
  const lastMonth = [toISODateString(today), ...inside.map((t) => t.txn_date)]
    .reduce((max, d) => (d > max ? d : max)).slice(0, 7)
  const months = period.months.filter((m) => (!firstMonth || m >= firstMonth) && m <= lastMonth)

  const spent = sumAmounts(inside, 'Expense')
  const income = sumAmounts(inside, 'Income')
  const counted = new Set(averageMonths(period, firstMonth, today))
  const average = sumAmounts(inside.filter((t) => counted.has(t.txn_date.slice(0, 7))), 'Expense') / counted.size
  const share = (v: number) => (spent > 0 ? `${Math.round((v / spent) * 100)}%` : '0%')
  const list = (rows: Array<{ name: string; value: number }>) =>
    rows.map((r) => `  ${r.name}: ${formatCurrency(r.value)} (${share(r.value)})`).join('\n')
  const sources = spendingSources(inside)
  const sourceList = (rows: Array<{ name: string; amount: number }>) => {
    const rest = rows.slice(MAX_SOURCES)
    return list([
      ...rows.slice(0, MAX_SOURCES).map((r) => ({ name: r.name, value: r.amount })),
      ...(rest.length > 0 ? [{ name: `${rest.length} more`, value: round2(rest.reduce((s, r) => s + r.amount, 0)) }] : []),
    ])
  }

  const todayIso = toISODateString(today)
  const sections = [
    [
      `Period: ${period.label}${period.from <= todayIso && period.to > todayIso ? ` (still in progress, today is ${todayIso})` : ''}`,
      ...(expensesOnly ? ['Tracking mode: expenses only (income is not tracked)'] : []),
      `Total spent: ${formatCurrency(spent)}`,
      ...(expensesOnly ? [] : [`Total income: ${formatCurrency(income)}`, `Net: ${formatCurrency(round2(income - spent))}`]),
      ...(period.isSingleMonth ? [] : [`Average per month: ${formatCurrency(round2(average))}`]),
    ].join('\n'),
    `Top categories:\n${list(topWithRest(catBreakdown(inside), MAX_CATEGORIES)) || '  None'}`,
  ]
  if (sources.events.length > 0) sections.push(`Event spending (included in the total):\n${sourceList(sources.events)}`)
  if (sources.households.length > 0) {
    sections.push(`Household spending, the user's own share only (included in the total):\n${sourceList(sources.households)}`)
  }
  if (months.length > 1) sections.push(`Over time:\n${timeline(inside, months, expensesOnly).join('\n')}`)

  const comparisons = comparisonRanges(period, firstDate, today).map((r) => compareRanges(txns, r))
  sections.push(
    comparisons.length > 0
      ? comparisons.map((c) => comparisonLines(c, expensesOnly)).join('\n\n')
      : 'No earlier period to compare with.',
  )
  return sections.join('\n\n')
}
