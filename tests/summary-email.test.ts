import { describe, expect, it, vi } from 'vitest'
import {
  addDays, biggerSummariesNear, billDates, budgetUse, buildSummary, duePeriods, hasEnough, isQuietWeek, monthBeforeFor, monthPoint, yearLinePeriod,
  type Stats, type SummaryInput,
} from '../supabase/functions/notifications/summary.ts'
import { renderHtml, renderText } from '../supabase/functions/notifications/render.ts'
import { DAILY_LIMIT, runSummaries, sendTestSummary, type SummaryDeps, type SummaryUser } from '../supabase/functions/notifications/run.ts'
import { generateOccurrences } from '../src/lib/recurring'
import { parseDate } from '../src/lib/utils'

const stats = (over: Partial<Stats> = {}): Stats => ({
  entries: 12, expense_entries: 11, spend_days: 6, income: 0, spent: 1000, regular: 1000, first_entry: '2025-01-01',
  categories: [{ id: 'f', name: 'Food', spent: 600, regular: 600 }, { id: 't', name: 'Transport', spent: 400, regular: 400 }],
  top_day: { date: '2026-11-05', amount: 300 }, largest: { category: 'Food', amount: 150 }, months: [], ...over,
})
const input = (over: Partial<SummaryInput> = {}): SummaryInput => ({
  kind: 'monthly', period: { from: '2026-11-01', to: '2026-11-30' },
  profile: { currency: 'BDT', transaction_mode: 'both', email_hide_amounts: false },
  stats: stats(), previous: stats(), budgets: [], ...over,
})
const text = (i: SummaryInput) => renderText(buildSummary(i), 'https://app.test')
const kinds = (day: string) => duePeriods(day).map((d) => d.kind)

describe('when summaries are due', () => {
  it('weeks run Monday to Sunday, across New Year too', () => {
    expect(duePeriods('2027-01-04').find((d) => d.kind === 'weekly')?.period).toEqual({ from: '2026-12-28', to: '2027-01-03' })
  })
  it('sends the year first, then the month, then the week', () => {
    expect(kinds('2028-01-03')).toEqual(['yearly', 'monthly', 'weekly'])
    expect(duePeriods('2028-01-03')[0].period).toEqual({ from: '2027-01-01', to: '2027-12-31' })
  })
  it('sends nothing early, and drops a week that is more than 2 days late', () => {
    expect(kinds('2027-01-01')).toEqual([])
    expect(kinds('2026-12-16')).toEqual(['weekly'])
    expect(kinds('2026-12-17')).toEqual([])
    expect(kinds('2026-12-02')).toEqual(['monthly', 'weekly'])
  })
  it('knows which weeks clash with a bigger summary', () => {
    const near = (from: string, to: string) => biggerSummariesNear({ from, to }).map((b) => b.kind)
    expect(near('2026-12-28', '2027-01-03')).toEqual(['monthly', 'yearly']) // Monday 4 January
    expect(near('2026-11-23', '2026-11-29')).toEqual(['monthly'])           // Monday 30 November, month due Wednesday
    expect(near('2026-12-14', '2026-12-20')).toEqual([])
  })
})

describe('who gets one', () => {
  it('needs 5 expenses on 3 days for a week, and 3 entries for a month', () => {
    const both = { transaction_mode: 'both' }
    expect(hasEnough('weekly', stats({ expense_entries: 5, spend_days: 3 }), both)).toBe(true)
    expect(hasEnough('weekly', stats({ expense_entries: 9, spend_days: 2 }), both)).toBe(false)
    expect(hasEnough('weekly', stats({ expense_entries: 4, spend_days: 4 }), both)).toBe(false)
    expect(hasEnough('monthly', stats({ entries: 3, expense_entries: 0 }), both)).toBe(true)
    expect(hasEnough('monthly', stats({ entries: 3, expense_entries: 0 }), { transaction_mode: 'expenses_only' })).toBe(false)
  })
})

describe('income', () => {
  it('is never mentioned to someone who tracks only expenses', () => {
    const profile = { currency: 'BDT', transaction_mode: 'expenses_only', email_hide_amounts: false }
    for (const kind of ['weekly', 'monthly', 'yearly'] as const) {
      expect(text(input({ kind, profile, stats: stats({ income: 500 }) }))).not.toMatch(/income|left over|earned/i)
    }
  })
  it('is not shown as zero when none was added', () => {
    const out = text(input())
    expect(out).toContain('No income was added this month.')
    expect(out).not.toMatch(/Income: |Left over/)
  })
  it('shows what is left, or the overspend', () => {
    expect(text(input({ stats: stats({ income: 4000 }) }))).toMatch(/Income: ৳4,000[^]*Left over: ৳3,000[^]*You kept 75% of your income/)
    expect(text(input({ stats: stats({ income: 400 }) }))).toMatch(/Spent more than earned: ৳600/)
  })
  it('a month with only income has no spending lines', () => {
    const out = text(input({ stats: stats({ income: 400, spent: 0, regular: 0, categories: [], top_day: null, largest: null, spend_days: 0 }) }))
    expect(out).toContain('Income: ৳400')
    expect(out).not.toMatch(/Spent|Where it went|no spending|NaN/)
  })
})

describe('comparisons', () => {
  it('uses a percentage, or the difference when the earlier amount was tiny', () => {
    expect(text(input({ previous: stats({ regular: 800, spent: 800 }) }))).toContain('That is 25% more than the month before.')
    expect(text(input({ previous: stats({ regular: 10, spent: 10 }) }))).toContain('That is ৳990 more than the month before.')
  })
  it('says nothing without a proper earlier period', () => {
    expect(text(input({ stats: stats({ first_entry: '2026-10-20' }) }))).not.toContain('the month before')
    expect(text(input({ previous: stats({ regular: 0, spent: 0 }) }))).not.toContain('the month before')
  })
  it('keeps events out of it', () => {
    const out = text(input({ stats: stats({ spent: 5000 }) }))
    expect(out).toContain('Everyday spending was about the same as the month before.')
    expect(out).toContain('Trips and events: ৳4,000, 80% of your spending.')
  })
  it('points out one large purchase', () => {
    expect(text(input({ stats: stats({ largest: { category: 'Shopping', amount: 700 } }) }))).toContain('One purchase in Shopping (৳700) was 70% of the month\'s spending. Without it, the average is ৳10 a day.')
    const week = stats({ spent: 1500, largest: { category: 'Shopping', amount: 700 } })
    expect(text(input({ kind: 'weekly', period: { from: '2026-11-02', to: '2026-11-08' }, stats: week }))).toContain('was 70% of the week\'s everyday spending.')
  })
})

describe('weekly comparison', () => {
  const week = (over: Partial<SummaryInput> = {}) => text(input({ kind: 'weekly', period: { from: '2026-12-14', to: '2026-12-20' }, ...over }))
  it('shows the week before, or says why it cannot', () => {
    expect(week({ previous: stats({ spent: 800, regular: 800 }) })).toMatch(/The week before: ৳800[^]*That is 25% more than the week before\./)
    expect(week({ stats: stats({ first_entry: '2026-12-11' }) })).toContain('No comparison with the week before yet: your first entry is from 11 December.')
    expect(week({ previous: stats({ spent: 0, regular: 0 }) })).toContain('There was no everyday spending the week before to compare with.')
  })
})

describe('quiet weeks', () => {
  const none = stats({ entries: 0, expense_entries: 0, spend_days: 0, spent: 0, regular: 0, categories: [], top_day: null, largest: null })
  const few = stats({ entries: 3, expense_entries: 3, spend_days: 2, spent: 450, regular: 450 })
  const quiet = (over: Partial<SummaryInput> = {}) => buildSummary(input({
    kind: 'weekly', quiet: true, period: { from: '2026-12-21', to: '2026-12-27' }, stats: few,
    previous: stats({ expense_entries: 8, spent: 2100, regular: 2100 }), ...over,
  }))
  const out = (s: ReturnType<typeof quiet>) => renderText(s, 'https://app.test')
  it('are for people who added something in the last two weeks', () => {
    const both = { transaction_mode: 'both' }
    expect(isQuietWeek(few, none, both)).toBe(true)
    expect(isQuietWeek(none, few, both)).toBe(true)
    expect(isQuietWeek(none, none, both)).toBe(false)
    expect(isQuietWeek(stats(), none, both)).toBe(false)
    expect(isQuietWeek({ ...none, entries: 2 }, none, { transaction_mode: 'expenses_only' })).toBe(false)
  })
  it('say what was added, and the week before, without praise', () => {
    const s = quiet()
    expect(s.subject).toBe('A quiet week: 21 to 27 December')
    expect(out(s)).toMatch(/This week: 3 expenses, ৳450[^]*The week before: 8 expenses, ৳2,100[^]*5 days with no personal expenses recorded\./)
    expect(out(s)).not.toMatch(/less|saved|Where it went/)
    expect(out(quiet({ stats: none }))).toMatch(/This week: No expenses[^]*7 days with no personal/)
  })
  it('do not compare for someone who just started, or count days before that', () => {
    const text = out(quiet({ stats: { ...few, first_entry: '2026-12-25' } }))
    expect(text).toContain('1 day with no personal')
    expect(text).toContain('your first entry is from 25 December')
    expect(text).not.toContain('The week before:')
  })
  it('hide amounts when asked', () => {
    const text = out(quiet({ profile: { currency: 'BDT', transaction_mode: 'both', email_hide_amounts: true }, monthSoFar: { now: few, then: stats() } }))
    expect(text).toContain('This week: 3 expenses on 2 days')
    expect(text).toContain('December ends on Thursday 31. Spending so far is 45% of November\'s total.')
    expect(text).not.toMatch(/৳|450|2,100/)
  })
})

describe('time of month', () => {
  it('each point comes once a month and never near the monthly summary', () => {
    const seen = new Map<string, number>()
    for (let monday = '2024-01-01'; monday < '2032-01-01'; monday = addDays(monday, 7)) {
      const week = { from: addDays(monday, -7), to: addDays(monday, -1) }
      const point = monthPoint(week)
      if (!point) continue
      const key = `${monday.slice(0, 7)} ${point}`
      seen.set(key, (seen.get(key) ?? 0) + 1)
      expect(biggerSummariesNear(week).filter((b) => b.kind === 'monthly')).toEqual([])
      expect(week.to.slice(0, 7)).toBe(monday.slice(0, 7))
    }
    expect(new Set(seen.values())).toEqual(new Set([1]))
    expect(seen.size).toBe(8 * 12 * 3)
  })
  it('compares with the same days at first, then with the whole month', () => {
    expect(monthBeforeFor({ from: '2026-11-30', to: '2026-12-06' }, 'start')).toEqual({ from: '2026-11-01', to: '2026-11-06' })
    expect(monthBeforeFor({ from: '2026-12-21', to: '2026-12-27' }, 'end')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
  })
  const line = (from: string, to: string, over: Partial<SummaryInput> = {}) =>
    text(input({ kind: 'weekly', period: { from, to }, monthSoFar: { now: stats({ spent: 480, regular: 480 }), then: stats() }, ...over }))
  it('says one thing at each point', () => {
    expect(line('2026-11-30', '2026-12-06')).toContain('Spending so far is ৳480, against ৳1,000 in the same days of November.')
    expect(line('2026-12-07', '2026-12-13')).toContain('About halfway through December. Spending so far is 48% of November\'s total.')
    expect(line('2026-12-21', '2026-12-27')).toContain('December ends on Thursday 31. Spending so far is ৳480, against ৳1,000 in all of November.')
    expect(line('2026-12-14', '2026-12-20')).not.toContain('so far')
  })
  it('needs a full month before', () => {
    expect(line('2026-12-21', '2026-12-27', { stats: stats({ first_entry: '2026-11-20' }) })).not.toContain('December so far')
  })
})

describe('time of year', () => {
  const months = [{ month: '2026-03', spent: 900 }, { month: '2026-04', spent: 300 }, { month: '2026-05', spent: 600 }]
  const line = (from: string, to: string, over: Partial<SummaryInput> = {}) =>
    text(input({ period: { from, to }, year: stats({ spent: 1800, regular: 1800, months }), ...over }))
  it('reads the right dates', () => {
    expect(yearLinePeriod({ from: '2027-01-01', to: '2027-01-31' })).toEqual({ from: '2026-01-01', to: '2026-12-31' })
    expect(yearLinePeriod({ from: '2026-06-01', to: '2026-06-30' })).toEqual({ from: '2026-01-01', to: '2026-06-30' })
    expect(yearLinePeriod({ from: '2026-02-01', to: '2026-02-28' })).toBeNull()
  })
  it('January looks back at an average month', () => {
    expect(line('2027-01-01', '2027-01-31')).toContain('You spent ৳1,000, against an average of ৳150 a month in 2026.')
    // The half month at the start is left out: 900 over April to December
    expect(line('2027-01-01', '2027-01-31', { stats: stats({ first_entry: '2026-03-20' }) })).toContain('average of ৳100 a month')
    expect(line('2027-01-01', '2027-01-31', { stats: stats({ first_entry: '2026-11-01' }) })).not.toContain('The first month of')
    expect(line('2027-01-01', '2027-01-31', { stats: stats({ first_entry: '2027-01-02' }) })).not.toContain('The first month of')
  })
  it('June and November give the year so far', () => {
    expect(line('2026-06-01', '2026-06-30')).toMatch(/Halfway through 2026\nYou have spent ৳1,800 so far\. The highest month was March \(৳900\)\./)
    expect(line('2026-11-01', '2026-11-30', { stats: stats({ first_entry: '2026-03-02' }) })).toMatch(/One month left in 2026\nYou have spent ৳1,800 since your first entry in March\./)
  })
  it('hides amounts', () => {
    const profile = { currency: 'BDT', transaction_mode: 'both', email_hide_amounts: true }
    expect(line('2026-06-01', '2026-06-30', { profile })).toContain('Halfway through 2026\nThe highest month was March.')
    expect(line('2027-01-01', '2027-01-31', { profile })).toContain('much more than in an average month of 2026')
    expect(line('2027-01-01', '2027-01-31', { profile })).not.toMatch(/৳|1,000/)
  })
})

describe('budgets and bills', () => {
  const budget = { category_id: 'f', monthly_limit: 500, rollover: true, created_at: '2026-01-01T00:00:00Z', name: 'Food' }
  it('rolls over like the app, and skips budgets made later', () => {
    const last = stats({ categories: [{ id: 'f', name: 'Food', spent: 300, regular: 300 }] })
    expect(budgetUse([budget], stats(), last, '2026-11-01')).toEqual([{ name: 'Food', spent: 600, limit: 700, pct: 86 }])
    expect(budgetUse([{ ...budget, created_at: '2026-12-01T00:00:00Z' }], stats(), last, '2026-11-01')).toEqual([])
  })
  it('finds the same bill dates as the app', () => {
    const from = '2027-02-01', to = '2028-03-31'
    for (const cadence of ['Weekly', 'Monthly', 'Yearly'] as const) {
      for (const start_date of ['2024-02-29', '2026-01-31', '2027-06-15']) {
        for (const end_date of [null, '2027-09-30']) {
          expect(billDates({ cadence, start_date, end_date, amount: 1 }, { from, to }))
            .toEqual(generateOccurrences({ cadence, start_date, end_date }, parseDate(from), parseDate(to)))
        }
      }
    }
  })
})

describe('year-end', () => {
  const year = (over: Partial<SummaryInput> = {}) => input({
    kind: 'yearly', period: { from: '2026-01-01', to: '2026-12-31' }, budgets: [{ name: 'Food', spent: 600, limit: 500, pct: 120 }],
    stats: stats({ income: 9000, months: [{ month: '2026-10', spent: 200 }, { month: '2026-11', spent: 500 }, { month: '2026-12', spent: 300 }] }),
    money: { lent: 50, owed: 0, returns: 20, collect: 0, collect_count: 0, pay: 0, pay_count: 0 },
    december: { stats: stats({ spent: 300, regular: 300 }), previous: stats({ regular: 500, spent: 500 }) }, ...over,
  })
  it('covers the year and December', () => {
    const out = text(year())
    expect(out).toContain('Highest: November. Lowest: October.')
    expect(out).toContain('40% less than November')
    expect(out).toContain('Budgets in December')
    expect(out).toContain('Still owed to you: ৳50')
    expect(out).not.toContain('You still owe')
  })
  it('says when the first entry was later in the year', () => {
    expect(text(year({ stats: stats({ first_entry: '2026-10-04' }) }))).toContain('Since your first entry in October')
  })
})

it('hidden amounts never appear, in any email', () => {
  const profile = { currency: 'GBP', transaction_mode: 'both', email_hide_amounts: true }
  const money = { lent: 777, owed: 777, returns: 777, collect: 777, collect_count: 1, pay: 777, pay_count: 2 }
  const s = stats({ income: 7770, spent: 1777, largest: { category: 'Food', amount: 777 }, months: [{ month: '2026-10', spent: 777 }, { month: '2026-11', spent: 1777 }, { month: '2026-12', spent: 1777 }] })
  for (const kind of ['weekly', 'monthly', 'yearly'] as const) {
    for (const regular of [10, 800]) {
      const summary = buildSummary(input({
        kind, profile, stats: s, previous: stats({ regular, categories: [] }), money, bills: { count: 1, total: 777 },
        budgets: [{ name: 'Food', spent: 1777, limit: 777, pct: 229 }], december: { stats: s, previous: stats({ regular }) },
      }))
      const out = renderHtml(summary, 'https://app.test') + renderText(summary, 'https://app.test')
      expect(out).not.toMatch(/£|৳|777|1,000/)
      expect(out).toContain('Food')
    }
  }
})

it('category names cannot add HTML', () => {
  const html = renderHtml(buildSummary(input({ stats: stats({ categories: [{ id: 'x', name: '<img src=x>', spent: 1000, regular: 1000 }] }) })), 'https://app.test')
  expect(html.match(/<img[^>]*src="?[^" >]*/g)).toEqual([expect.stringContaining('https://app.test/pwa-192.png')]) // only our logo
  expect(html).toContain('&lt;img')
})

describe('sending', () => {
  const user = (id: string, over: Partial<SummaryUser> = {}): SummaryUser => ({
    id, email: `${id}@example.com`, currency: 'BDT', transaction_mode: 'both', email_hide_amounts: false,
    notify_weekly_digest: true, notify_monthly_digest: true, notify_year_end: true, ...over,
  })
  /** Runs one day after another against the same log */
  function world(users: SummaryUser[], over: Partial<SummaryDeps> = {}) {
    const log = new Map<string, { status: string; attempts: number; day: string }>()
    const sent: string[] = []
    const deps = (today: string): SummaryDeps => ({
      today, outOfTime: () => false,
      users: async () => users,
      finished: async () => new Set([...log].filter(([, r]) => r.status !== 'failed').map(([k]) => k)),
      stats: async () => stats(),
      money: async () => ({ lent: 0, owed: 0, returns: 0, collect: 0, collect_count: 0, pay: 0, pay_count: 0 }),
      budgets: async () => [], bills: async () => [],
      claim: async (id, kind, start, limit) => {
        const key = `${id}|${kind}|${start}`
        const row = log.get(key)
        if (row && (row.status !== 'failed' || row.attempts >= 3)) return 'done'
        if ([...log.values()].filter((r) => r.day === today).length >= limit) return 'full'
        log.set(key, { status: 'sending', attempts: (row?.attempts ?? 0) + 1, day: today })
        return 'claimed'
      },
      finish: async (id, kind, start, status) => { log.get(`${id}|${kind}|${start}`)!.status = status },
      send: async (u, summary) => { sent.push(`${today} ${u.id} ${summary.subject}`) },
      ...over,
    })
    return { run: (today: string) => runSummaries(deps(today)), deps, sent, log }
  }
  const days = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `2027-01-${String(from + i).padStart(2, '0')}`)

  it('one email at New Year, and the next weekly a week later', async () => {
    const w = world([user('a'), user('noyear', { notify_year_end: false }), user('none', { notify_year_end: false, notify_monthly_digest: false })])
    for (const day of days(1, 11)) { await w.run(day); await w.run(day) }
    expect(w.sent).toEqual([
      '2027-01-02 noyear Your December 2026 summary',
      '2027-01-03 a Your 2026 summary',
      '2027-01-04 none Your week: 28 December to 3 January',
      '2027-01-11 a Your week: 4 to 10 January',
      '2027-01-11 noyear Your week: 4 to 10 January',
      '2027-01-11 none Your week: 4 to 10 January',
    ])
  })
  it('a test goes to one account only, and leaves the real one to come', async () => {
    const w = world([user('a'), user('b', { notify_weekly_digest: false })])
    const day = '2026-12-26'
    expect(await sendTestSummary(w.deps(day), 'b', 'weekly')).toEqual({ sent: true, from: '2026-12-14', to: '2026-12-20' })
    expect(await sendTestSummary(w.deps(day), 'b', 'monthly')).toMatchObject({ from: '2026-11-01', to: '2026-11-30' })
    expect(await sendTestSummary(w.deps(day), 'b', 'yearly')).toMatchObject({ from: '2025-01-01', to: '2025-12-31' })
    expect(await sendTestSummary(w.deps(day), 'nobody', 'weekly')).toMatchObject({ sent: false })
    expect(w.sent).toHaveLength(3)
    expect(w.sent[0]).toBe(`${day} b Test: Your week: 14 to 20 December`)
    expect(w.log.size).toBe(0)

    const quiet = world([user('a')], { stats: async () => stats({ expense_entries: 1, spend_days: 1 }) })
    expect(await sendTestSummary(quiet.deps(day), 'a', 'weekly')).toMatchObject({ sent: true })
    expect(quiet.sent).toEqual([`${day} a Test: A quiet week: 14 to 20 December`])
    const empty = world([user('a')], { stats: async () => stats({ entries: 0, expense_entries: 0, spend_days: 0 }) })
    expect(await sendTestSummary(empty.deps(day), 'a', 'weekly')).toMatchObject({ sent: false, reason: 'not enough entries' })
    expect(empty.sent).toEqual([])
  })
  it('quiet weeks come after everyone else, once, and stop when nothing is added', async () => {
    const quiet = stats({ entries: 2, expense_entries: 2, spend_days: 1 })
    const none = stats({ entries: 0, expense_entries: 0, spend_days: 0, spent: 0, regular: 0, categories: [] })
    const w = world([user('quiet'), user('off', { notify_weekly_digest: false }), user('gone'), user('busy')], {
      stats: async (id, p) => (id === 'busy' ? stats() : id === 'gone' || p.from > '2026-12-13' ? none : quiet),
    })
    for (const day of ['2026-12-14', '2026-12-15', '2026-12-21', '2026-12-28']) await w.run(day)
    expect(w.sent).toEqual([
      '2026-12-14 busy Your week: 7 to 13 December', '2026-12-14 quiet A quiet week: 7 to 13 December',
      '2026-12-21 busy Your week: 14 to 20 December', '2026-12-21 quiet A quiet week: 14 to 20 December',
      '2026-12-28 busy Your week: 21 to 27 December',
    ])
  })
  it('stops at the daily limit and carries on the next day', async () => {
    const w = world(Array.from({ length: DAILY_LIMIT + 5 }, (_, i) => user(`u${i}`)))
    expect(await w.run('2026-11-02')).toEqual({ sent: DAILY_LIMIT, failed: 0, left_for_tomorrow: true })
    expect(await w.run('2026-11-03')).toMatchObject({ sent: 5 })
    expect(new Set(w.sent.map((s) => s.split(' ')[1])).size).toBe(DAILY_LIMIT + 5)
  })
  it('retries a failure at most three times and goes on with the others', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const tries: string[] = []
    const w = world([user('bad'), user('good')], { send: async (u) => { tries.push(u.id); if (u.id === 'bad') throw new Error('no') } })
    for (const day of ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']) await w.run(day)
    expect(tries.filter((t) => t === 'bad')).toHaveLength(3)
    expect(tries.filter((t) => t === 'good')).toHaveLength(1)
  })
  it('gives up for the day when every email fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const w = world(Array.from({ length: 20 }, (_, i) => user(`u${i}`)), { send: async () => { throw new Error('limit') } })
    expect(await w.run('2026-11-02')).toEqual({ sent: 0, failed: 5, left_for_tomorrow: true })
  })
})
