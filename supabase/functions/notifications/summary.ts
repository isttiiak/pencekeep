// What the weekly, monthly and year-end emails say and when they are due.
// Pure code with no Deno or network calls, so tests/summary-email.test.ts can
// cover it. Dates are 'YYYY-MM-DD' strings and all day maths is in UTC.
import { formatMoney } from './format.ts'

export type SummaryKind = 'weekly' | 'monthly' | 'yearly'
export interface Period { from: string; to: string }

/** From email_summary_stats(). "regular" leaves out event spending. */
export interface Stats {
  entries: number
  expense_entries: number
  spend_days: number
  income: number
  spent: number
  regular: number
  first_entry: string | null
  categories: { id: string | null; name: string; spent: number; regular: number }[]
  top_day: { date: string; amount: number } | null
  largest: { category: string; amount: number } | null
  months: { month: string; spent: number }[]
}
/** From email_summary_money() */
export interface MoneyStats {
  lent: number; owed: number; returns: number
  collect: number; collect_count: number; pay: number; pay_count: number
}
export interface Budget { category_id: string; monthly_limit: number; rollover: boolean; created_at: string; name: string }
export interface Bill { cadence: string; start_date: string; end_date: string | null; amount: number }
export interface Profile { currency: string | null; transaction_mode: string | null; email_hide_amounts: boolean }

// ── Dates ───────────────────────────────────────────────────────────────────
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)
export function addDays(date: string, n: number): string {
  const d = utc(date)
  d.setUTCDate(d.getUTCDate() + n)
  return iso(d)
}
const daysIn = (p: Period) => Math.round((utc(p.to).getTime() - utc(p.from).getTime()) / 86_400_000) + 1
const monthName = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1]
const dayLabel = (date: string) => `${Number(date.slice(8, 10))} ${monthName(date)}`

export function monthPeriod(month: string): Period {
  const [y, m] = month.split('-').map(Number)
  return { from: `${month}-01`, to: iso(new Date(Date.UTC(y, m, 0))) }
}
export function yearPeriod(year: number): Period {
  return { from: `${year}-01-01`, to: `${year}-12-31` }
}
export function previousPeriod(kind: SummaryKind, p: Period): Period {
  if (kind === 'weekly') return { from: addDays(p.from, -7), to: addDays(p.from, -1) }
  if (kind === 'monthly') return monthPeriod(addDays(p.from, -1).slice(0, 7))
  return yearPeriod(Number(p.from.slice(0, 4)) - 1)
}

// ── When each one is due ────────────────────────────────────────────────────
/** When one person's summaries go out, in their own time zone. */
export interface Schedule {
  weekEnd: number   // the weekday of the weekly email, 0 = Sunday
  time: string      // 'HH:MM', for every summary
  night: number     // day of the month for the monthly and year-end ones
}
export interface LocalTime { date: string; time: string }
export interface Due { kind: SummaryKind; period: Period; sendDate: string; minutesLate: number }

// Not on the 1st, to leave time for late entries. Everyone keeps one of these
// nights, so the monthly emails are spread over them.
export const FIRST_NIGHT = 2
export const NIGHTS = 4
// How long a summary that didn't fit under the daily limit, or failed, may still go out
const DAYS_LATE: Record<SummaryKind, number> = { weekly: 2, monthly: 6, yearly: 9 }

/** The same rule as defaultWeekEnd() in src/lib/emailSchedule.ts */
export function defaultWeekEnd(timezone: string | null | undefined): number {
  if (!timezone || timezone === 'Asia/Dhaka') return 5
  return timezone.startsWith('America/') || timezone === 'Pacific/Honolulu' ? 6 : 0
}

export function scheduleOf(user: { id: string; timezone: string | null; summary_week_end: number | null; summary_time: string }): Schedule {
  let hash = 0
  for (const c of user.id) hash = (hash * 31 + c.charCodeAt(0)) >>> 0
  return {
    weekEnd: user.summary_week_end ?? defaultWeekEnd(user.timezone),
    time: user.summary_time.slice(0, 5),
    night: FIRST_NIGHT + (hash % NIGHTS),
  }
}

/** What the clock shows in a time zone. An unknown zone counts as UTC. */
export function localTime(now: string, timezone: string | null): LocalTime {
  const read = (timeZone: string) => new Intl.DateTimeFormat('en-GB', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(new Date(now))
  let parts: Intl.DateTimeFormatPart[]
  try { parts = read(timezone || 'Asia/Dhaka') } catch { parts = read('UTC') }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` }
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const minutesSince = (date: string, time: string, now: LocalTime) =>
  Math.round((utc(now.date).getTime() - utc(date).getTime()) / 60_000) + minutes(now.time) - minutes(time)

/** The newest weekly email that has come due, however long ago. From 8 PM the
 *  day itself is in it; before that, the 7 days up to the day before. */
export function latestWeek(s: Schedule, now: LocalTime): { period: Period; sendDate: string } {
  let sendDate = addDays(now.date, -((utc(now.date).getUTCDay() - s.weekEnd + 7) % 7))
  if (minutesSince(sendDate, s.time, now) < 0) sendDate = addDays(sendDate, -7)
  const to = s.time >= '20:00' ? sendDate : addDays(sendDate, -1)
  return { period: { from: addDays(to, -6), to }, sendDate }
}

const nightOf = (month: string, s: Schedule) => `${month}-${String(s.night).padStart(2, '0')}`
const lastMonth = (date: string) => monthPeriod(addDays(`${date.slice(0, 7)}-01`, -1).slice(0, 7))

/** Everything that may be sent to one person now. */
export function duePeriods(s: Schedule, now: LocalTime): Due[] {
  const all: Omit<Due, 'minutesLate'>[] = [{ kind: 'weekly', ...latestWeek(s, now) }]
  const sendDate = nightOf(now.date.slice(0, 7), s)
  all.push({ kind: 'monthly', period: lastMonth(now.date), sendDate })
  if (now.date.slice(5, 7) === '01') all.push({ kind: 'yearly', period: yearPeriod(Number(now.date.slice(0, 4)) - 1), sendDate })
  return all.map((d) => ({ ...d, minutesLate: minutesSince(d.sendDate, s.time, now) }))
    .filter((d) => d.minutesLate >= 0 && d.minutesLate <= DAYS_LATE[d.kind] * 1440)
}

/** The last full month or year before a date. */
export function lastPeriod(kind: 'monthly' | 'yearly', date: string): Period {
  return kind === 'yearly' ? yearPeriod(Number(date.slice(0, 4)) - 1) : lastMonth(date)
}

/** Bigger summaries due within 2 days of a weekly one. Whoever gets one of them
 *  does not get that week's email. */
export function biggerSummariesNear(sendDate: string, s: Schedule): { kind: 'monthly' | 'yearly'; period: Period }[] {
  const near: { kind: 'monthly' | 'yearly'; period: Period }[] = []
  for (let i = -2; i <= 2; i++) {
    const date = addDays(sendDate, i)
    if (Number(date.slice(8, 10)) !== s.night) continue
    if (date.slice(5, 7) === '01') near.push({ kind: 'yearly', period: lastPeriod('yearly', date) })
    near.push({ kind: 'monthly', period: lastPeriod('monthly', date) })
  }
  return near
}

/** Where a week falls in the month. Each point fits exactly one week a month,
 *  whatever day the week ends on. Only 'start' can be skipped, when it is close
 *  to the monthly summary. */
export function monthPoint(week: Period): 'start' | 'middle' | 'end' | null {
  const day = Number(week.to.slice(8, 10))
  const left = Number(monthPeriod(week.to.slice(0, 7)).to.slice(8, 10)) - day
  if (day >= 5 && day <= 11) return 'start'
  if (day >= 12 && day <= 18) return 'middle'
  return left >= 2 && left <= 8 ? 'end' : null
}

/** What the month so far is compared with: the same days, or the whole month before. */
export function monthBeforeFor(week: Period, point: 'start' | 'middle' | 'end'): Period {
  const before = previousPeriod('monthly', monthPeriod(week.to.slice(0, 7)))
  return point === 'start' ? { from: before.from, to: addDays(before.from, Number(week.to.slice(8, 10)) - 1) } : before
}

/** The months whose email says something about the year, and the dates it needs. */
export function yearLinePeriod(month: Period): Period | null {
  const year = Number(month.from.slice(0, 4))
  const m = month.from.slice(5, 7)
  if (m === '01') return yearPeriod(year - 1)
  return m === '06' || m === '11' ? { from: `${year}-01-01`, to: month.to } : null
}

const tracksIncome = (p: Pick<Profile, 'transaction_mode'>) => p.transaction_mode !== 'expenses_only'

/** Too few entries makes a summary useless, so it isn't sent. */
export function hasEnough(kind: SummaryKind, stats: Stats, profile: Pick<Profile, 'transaction_mode'>): boolean {
  if (kind === 'weekly') return stats.expense_entries >= 5 && stats.spend_days >= 3
  const entries = tracksIncome(profile) ? stats.entries : stats.expense_entries
  return entries >= (kind === 'monthly' ? 3 : 10)
}

/** Too little for the full weekly email, but still using the app: something was
 *  added for this week or the one before. After that the emails stop. */
export function isQuietWeek(stats: Stats, previous: Stats, profile: Pick<Profile, 'transaction_mode'>): boolean {
  const entries = (s: Stats) => (tracksIncome(profile) ? s.entries : s.expense_entries)
  return !hasEnough('weekly', stats, profile) && entries(stats) + entries(previous) > 0
}

// ── Budgets and bills: the same rules as the app ────────────────────────────
export interface BudgetUse { name: string; spent: number; limit: number; pct: number }
export function budgetUse(budgets: Budget[], month: Stats, previousMonth: Stats, monthStart: string): BudgetUse[] {
  const spentOn = (s: Stats, id: string) => s.categories.find((c) => c.id === id)?.spent ?? 0
  return budgets
    .filter((b) => b.created_at.slice(0, 10) <= monthPeriod(monthStart.slice(0, 7)).to)
    .map((b) => {
      const base = Number(b.monthly_limit)
      const carry = b.rollover && b.created_at.slice(0, 10) < monthStart
        ? Math.max(0, base - spentOn(previousMonth, b.category_id)) : 0
      const spent = spentOn(month, b.category_id)
      const limit = base + carry
      return { name: b.name, spent, limit, pct: limit > 0 ? Math.round((spent / limit) * 100) : 0 }
    })
    .filter((b) => b.limit > 0)
    .sort((a, b) => b.pct - a.pct)
}

/** Dates a bill falls on inside the period; see generateOccurrences() in src/lib/recurring.ts */
export function billDates(bill: Bill, period: Period): string[] {
  const [y, m, d] = bill.start_date.split('-').map(Number)
  const dates: string[] = []
  for (let k = 0; k < 2000; k++) {
    let date: string
    if (bill.cadence === 'Weekly') date = addDays(bill.start_date, 7 * k)
    else {
      const first = new Date(Date.UTC(y, m - 1 + (bill.cadence === 'Monthly' ? k : 12 * k), 1))
      const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
      date = iso(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), Math.min(d, last))))
    }
    if (date > period.to || (bill.end_date && date > bill.end_date)) break
    if (date >= period.from) dates.push(date)
  }
  return dates
}

// ── Content ─────────────────────────────────────────────────────────────────
export interface Row { label: string; value?: string; note?: string; tone?: 'good' | 'bad' }
export interface Bar { label: string; pct: number; value?: string }
export interface Section { title: string; rows?: Row[]; bars?: Bar[]; notes?: string[] }
export interface Summary { subject: string; title: string; subtitle: string; preview: string; sections: Section[] }

export interface SummaryInput {
  kind: SummaryKind
  period: Period
  profile: Profile
  stats: Stats
  previous: Stats
  /** Budgets of the month the period ends in */
  budgets: BudgetUse[]
  /** Weekly: the 7 days ahead. Yearly: the year. */
  money?: MoneyStats
  bills?: { count: number; total: number }
  /** Yearly: December, which has no email of its own then */
  december?: { stats: Stats; previous: Stats }
  /** Weekly: the short email for a week with few entries */
  quiet?: boolean
  /** Weekly, at a monthPoint(): the month up to the period's end, and what it is compared with */
  monthSoFar?: { now: Stats; then: Stats }
  /** Monthly, when there is a yearLinePeriod() */
  year?: Stats
}

const list = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function buildSummary(input: SummaryInput): Summary {
  const { kind, period, profile, stats, previous } = input
  const hide = profile.email_hide_amounts
  const money = (n: number) => formatMoney(n, profile.currency)
  /** The amount, or nothing when the user hides amounts */
  const amount = (n: number) => (hide ? undefined : money(n))
  const inBrackets = (n: number) => (hide ? '' : ` (${money(n)})`)
  const before = { weekly: 'the week before', monthly: 'the month before', yearly: 'the year before' }[kind]

  /** Whether the person was already using the app for most of a period */
  const covers = (p: Period) => !!stats.first_entry && stats.first_entry <= addDays(p.from, Math.floor(daysIn(p) / 4))

  // Everyday spending against the period before
  function change(now: Stats, then: Stats, thenPeriod: Period, name: string): string | null {
    if (!covers(thenPeriod) || then.regular <= 0) return null
    const diff = now.regular - then.regular
    const pct = Math.round((diff / then.regular) * 100)
    const what = now.spent > now.regular || then.spent > then.regular ? 'Everyday spending was' : 'That is'
    if (pct === 0) return `${what} about the same as ${name}.`
    // "900% more" says little when the earlier amount was tiny
    if (pct > 200) return hide ? `${what} much more than ${name}.` : `${what} ${money(diff)} more than ${name}.`
    return `${what} ${Math.abs(pct)}% ${pct > 0 ? 'more' : 'less'} than ${name}.`
  }

  function totals(s: Stats, comparison: string | null, title: string, none: string): Section {
    const rows: Row[] = []
    const notes: string[] = []
    const income = tracksIncome(profile) && kind !== 'weekly'
    if (!hide) {
      if (income && s.income > 0) rows.push({ label: 'Income', value: money(s.income), tone: 'good' })
      if (s.spent > 0 || !income) rows.push({ label: 'Spent', value: money(s.spent) })
      if (kind === 'weekly' && comparison) rows.push({ label: 'The week before', value: money(previous.spent) })
      if (income && s.income > 0 && s.spent > 0) {
        const left = s.income - s.spent
        rows.push(left >= 0
          ? { label: 'Left over', value: money(left), tone: 'good' }
          : { label: 'Spent more than earned', value: money(-left), tone: 'bad' })
      }
    }
    if (s.spent > 0 && comparison) notes.push(comparison)
    if (kind === 'weekly' && !comparison && stats.first_entry) {
      notes.push(covers(previousPeriod(kind, period))
        ? 'There was no everyday spending the week before to compare with.'
        : `No comparison with the week before yet: your first entry is from ${dayLabel(stats.first_entry)}.`)
    }
    if (income && s.income > 0 && s.spent > 0 && s.spent <= s.income) {
      notes.push(`You kept ${Math.round(((s.income - s.spent) / s.income) * 100)}% of your income.`)
    } else if (hide && income && s.income > 0 && s.spent > s.income) notes.push('You spent more than you earned.')
    if (income && s.income <= 0) notes.push(none)
    if (hide) notes.push(`You added ${plural(tracksIncome(profile) ? s.entries : s.expense_entries, 'entry', 'entries')}.`)
    const events = s.spent - s.regular
    if (events > 0.004) {
      notes.push(`Trips and events: ${hide ? '' : `${money(events)}, `}${Math.round((events / s.spent) * 100)}% of your spending. They are left out of the comparison${s === stats ? ' and the categories below' : ''}.`)
    }
    return { title, rows, notes }
  }

  function categories(s: Stats, count: number): Section | null {
    const top = s.categories.filter((c) => c.regular > 0).slice(0, count)
    if (top.length === 0) return null
    return {
      title: 'Where it went',
      bars: top.map((c) => {
        const pct = Math.round((c.regular / s.regular) * 100)
        return { label: c.name, pct, value: hide ? `${pct}%` : `${money(c.regular)} · ${pct}%` }
      }),
    }
  }

  const comparison = change(stats, previous, previousPeriod(kind, period), before)

  function movers(both: boolean): string[] {
    if (!comparison) return []
    const names = new Map([...previous.categories, ...stats.categories].map((c) => [c.id ?? c.name, c.name]))
    const of = (s: Stats, key: string) => s.categories.find((c) => (c.id ?? c.name) === key)?.regular ?? 0
    const diffs = [...names].map(([key, name]) => ({ name, diff: of(stats, key) - of(previous, key) }))
      .filter((d) => Math.abs(d.diff) >= previous.regular * 0.05)
      .sort((a, b) => b.diff - a.diff)
    const up = diffs[0]
    const down = diffs[diffs.length - 1]
    const notes: string[] = []
    if (up && up.diff > 0) notes.push(`${up.name} rose the most${inBrackets(up.diff)}.`)
    if (both && down && down.diff < 0) notes.push(`${down.name} fell the most${inBrackets(-down.diff)}.`)
    return notes
  }

  // Days the person was actually using the app
  const start = stats.first_entry && stats.first_entry > period.from ? stats.first_entry : period.from
  const days = daysIn({ from: start, to: period.to })
  const habits: string[] = []
  const big = stats.largest
  const bigPct = big && stats.regular > 0 ? Math.round((big.amount / stats.regular) * 100) : 0
  const oneBig = big !== null && stats.expense_entries >= 5 && bigPct >= 40
  if (stats.regular > 0) {
    if (kind !== 'weekly' && !hide) habits.push(`Everyday spending averaged ${money(Math.round(stats.regular / days))} a day.`)
    if (oneBig && big) {
      // The share leaves out events, so say so when there were some
      const whole = `the ${{ weekly: 'week', monthly: 'month', yearly: 'year' }[kind]}'s ${stats.spent > stats.regular ? 'everyday ' : ''}spending`
      habits.push(`One purchase in ${big.category}${inBrackets(big.amount)} was ${bigPct}% of ${whole}${
        kind !== 'weekly' && !hide ? `. Without it, the average is ${money(Math.round((stats.regular - big.amount) / days))} a day` : ''}.`)
    }
    if (kind !== 'yearly' && stats.top_day && stats.spend_days > 1) {
      const date = stats.top_day.date
      const label = kind === 'weekly' ? WEEKDAYS[utc(date).getUTCDay()] : dayLabel(date)
      habits.push(`${label} was your biggest spending day${inBrackets(stats.top_day.amount)}.`)
    }
    const quiet = days - stats.spend_days
    if (kind !== 'weekly' && quiet > 0) habits.push(`${plural(quiet, 'day')} with no spending.`)
  }

  function budgetSection(uses: BudgetUse[], monthLabel: string): Section | null {
    if (uses.length === 0) return null
    const row = (b: BudgetUse): Row => ({
      label: b.name,
      value: hide ? `${b.pct}% used` : `${money(b.spent)} of ${money(b.limit)}`,
      note: hide ? undefined : `${b.pct}% used`,
      tone: b.pct >= 100 ? 'bad' : undefined,
    })
    if (kind === 'weekly') {
      const close = uses.filter((b) => b.pct >= 80)
      return close.length ? { title: `Budgets near or over the limit in ${monthLabel}`, rows: close.slice(0, 5).map(row) } : null
    }
    const over = uses.filter((b) => b.spent > b.limit)
    return {
      title: `Budgets in ${monthLabel}`,
      notes: [over.length === 0 ? `You kept ${uses.length === 1 ? 'your budget' : `all ${uses.length} budgets`}.`
        : `You kept ${uses.length - over.length} of ${plural(uses.length, 'budget')}. Over the limit:`],
      rows: over.slice(0, 5).map(row),
    }
  }

  /** One line at the start, middle and end of a month */
  function monthLine(): Section | null {
    const point = monthPoint(period)
    if (!point || !input.monthSoFar) return null
    const { now, then } = input.monthSoFar
    const thenPeriod = monthBeforeFor(period, point)
    if (!covers(thenPeriod) || then.regular <= 0) return null
    const month = monthName(period.to)
    const old = monthName(thenPeriod.from)
    const pct = Math.round((now.regular / then.regular) * 100)
    const what = now.spent > now.regular || then.spent > then.regular ? 'everyday spending' : 'spending'
    const against = point === 'start' ? `the same days of ${old}` : `all of ${old}`
    // As in change(): a percentage says little when the earlier amount was tiny
    const share = pct > 300 ? `much more than in ${against}` : point === 'start' ? `${pct}% of ${against}` : `${pct}% of ${old}'s total`
    const last = monthPeriod(period.to.slice(0, 7)).to
    const lead = point === 'middle' ? `About halfway through ${month}. `
      : point === 'end' ? `${month} ends on ${WEEKDAYS[utc(last).getUTCDay()]} ${Number(last.slice(8, 10))}. ` : ''
    const useShare = hide || (point === 'middle' && pct <= 300)
    const said = useShare ? `${what} so far is ${share}` : `${what} so far is ${money(now.regular)}, against ${money(then.regular)} in ${against}`
    return { title: `${month} so far`, notes: [`${lead}${said[0].toUpperCase()}${said.slice(1)}.`] }
  }

  /** One line in the January, June and November emails */
  function yearLine(): Section | null {
    const y = input.year
    if (!y || !stats.first_entry) return null
    const thisYear = period.from.slice(0, 4)
    if (period.from.slice(5, 7) === '01') {
      const last = String(Number(thisYear) - 1)
      // Only months the person was using the app for, and at least 3 of them
      const first = stats.first_entry
      const from = first < `${last}-01-01` ? 1 : first.slice(0, 4) !== last ? 13
        : Number(first.slice(5, 7)) + (Number(first.slice(8, 10)) > 8 ? 1 : 0)
      const count = 13 - from
      const average = y.months.filter((m) => Number(m.month.slice(5, 7)) >= from).reduce((sum, m) => sum + m.spent, 0) / count
      if (count < 3 || !(average > 0) || stats.spent <= 0) return null
      const pct = Math.round((stats.spent / average) * 100)
      const said = !hide ? `You spent ${money(stats.spent)}, against an average of ${money(Math.round(average))} a month in ${last}.`
        : pct > 300 ? `You spent much more than in an average month of ${last}.` : `Your spending was ${pct}% of an average month in ${last}.`
      const events = stats.spent > stats.regular || y.spent > y.regular ? ' Trips and events are included.' : ''
      return { title: `The first month of ${thisYear}`, notes: [said + events] }
    }
    const months = y.months.filter((m) => m.spent > 0)
    if (months.length < 3) return null
    const top = months.reduce((a, b) => (b.spent > a.spent ? b : a))
    const since = stats.first_entry > `${thisYear}-01-31` ? ` since your first entry in ${monthName(stats.first_entry)}` : ''
    const said = hide ? '' : `You have spent ${money(y.spent)}${since || ' so far'}. `
    const events = y.spent > y.regular ? ' Trips and events are included.' : ''
    return {
      title: period.from.slice(5, 7) === '06' ? `Halfway through ${thisYear}` : `One month left in ${thisYear}`,
      notes: [`${said}The highest month was ${monthName(`${top.month}-01`)}${inBrackets(top.spent)}.${events}`],
    }
  }

  const sections: (Section | null)[] = []
  const endMonth = monthName(period.to)

  if (kind === 'weekly') {
    const range = period.from.slice(0, 7) === period.to.slice(0, 7)
      ? `${Number(period.from.slice(8))} to ${dayLabel(period.to)}` : `${dayLabel(period.from)} to ${dayLabel(period.to)}`
    if (input.quiet) {
      sections.push(quietWeek(), monthLine(), { title: 'Missed something?', notes: ['You can still add it in the app.'] })
      const email = finish(`A quiet week: ${range}`, 'A quiet week', `${range} ${period.to.slice(0, 4)}`)
      return { ...email, preview: stats.expense_entries > 0 ? `${counted(stats)}.` : 'No personal expenses recorded.' }
    }
    sections.push(totals(stats, comparison, 'The week in short', ''), monthLine(), categories(stats, 3),
      { title: 'Worth knowing', notes: [...movers(false), ...habits] }, budgetSection(input.budgets, endMonth), dueSection())
    return finish(`Your week: ${range}`, 'Your week', `${range} ${period.to.slice(0, 4)}`)
  }

  if (kind === 'monthly') {
    const label = `${endMonth} ${period.to.slice(0, 4)}`
    sections.push(totals(stats, comparison, 'The month in short', 'No income was added this month.'), yearLine(), categories(stats, 5),
      { title: 'Worth knowing', notes: [...movers(true), ...habits] }, budgetSection(input.budgets, endMonth))
    return finish(`Your ${label} summary`, label, 'Your monthly summary')
  }

  const year = period.from.slice(0, 4)
  sections.push(totals(stats, comparison, 'The year in short', 'No income was added this year.'))
  const months = stats.months.filter((m) => m.spent > 0)
  if (months.length >= 2) {
    const sorted = [...months].sort((a, b) => b.spent - a.spent)
    const top = sorted[0]
    const low = sorted[sorted.length - 1]
    sections.push({
      title: 'Month by month',
      bars: months.map((m) => ({ label: monthName(`${m.month}-01`), pct: Math.round((m.spent / top.spent) * 100), value: amount(m.spent) ?? '' })),
      notes: months.length >= 3
        ? [`Highest: ${monthName(`${top.month}-01`)}. Lowest: ${monthName(`${low.month}-01`)}. All spending, trips and events included.`] : [],
    })
  }
  sections.push(categories(stats, 8), { title: 'Worth knowing', notes: [...movers(true), ...habits] })
  const m = input.money
  if (m && !hide) {
    const rows: Row[] = []
    if (m.lent > 0) rows.push({ label: 'Still owed to you', value: money(m.lent), tone: 'good' })
    if (m.owed > 0) rows.push({ label: 'You still owe', value: money(m.owed), tone: 'bad' })
    if (m.returns > 0) rows.push({ label: `Investment returns in ${year}`, value: money(m.returns), tone: 'good' })
    if (rows.length) sections.push({ title: 'Beyond everyday money', rows })
  }
  const dec = input.december
  if (dec && dec.stats.entries > 0 && (dec.stats.spent > 0 || (tracksIncome(profile) && dec.stats.income > 0))) {
    sections.push(totals(dec.stats, change(dec.stats, dec.previous, monthPeriod(`${year}-11`), 'November'), 'December', 'No income was added in December.'),
      budgetSection(input.budgets, 'December'))
  }
  const since = stats.first_entry && stats.first_entry > `${year}-01-31`
    ? `Since your first entry in ${monthName(stats.first_entry)}` : 'Your year-end summary'
  return finish(`Your ${year} summary`, `Your ${year}`, since)

  function counted(s: Stats): string {
    return `${plural(s.expense_entries, 'expense')} on ${plural(s.spend_days, 'day')}`
  }

  // Few entries can also mean some were forgotten, so nothing here says "you
  // spent less". Household spending isn't counted, hence "personal".
  function quietWeek(): Section {
    const value = (s: Stats) => (s.expense_entries === 0 ? 'No expenses'
      : hide ? counted(s) : `${plural(s.expense_entries, 'expense')}, ${money(s.spent)}`)
    const rows: Row[] = [{ label: 'This week', value: value(stats) }]
    const notes: string[] = []
    if (stats.first_entry && stats.first_entry < period.from) rows.push({ label: 'The week before', value: value(previous) })
    else if (stats.first_entry) notes.push(`No comparison with the week before yet: your first entry is from ${dayLabel(stats.first_entry)}.`)
    const without = days - stats.spend_days
    if (without > 0) notes.unshift(`${plural(without, 'day')} with no personal expenses recorded.`)
    return { title: 'The week in short', rows, notes }
  }

  function dueSection(): Section | null {
    const rows: Row[] = []
    const due = input.money
    if (input.bills?.count) rows.push({ label: plural(input.bills.count, 'bill'), value: amount(input.bills.total) })
    if (due?.pay_count) rows.push({ label: `${plural(due.pay_count, 'payment')} to make`, value: amount(due.pay) })
    if (due?.collect_count) rows.push({ label: `${plural(due.collect_count, 'payment')} to collect`, value: amount(due.collect) })
    return rows.length ? { title: 'Due in the next 7 days', rows } : null
  }

  function finish(subject: string, title: string, subtitle: string): Summary {
    const kept = sections.filter((s): s is Section => !!s && !!(s.rows?.length || s.bars?.length || s.notes?.length))
    // Shown beside the subject in the inbox, also on a locked phone: no amounts
    const names = stats.categories.filter((c) => c.regular > 0).slice(0, 3).map((c) => c.name)
    return { subject, title, subtitle, preview: names.length ? `Most went to ${list(names)}.` : 'Your summary is ready.', sections: kept }
  }
}
