import { spendingSources, type AITransaction } from './aiHouseholdShare'
import { catBreakdown } from './aiContext'
import { averageMonths, formatMonth, inPeriod, sumAmounts, topWithRest, type AnalyticsPeriod } from './analyticsPeriod'
import { compareRanges, comparisonRanges, percentChange, type Comparison } from './analyticsCompare'
import { formatCurrency, round2, toISODateString } from './utils'

const MAX_CATEGORIES = 10
const MAX_SOURCES = 6
const MAX_CHANGES = 6
const TOP_TOGETHER = [3, 4, 5]
const MAX_RANKED_MONTHS = 3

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

// The model gets rankings wrong when it works them out from the timeline
function rankedMonths(txns: AITransaction[], months: string[], today: Date): string {
  const current = toISODateString(today).slice(0, 7)
  const rows = months
    .map((m) => ({ m, spent: sumAmounts(txns.filter((t) => t.txn_date.startsWith(m)), 'Expense') }))
    .sort((a, b) => b.spent - a.spent)
  const name = (r: { m: string; spent: number }) =>
    `${formatMonth(r.m, 'long')} ${formatCurrency(r.spent)}${r.m === current ? ' (not finished)' : ''}`
  const used = rows.filter((r) => r.spent > 0)
  const top = used.slice(0, MAX_RANKED_MONTHS)
  const lowest = used.length > top.length ? used[used.length - 1] : null
  return [
    'Months ranked by spending:',
    `  Highest first: ${top.map(name).join(', ') || 'none'}`,
    ...(lowest ? [`  Lowest with any spending: ${name(lowest)}`] : []),
    `  Months with no spending: ${rows.length - used.length} of ${rows.length}`,
  ].join('\n')
}

function comparisonLines(c: Comparison, expensesOnly: boolean): string {
  const change = (v: { before: number; now: number; diff: number }) => {
    if (v.before === 0 && v.now > 0) return `${formatCurrency(v.now)} now, nothing in ${c.base.label}`
    const pct = percentChange(v.before, v.now)
    const direction = v.diff > 0 ? 'up' : 'down'
    return `${formatCurrency(v.before)} to ${formatCurrency(v.now)}${v.diff === 0 ? ' (no change)' : ` (${direction} ${formatCurrency(Math.abs(v.diff))}, ${pct})`}`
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
  const share = (v: number) => {
    const pct = spent > 0 ? (v / spent) * 100 : 0
    return pct > 0 && pct < 1 ? '<1%' : `${Math.round(pct)}%`
  }
  const list = (rows: Array<{ name: string; value: number }>) =>
    rows.map((r) => `  ${r.name}: ${formatCurrency(r.value)} (${share(r.value)})`).join('\n')
  const byCategory = catBreakdown(inside)
  const categoryTotals = Object.values(byCategory).sort((a, b) => b - a)
  // Sums the model would otherwise try to add up from rounded percentages
  const together = TOP_TOGETHER.filter((n) => n < categoryTotals.length).map((n) => {
    const top = round2(categoryTotals.slice(0, n).reduce((s, v) => s + v, 0))
    const rest = round2(spent - top)
    return `  Top ${n} together: ${formatCurrency(top)} (${share(top)}). All other categories together: ${formatCurrency(rest)} (${share(rest)})`
  })
  const sources = spendingSources(inside)
  const sourceTotal = (rows: Array<{ amount: number }>) => {
    const sum = round2(rows.reduce((s, r) => s + r.amount, 0))
    return `${formatCurrency(sum)}, ${share(sum)} of the total`
  }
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
      ...(expensesOnly ? [] : [`Total income: ${formatCurrency(income)}`, income >= spent ? `Left over: ${formatCurrency(round2(income - spent))}` : `Spent more than income by: ${formatCurrency(round2(spent - income))}`]),
      ...(period.isSingleMonth ? [] : [`Average per month: ${formatCurrency(round2(average))}`]),
    ].join('\n'),
    `Top categories:\n${list(topWithRest(byCategory, MAX_CATEGORIES)) || '  None'}`,
    ...(together.length > 0 ? [`Categories added up (shares of the same total, not a change over time):\n${together.join('\n')}`] : []),
  ]
  if (sources.events.length > 0) sections.push(`Event spending (included in the total), all together ${sourceTotal(sources.events)}:\n${sourceList(sources.events)}`)
  if (sources.households.length > 0) {
    sections.push(`Household spending, the user's own share only (included in the total), all together ${sourceTotal(sources.households)}:\n${sourceList(sources.households)}`)
  }
  if (months.length > 1) {
    sections.push(`Over time:\n${timeline(inside, months, expensesOnly).join('\n')}`, rankedMonths(inside, months, today))
  }

  const comparisons = comparisonRanges(period, firstDate, today).map((r) => compareRanges(txns, r))
  sections.push(
    comparisons.length > 0
      ? comparisons.map((c) => comparisonLines(c, expensesOnly)).join('\n\n')
      : 'No earlier period to compare with.',
  )
  return sections.join('\n\n')
}
