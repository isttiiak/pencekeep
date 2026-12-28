// Decides who gets which summary today and sends it. The database and email
// calls come in through SummaryDeps, so tests/summary-email.test.ts can run it.
import {
  addDays, biggerSummariesNear, billDates, budgetUse, buildSummary, duePeriods, hasEnough, isQuietWeek, lastPeriod, latestWeek, localTime,
  monthBeforeFor, monthPeriod, monthPoint, previousPeriod, scheduleOf, yearLinePeriod,
  type Bill, type Budget, type MoneyStats, type Period, type Profile, type Stats, type Summary, type SummaryInput, type SummaryKind,
} from './summary.ts'

export const DAILY_LIMIT = 70          // leaves room for sign-up and password emails (100 a day in all)
const STOP_AFTER_FAILURES = 5          // in a row: the email service is down or its limit is reached
// The job runs every 15 minutes. Emails are looked at for an hour after their
// time, then only in the first run after 00:00, 06:00, 12:00 and 18:00 UTC.
// Midnight UTC matters: the email service's daily limit starts again then.
const FIRST_TRY_MINUTES = 60
const isCatchUp = (now: string) => Number(now.slice(11, 13)) % 6 === 0 && Number(now.slice(14, 16)) < 15

/** Three tries an hour apart could all fall in one outage, or before the email
 *  service's daily limit starts again. */
const RETRY_HOURS = 10
export const waitsAfterFailure = (failedAt: string, now: string) => Date.parse(now) - Date.parse(failedAt) < RETRY_HOURS * 3_600_000

export interface SummaryUser extends Profile {
  id: string
  email: string
  notify_weekly_digest: boolean
  notify_monthly_digest: boolean
  notify_year_end: boolean
  timezone: string | null
  summary_week_end: number | null
  summary_time: string
}
export interface SummaryDeps {
  /** The moment of this run, as an ISO string in UTC */
  now: string
  users(): Promise<SummaryUser[]>
  /** `${user}|${kind}|${period start}` of everything sent, or that failed too recently to try again */
  finished(since: string): Promise<Set<string>>
  stats(userId: string, period: Period): Promise<Stats>
  money(userId: string, period: Period): Promise<MoneyStats>
  budgets(userId: string): Promise<Budget[]>
  bills(userId: string): Promise<Bill[]>
  claim(userId: string, kind: SummaryKind, periodStart: string, limit: number): Promise<'claimed' | 'done' | 'full'>
  finish(userId: string, kind: SummaryKind, periodStart: string, status: 'sent' | 'failed'): Promise<void>
  send(user: SummaryUser, summary: Summary, key: string): Promise<void>
  outOfTime(): boolean
}

const SAME_WEEK_DAYS = 3

const wants = (u: SummaryUser, kind: SummaryKind) =>
  kind === 'weekly' ? u.notify_weekly_digest : kind === 'monthly' ? u.notify_monthly_digest : u.notify_year_end

/** Several steps need the same totals, so each is read once per run. */
function withStatsKept(deps: SummaryDeps): SummaryDeps {
  const kept = new Map<string, Stats>()
  return {
    ...deps,
    stats: async (id, p) => {
      const key = `${id}|${p.from}|${p.to}`
      const stats = kept.get(key) ?? await deps.stats(id, p)
      kept.set(key, stats)
      return stats
    },
  }
}

const quietWeek = async (deps: SummaryDeps, user: SummaryUser, week: Period) =>
  isQuietWeek(await deps.stats(user.id, week), await deps.stats(user.id, previousPeriod('weekly', week)), user)

export async function runSummaries(allDeps: SummaryDeps) {
  const deps = withStatsKept(allDeps)
  const result = { sent: 0, failed: 0, left_for_tomorrow: false }
  const catchUp = isCatchUp(deps.now)
  const due = (await deps.users()).flatMap((user) => {
    const schedule = scheduleOf(user)
    return duePeriods(schedule, localTime(deps.now, user.timezone))
      .filter((d) => wants(user, d.kind) && (catchUp || d.minutesLate < FIRST_TRY_MINUTES))
      .map((d) => ({ ...d, user, schedule }))
  })
  if (due.length === 0) return result

  const earliest = due.reduce((min, d) => (d.period.from < min ? d.period.from : min), deps.now.slice(0, 10))
  const finished = await deps.finished(addDays(earliest, -SAME_WEEK_DAYS))
  /** Someone who changes their day must not get nearly the same week twice */
  const hadWeek = (userId: string, from: string) => {
    for (let i = -SAME_WEEK_DAYS; i <= SAME_WEEK_DAYS; i++) if (finished.has(`${userId}|weekly|${addDays(from, i)}`)) return true
    return false
  }
  let failuresInARow = 0

  const gets = async (user: SummaryUser, kind: SummaryKind, period: Period): Promise<boolean> => {
    if (!wants(user, kind)) return false
    // The year-end email has December in it
    if (kind === 'monthly' && period.from.slice(5, 7) === '12') {
      const year = Number(period.from.slice(0, 4))
      if (await gets(user, 'yearly', { from: `${year}-01-01`, to: `${year}-12-31` })) return false
    }
    return hasEnough(kind, await deps.stats(user.id, period), user)
  }

  // Most important first. Short emails for quiet weeks go last, so they don't
  // take a full one's place
  const rounds = [
    { round: 'yearly', quiet: false }, { round: 'monthly', quiet: false }, { round: 'weekly', quiet: false }, { round: 'weekly', quiet: true },
  ]
  for (const { round, quiet } of rounds) {
    for (const { kind, period, sendDate, user, schedule } of due.filter((d) => d.kind === round)) {
      if (kind === 'weekly' ? hadWeek(user.id, period.from) : finished.has(`${user.id}|${kind}|${period.from}`)) continue
      if (deps.outOfTime() || failuresInARow >= STOP_AFTER_FAILURES) return { ...result, left_for_tomorrow: true }
      // One user's bad data or address must not stop everyone else
      let claimed = false
      try {
        if (!(await (quiet ? quietWeek(deps, user, period) : gets(user, kind, period)))) continue
        if (kind === 'weekly') {
          let clash = false
          for (const b of biggerSummariesNear(sendDate, schedule)) clash ||= await gets(user, b.kind, b.period)
          if (clash) continue
        }
        const summary = buildSummary(await load(deps, user, kind, period, quiet))
        const claim = await deps.claim(user.id, kind, period.from, DAILY_LIMIT)
        if (claim === 'full') return { ...result, left_for_tomorrow: true }
        if (claim === 'done') continue
        claimed = true
        await deps.send(user, summary, `${kind}-${period.from}-${user.id}`)
      } catch (err) {
        console.error(`${kind} summary failed for user ${user.id}:`, err)
        result.failed++
        if (claimed) {
          failuresInARow++
          await deps.finish(user.id, kind, period.from, 'failed').catch((e) => console.error('could not record a failure:', e))
        }
        continue
      }
      failuresInARow = 0
      result.sent++
      // Outside the try: a sent email must never be marked as failed
      await deps.finish(user.id, kind, period.from, 'sent').catch((e) => console.error('could not record a sent summary:', e))
    }
  }
  return result
}

/** Sends one account its latest summary now, marked as a test. Skips the send
 *  log and the email switches, so the real one still arrives on its day. */
export async function sendTestSummary(deps: SummaryDeps, userId: string, kind: SummaryKind) {
  const user = (await deps.users()).find((u) => u.id === userId)
  if (!user) return { sent: false, reason: 'no such account' }
  const now = localTime(deps.now, user.timezone)
  const period = kind === 'weekly' ? latestWeek(scheduleOf(user), now).period : lastPeriod(kind, now.date)
  const quiet = kind === 'weekly' && await quietWeek(deps, user, period)
  if (!quiet && !hasEnough(kind, await deps.stats(user.id, period), user)) return { sent: false, reason: 'not enough entries', ...period }
  const summary = buildSummary(await load(deps, user, kind, period, quiet))
  await deps.send(user, { ...summary, subject: `Test: ${summary.subject}` }, `test-${crypto.randomUUID()}`)
  return { sent: true, ...period }
}

async function load(deps: SummaryDeps, user: SummaryUser, kind: SummaryKind, period: Period, quiet: boolean): Promise<SummaryInput> {
  const month = monthPeriod(period.to.slice(0, 7))
  const monthBefore = previousPeriod('monthly', month)
  const [stats, previous, budgets] = await Promise.all([
    deps.stats(user.id, period), deps.stats(user.id, previousPeriod(kind, period)), quiet ? [] : deps.budgets(user.id),
  ])
  const input: SummaryInput = { kind, period, profile: user, stats, previous, budgets: [], quiet }
  const point = kind === 'weekly' ? monthPoint(period) : null
  if (point) {
    const [now, then] = await Promise.all([
      deps.stats(user.id, { from: month.from, to: period.to }), deps.stats(user.id, monthBeforeFor(period, point)),
    ])
    input.monthSoFar = { now, then }
  }
  const yearSpan = kind === 'monthly' ? yearLinePeriod(period) : null
  if (yearSpan) input.year = await deps.stats(user.id, yearSpan)
  if (quiet) return input
  if (budgets.length > 0 || kind === 'yearly') {
    const [now, before] = await Promise.all([
      kind === 'monthly' ? stats : deps.stats(user.id, { from: month.from, to: period.to }),
      kind === 'monthly' ? previous : deps.stats(user.id, monthBefore),
    ])
    input.budgets = budgetUse(budgets, now, before, month.from)
    if (kind === 'yearly') input.december = { stats: now, previous: before }
  }
  if (kind === 'yearly') input.money = await deps.money(user.id, period)
  if (kind === 'weekly') {
    const ahead = { from: addDays(period.to, 1), to: addDays(period.to, 7) }
    const [money, bills] = await Promise.all([deps.money(user.id, ahead), deps.bills(user.id)])
    input.money = money
    const falling = bills.map((b) => Number(b.amount) * billDates(b, ahead).length).filter((n) => n > 0)
    input.bills = {
      count: bills.reduce((n, b) => n + billDates(b, ahead).length, 0),
      total: falling.reduce((a, b) => a + b, 0),
    }
  }
  return input
}
