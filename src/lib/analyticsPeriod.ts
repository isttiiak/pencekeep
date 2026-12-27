import { parseDate, round2, toISODateString } from './utils'
import type { Transaction } from '@/types/expense.types'

// Date ranges and chart data for the Analytics page. A period is always whole
// months, written 'YYYY-MM'; dates are 'YYYY-MM-DD' strings, compared as text.

export type AnalyticsPreset =
  | 'this_month' | 'last_month' | 'last_3' | 'last_6' | 'last_12'
  | 'this_year' | 'all_time' | 'month' | 'custom'

export const PERIOD_OPTIONS: Array<{ value: AnalyticsPreset; label: string }> = [
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'last_3', label: 'Last 3 months' },
  { value: 'last_6', label: 'Last 6 months' },
  { value: 'last_12', label: 'Last 12 months' },
  { value: 'this_year', label: 'This year' },
  { value: 'all_time', label: 'All time' },
  { value: 'month', label: 'Pick a month' },
  { value: 'custom', label: 'Custom range' },
]

export interface AnalyticsPeriod {
  startMonth: string
  endMonth: string
  from: string
  to: string
  months: string[]
  isSingleMonth: boolean
  label: string
}

// 2000 onwards, so a half-typed year isn't taken as a real one
const MONTH_RE = /^20\d{2}-(0[1-9]|1[0-2])$/
export const isValidMonth = (v: string) => MONTH_RE.test(v)

const monthOf = (d: Date) => toISODateString(d).slice(0, 7)

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number)
  return monthOf(new Date(y, m - 1 + n, 1))
}

export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return toISODateString(new Date(y, m, 0))
}

export function monthsBetween(start: string, end: string): string[] {
  const out: string[] = []
  for (let m = start; m <= end; m = addMonths(m, 1)) out.push(m)
  return out
}

export function formatMonth(month: string, style: 'long' | 'short' | 'axis' = 'short'): string {
  return parseDate(`${month}-01`).toLocaleDateString('en-GB', {
    month: style === 'long' ? 'long' : 'short',
    year: style === 'axis' ? '2-digit' : 'numeric',
  })
}

export function resolvePeriod(
  preset: AnalyticsPreset,
  opts: { month?: string; from?: string; to?: string; firstMonth?: string | null; today?: Date } = {},
): AnalyticsPeriod {
  const current = monthOf(opts.today ?? new Date())
  const valid = (v: string | undefined) => (v && isValidMonth(v) ? v : current)
  let start = current
  let end = current

  if (preset === 'last_month') start = end = addMonths(current, -1)
  else if (preset === 'last_3') start = addMonths(current, -2)
  else if (preset === 'last_6') start = addMonths(current, -5)
  else if (preset === 'last_12') start = addMonths(current, -11)
  else if (preset === 'this_year') start = `${current.slice(0, 4)}-01`
  else if (preset === 'all_time') start = opts.firstMonth && opts.firstMonth < current ? opts.firstMonth : current
  else if (preset === 'month') start = end = valid(opts.month)
  else if (preset === 'custom') {
    start = valid(opts.from)
    end = valid(opts.to)
    if (start > end) [start, end] = [end, start]
  }

  return {
    startMonth: start,
    endMonth: end,
    from: `${start}-01`,
    to: monthEnd(end),
    months: monthsBetween(start, end),
    isSingleMonth: start === end,
    label: start === end ? formatMonth(start, 'long') : `${formatMonth(start)} – ${formatMonth(end)}`,
  }
}

export const inPeriod = (date: string, p: Pick<AnalyticsPeriod, 'from' | 'to'>) => date >= p.from && date <= p.to

export function sumAmounts(txns: Transaction[], type: 'Expense' | 'Income'): number {
  return round2(txns.reduce((s, t) => (t.type === type ? s + t.amount : s), 0))
}

export function spendByDate(txns: Transaction[]): Record<string, number> {
  const map: Record<string, number> = {}
  for (const t of txns) if (t.type === 'Expense') map[t.txn_date] = round2((map[t.txn_date] ?? 0) + t.amount)
  return map
}

// Months an average is taken over: from the first entry on, and without the
// month still in progress, which would pull the average down. When that leaves
// nothing (a new user, or only this month), every month of the period counts.
export function averageMonths(period: AnalyticsPeriod, firstMonth: string | null, today: Date = new Date()): string[] {
  const current = monthOf(today)
  const started = period.months.filter((m) => !firstMonth || m >= firstMonth)
  const full = started.filter((m) => m < current)
  if (full.length > 0) return full
  return started.length > 0 ? started : period.months
}

// Days the daily average is taken over: up to today, starting at the first
// month with an entry.
export function elapsedDays(period: AnalyticsPeriod, firstMonth: string | null, today: Date = new Date()): number {
  const todayIso = toISODateString(today)
  const from = firstMonth && firstMonth > period.startMonth && firstMonth <= period.endMonth ? `${firstMonth}-01` : period.from
  const to = period.to > todayIso && from <= todayIso ? todayIso : period.to
  return Math.max(1, Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86400000) + 1)
}

export interface TrendPoint {
  month: string
  Expense: number
  Income: number
}

// One point for every month, zero included. A single month is shown as the end
// of its last 12 months. Months before the first entry, and months still to
// come with nothing in them, are left out.
export function buildTrend(
  txns: Transaction[],
  period: AnalyticsPeriod,
  firstMonth: string | null,
  today: Date = new Date(),
): TrendPoint[] {
  if (!firstMonth) return []
  const current = monthOf(today)
  const start = period.isSingleMonth ? addMonths(period.endMonth, -11) : period.startMonth
  const points = new Map<string, TrendPoint>(
    monthsBetween(start, period.endMonth)
      .filter((m) => m >= firstMonth)
      .map((m) => [m, { month: m, Expense: 0, Income: 0 }]),
  )
  for (const t of txns) {
    const p = points.get(t.txn_date.slice(0, 7))
    if (p) p[t.type] = round2(p[t.type] + t.amount)
  }
  return [...points.values()].filter((p) => p.month <= current || p.Expense > 0 || p.Income > 0)
}

export interface NamedAmount {
  name: string
  value: number
}

// Largest first. Anything past the limit is added up in one last slice, so the
// chart always covers the full total.
export function topWithRest(amounts: Record<string, number>, limit = 10): NamedAmount[] {
  const all = Object.entries(amounts)
    .map(([name, value]) => ({ name, value: round2(value) }))
    .sort((a, b) => b.value - a.value)
  if (all.length <= limit) return all
  const rest = all.slice(limit - 1)
  return [
    ...all.slice(0, limit - 1),
    { name: `${rest.length} smaller categories`, value: round2(rest.reduce((s, r) => s + r.value, 0)) },
  ]
}

export type BucketSize = 'day' | 'week' | 'month'

export interface SpendBucket {
  key: string
  axis: string
  label: string
  amount: number
}

export function bucketSize(period: AnalyticsPeriod): BucketSize {
  if (period.isSingleMonth) return 'day'
  return period.months.length <= 6 ? 'week' : 'month'
}

const dayMonth = (iso: string) => parseDate(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })

// Bars for the spending chart: days for one month, weeks (from Sunday, like the
// calendar) up to six months, months after that.
export function buildSpendBuckets(
  byDate: Record<string, number>,
  period: AnalyticsPeriod,
  firstMonth: string | null,
  today: Date = new Date(),
): SpendBucket[] {
  const size = bucketSize(period)
  if (size === 'day') {
    const days = Number(period.to.slice(8))
    return Array.from({ length: days }, (_, i) => {
      const key = `${period.startMonth}-${String(i + 1).padStart(2, '0')}`
      return { key, axis: String(i + 1), label: dayMonth(key), amount: byDate[key] ?? 0 }
    })
  }

  const spentDates = Object.keys(byDate).filter((d) => inPeriod(d, period)).sort()
  const lastUseful = [toISODateString(today), spentDates.at(-1) ?? ''].sort()[1]
  const from = firstMonth && firstMonth > period.startMonth ? `${firstMonth}-01` : period.from
  const to = period.to < lastUseful ? period.to : lastUseful
  if (from > to) return []

  const buckets = new Map<string, SpendBucket>()
  if (size === 'month') {
    for (const m of monthsBetween(from.slice(0, 7), to.slice(0, 7))) {
      buckets.set(m, { key: m, axis: formatMonth(m, 'axis'), label: formatMonth(m, 'long'), amount: 0 })
    }
    for (const d of spentDates) {
      const b = buckets.get(d.slice(0, 7))
      if (b) b.amount = round2(b.amount + byDate[d])
    }
    return [...buckets.values()]
  }

  let start = parseDate(from)
  const end = parseDate(to)
  while (start <= end) {
    const saturday = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6 - start.getDay())
    const last = saturday < end ? saturday : end
    const key = toISODateString(start)
    const lastKey = toISODateString(last)
    const amount = spentDates.reduce((s, d) => (d >= key && d <= lastKey ? s + byDate[d] : s), 0)
    buckets.set(key, {
      key,
      axis: dayMonth(key),
      label: key === lastKey ? dayMonth(key) : `${dayMonth(key)} – ${dayMonth(lastKey)}`,
      amount: round2(amount),
    })
    start = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1)
  }
  return [...buckets.values()]
}
