import { useState, useMemo, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { motion } from 'framer-motion'
import { CalendarDays, ChevronLeft, ChevronRight, Home, Settings } from 'lucide-react'
import {
  ResponsiveContainer,
  LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from 'recharts'
import { staggerContainer, staggerItem } from '@/lib/animations'
import { formatCurrency, getActiveCurrency, getActiveCurrencySymbol, parseDate, round2, toISODateString } from '@/lib/utils'
import {
  averageMonths, bucketSize, buildSpendBuckets, buildTrend, elapsedDays, formatMonth, inPeriod,
  resolvePeriod, spendByDate, sumAmounts, topWithRest,
} from '@/lib/analyticsPeriod'
import { mergeHouseholdShares } from '@/lib/aiHouseholdShare'
import { getAnalyticsSources, setAnalyticsSources, type AnalyticsSources } from '@/lib/analyticsPrefs'
import { isCurrencyCompatible } from '@/lib/householdBridge'
import { formatPaymentMethod } from '@/lib/region'
import { useExpenses } from '@/hooks/useExpenses'
import { useHouseholdShares } from '@/hooks/useHouseholdShares'
import { useBudgets } from '@/hooks/useBudgets'
import { useNoSpendStreak } from '@/hooks/useNoSpendStreak'
import AIHub from '@/components/ai/AIHub'
import FinancialAdvisorChat from '@/components/ai/FinancialAdvisorChat'
import PeriodPicker, { type PeriodChoice } from '@/components/analytics/PeriodPicker'
import ComparisonCard from '@/components/analytics/ComparisonCard'
import SourcesCard from '@/components/analytics/SourcesCard'
import SpendingForecast from '@/components/analytics/SpendingForecast'
import TrendArrow from '@/components/common/TrendArrow'
import ErrorBanner from '@/components/common/ErrorBanner'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import { isAIEnabled } from '@/lib/groq'
import { CHART_COLORS, TOOLTIP_STYLE } from '@/lib/chartTheme'
import './AnalyticsPage.css'

// ── Helpers ──────────────────────────────────────────────────────────────────
function fmtK(v: number) {
  const symbol = getActiveCurrencySymbol()
  if (v >= 100000) return `${symbol}${(v / 1000).toFixed(0)}k`
  if (v >= 10000)  return `${symbol}${(v / 1000).toFixed(1)}k`
  return `${symbol}${v.toLocaleString()}`
}

const SPEND_CHART_TITLE = { day: 'Daily spending', week: 'Weekly spending', month: 'Monthly spending' } as const

type Tab = 'overview' | 'habits' | 'ai' | 'advisor'

export default function AnalyticsPage() {
  const isExpensesOnly = useIsExpensesOnly()
  const [tab, setTab] = useState<Tab>('overview')
  const [sources, setSources] = useState(getAnalyticsSources)
  const toggleSource = (key: keyof AnalyticsSources) => {
    const next = { ...sources, [key]: !sources[key] }
    setSources(next)
    setAnalyticsSources(next)
  }
  const currentMonth = toISODateString(new Date()).slice(0, 7)
  const [choice, setChoice] = useState<PeriodChoice>({
    preset: 'this_month', month: currentMonth, from: `${currentMonth.slice(0, 4)}-01`, to: currentMonth,
  })
  const [calendarMonth, setCalendarMonth] = useState<string | null>(null)

  // Everything is worked out from the full history, so any period is complete
  const txnsQ = useExpenses({ from: null, to: null })
  const { data: txns = [] } = txnsQ
  const sharesQ = useHouseholdShares()
  const shareData = sharesQ.data
  const isLoading = txnsQ.isLoading || (sources.household && sharesQ.isLoading)
  const hasHousehold = Boolean(shareData?.households.length)
  const currency = getActiveCurrency()

  const ownTxns = useMemo(
    () => (sources.events ? txns : txns.filter((t) => !t.event_id)),
    [txns, sources.events],
  )
  // Household adds only the user's own share, on the date of the expense.
  // Payments between members are never spending or income.
  const allTxns = useMemo(
    () => mergeHouseholdShares(ownTxns, sources.household ? shareData : undefined, { currency }),
    [ownTxns, shareData, sources.household, currency],
  )
  // Taken before Events is applied, so that button doesn't change "All time"
  const firstDate = useMemo(
    () => [...txns, ...allTxns].reduce<string | null>((min, t) => (!min || t.txn_date < min ? t.txn_date : min), null),
    [txns, allTxns],
  )
  const firstMonth = firstDate?.slice(0, 7) ?? null

  const period = useMemo(() => resolvePeriod(choice.preset, { ...choice, firstMonth }), [choice, firstMonth])
  const periodTxns = useMemo(() => allTxns.filter((t) => inPeriod(t.txn_date, period)), [allTxns, period])
  const otherCurrency = useMemo(() => {
    if (!sources.household || !shareData) return []
    const spentIn = new Set(shareData.shares.filter((x) => inPeriod(x.date, period)).map((x) => x.householdId))
    return shareData.households.filter((h) => spentIn.has(h.id) && !isCurrencyCompatible(h.currency, currency))
  }, [shareData, sources.household, period, currency])
  const includesCurrentMonth = period.months.includes(currentMonth)
  // The month for everything that can only show one: the calendar and the AI tabs
  const focusMonth = includesCurrentMonth ? currentMonth : period.endMonth

  const { data: budgetRows = [] } = useBudgets(focusMonth)
  // The forecast and a single month compare against that month's limit, rollover included
  const budgets = useMemo(() => budgetRows.map((b) => ({ ...b, monthly_limit: b.effective_limit })), [budgetRows])
  const streakTxns = useMemo(() => {
    const today = toISODateString(new Date())
    return allTxns.filter((t) => t.txn_date <= today)
  }, [allTxns])
  const streak = useNoSpendStreak(streakTxns)

  const trendData = useMemo(
    () => buildTrend(allTxns, period, firstMonth).map((d) => ({ ...d, month: formatMonth(d.month, 'axis') })),
    [allTxns, period, firstMonth],
  )
  const avgMonths = useMemo(() => averageMonths(period, firstMonth), [period, firstMonth])
  const emptyText = isLoading ? 'Loading…' : `No expenses in ${period.isSingleMonth ? period.label : 'this period'}.`

  const categoryData = useMemo(() => {
    const map: Record<string, number> = {}
    for (const t of periodTxns) {
      if (t.type !== 'Expense') continue
      const key = t.category?.name ?? (t.event ? `${t.event.name} (Event)` : 'Uncategorised')
      map[key] = (map[key] ?? 0) + t.amount
    }
    return topWithRest(map, CHART_COLORS.length)
  }, [periodTxns])

  const byDate = useMemo(() => spendByDate(periodTxns), [periodTxns])
  const spendBars = useMemo(() => buildSpendBuckets(byDate, period, firstMonth), [byDate, period, firstMonth])
  const topDays = useMemo(
    () => Object.entries(byDate).map(([date, amount]) => ({ date, amount })).sort((a, b) => b.amount - a.amount).slice(0, 8),
    [byDate],
  )

  // Payment method split
  const methodData = useMemo(() => {
    const map: Record<string, number> = {}
    periodTxns.filter((t) => t.type === 'Expense').forEach((t) => {
      const key = t.shared_expense_id
        ? 'Household share'
        : t.payment_method ? formatPaymentMethod(t.payment_method) : 'Unknown'
      map[key] = (map[key] ?? 0) + t.amount
    })
    return Object.entries(map).map(([name, value]) => ({ name, value: round2(value) })).sort((a, b) => b.value - a.value)
  }, [periodTxns])

  // Budget vs actual. Past limits aren't saved, so a longer period compares its
  // average month with today's limit, without rollover.
  const budgetData = useMemo(() => {
    const counted = new Set(avgMonths)
    const spendMap: Record<string, number> = {}
    for (const t of periodTxns) {
      if (t.type !== 'Expense' || !t.category_id) continue
      if (!period.isSingleMonth && !counted.has(t.txn_date.slice(0, 7))) continue
      spendMap[t.category_id] = (spendMap[t.category_id] ?? 0) + t.amount
    }
    const divisor = period.isSingleMonth ? 1 : avgMonths.length
    return budgetRows
      .filter((b) => b.category)
      .map((b) => ({
        name:   b.category!.name,
        Budget: period.isSingleMonth ? b.effective_limit : b.monthly_limit,
        Actual: round2((spendMap[b.category_id] ?? 0) / divisor),
      }))
      .sort((a, b) => b.Actual - a.Actual)
  }, [periodTxns, budgetRows, period, avgMonths])
  const actualLabel = period.isSingleMonth ? 'Actual' : 'Average month'

  // No-spend calendar: one month at a time, moved with the arrows
  const shownMonth = calendarMonth && period.months.includes(calendarMonth) ? calendarMonth : focusMonth
  const shownIndex = period.months.indexOf(shownMonth)
  const calendarData = useMemo(() => {
    const [y, m] = shownMonth.split('-').map(Number)
    const spendMap = Object.fromEntries(Object.entries(byDate).filter(([d]) => d.startsWith(shownMonth)))
    return {
      daysInMonth: new Date(y, m, 0).getDate(),
      firstDow: new Date(y, m - 1, 1).getDay(), // 0=Sun
      spendMap,
      maxSpend: Math.max(...Object.values(spendMap), 1),
      y,
      m,
    }
  }, [byDate, shownMonth])

  const spent = useMemo(() => sumAmounts(periodTxns, 'Expense'), [periodTxns])
  const income = useMemo(() => sumAmounts(periodTxns, 'Income'), [periodTxns])
  const avgDaily = spent / elapsedDays(period, firstMonth)
  const avgMonthly = useMemo(() => {
    const counted = new Set(avgMonths)
    return sumAmounts(periodTxns.filter((t) => counted.has(t.txn_date.slice(0, 7))), 'Expense') / avgMonths.length
  }, [periodTxns, avgMonths])
  const year = period.endMonth.slice(0, 4)
  const yearlyExpense = useMemo(
    () => sumAmounts(allTxns.filter((t) => t.txn_date.startsWith(year)), 'Expense'),
    [allTxns, year],
  )
  const when = !period.isSingleMonth ? '' : period.endMonth === currentMonth ? ' this month' : ` in ${formatMonth(period.endMonth)}`

  return (
    <motion.div className={`analytics-page${tab === 'advisor' ? ' analytics-page-wide' : ''}`} variants={staggerContainer} initial="initial" animate="animate">
      {/* Header */}
      <motion.div variants={staggerItem} className="analytics-header">
        <div>
          <h1 className="page-title">Analytics</h1>
          <p className="page-subtitle">Spending trends, breakdowns and habits · {period.label}</p>
        </div>
        <div className="analytics-header-controls">
          <div className="analytics-sources" role="group" aria-label="What to count">
            <span className="analytics-sources-label">Count</span>
            <SourceButton label="Events" icon={<CalendarDays size={14} />} on={sources.events} onToggle={() => toggleSource('events')} />
            {(hasHousehold || sources.household) && (
              <SourceButton label="Household" icon={<Home size={14} />} on={sources.household} onToggle={() => toggleSource('household')} />
            )}
          </div>
          <PeriodPicker value={choice} onChange={setChoice} />
        </div>
      </motion.div>

      {(txnsQ.isError || (sources.household && sharesQ.isError)) && (
        <ErrorBanner onRetry={() => { txnsQ.refetch(); sharesQ.refetch() }} />
      )}
      {otherCurrency.length > 0 && (
        <p className="analytics-source-note">
          Not counted, because the currency isn't {currency}: {otherCurrency.map((h) => `${h.name} (${h.currency})`).join(', ')}
        </p>
      )}

      {/* Summary KPIs */}
      <motion.div className="analytics-kpis" variants={staggerItem}>
        {(() => {
          const net = round2(income - spent)
          return [
            { label: `Spent${when}`, value: formatCurrency(spent), color: 'var(--accent-coral)', arrow: undefined as boolean | undefined },
            ...(isExpensesOnly ? [] : [
              { label: `Income${when}`, value: formatCurrency(income), color: 'var(--accent-teal)' },
              { label: 'Net (income−spent)', value: `${net >= 0 ? '+' : ''}${formatCurrency(net)}`, color: net >= 0 ? 'var(--accent-teal)' : 'var(--accent-red)', arrow: net >= 0 },
            ]),
            { label: 'Daily avg', value: formatCurrency(Math.round(avgDaily)), color: '#C2A24E' },
            period.isSingleMonth
              ? { label: `${year} total spent`, value: formatCurrency(yearlyExpense), color: '#3E9B72' }
              : { label: 'Avg per full month', value: formatCurrency(Math.round(avgMonthly)), color: '#3E9B72' },
            { label: 'No-spend streak',   value: `${streak} day${streak !== 1 ? 's' : ''}`, color: 'var(--accent-primary)' },
          ]
        })().map((k) => (
          <div key={k.label} className="analytics-kpi">
            <div className="analytics-kpi-label">{k.label}</div>
            {isLoading ? (
              <div className="skeleton analytics-kpi-loading" />
            ) : (
              <div className="analytics-kpi-value" style={{ color: k.color }}>{k.arrow !== undefined && <TrendArrow positive={k.arrow} size={15} />}{k.value}</div>
            )}
          </div>
        ))}
      </motion.div>

      {/* Tabs */}
      <motion.div className="analytics-tabs" variants={staggerItem}>
        <button className={`analytics-tab ${tab === 'overview' ? 'analytics-tab-active' : ''}`} onClick={() => setTab('overview')}>
          📊 Overview
        </button>
        <button className={`analytics-tab ${tab === 'habits' ? 'analytics-tab-active' : ''}`} onClick={() => setTab('habits')}>
          📅 Habits &amp; Budget
        </button>
        <button className={`analytics-tab ${tab === 'ai' ? 'analytics-tab-active analytics-tab-ai' : ''}`} onClick={() => setTab('ai')}>
          ✨ AI Insights
        </button>
        <button className={`analytics-tab ${tab === 'advisor' ? 'analytics-tab-active analytics-tab-ai' : ''}`} onClick={() => setTab('advisor')}>
          💬 AI Advisor
        </button>
      </motion.div>

      {tab === 'overview' && (
        <motion.div className="analytics-grid" variants={staggerContainer} initial="initial" animate="animate">

          {/* Month-end forecast: only while the period includes the month in progress */}
          {includesCurrentMonth && (
            <SpendingForecast transactions={ownTxns} budgets={budgets} withoutHousehold={sources.household} />
          )}

          <SourcesCard transactions={periodTxns} />
          <ComparisonCard transactions={allTxns} period={period} firstDate={firstDate} showIncome={!isExpensesOnly} />

          {/* Monthly trend */}
          <motion.div className="analytics-card analytics-card-wide" variants={staggerItem}>
            <h2 className="analytics-card-title">{period.isSingleMonth ? `Monthly trend (12 months to ${formatMonth(period.endMonth)})` : 'Monthly trend'}</h2>
            {trendData.length === 0 ? (
              <div className="analytics-empty">{isLoading ? 'Loading…' : 'No transactions yet.'}</div>
            ) : (
              <ResponsiveContainer width="100%" height={220}>
                <LineChart data={trendData} margin={{ top: 4, right: 16, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#212A24" vertical={false} />
                  <XAxis dataKey="month" tick={{ fill: '#8A968C', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tickFormatter={fmtK} tick={{ fill: '#8A968C', fontSize: 11 }} axisLine={false} tickLine={false} width={60} />
                  <Tooltip {...TOOLTIP_STYLE} formatter={(v) => formatCurrency(Number(v ?? 0))} />
                  <Legend wrapperStyle={{ fontSize: 12, color: '#8A968C' }} />
                  <Line type="monotone" dataKey="Expense" stroke="#C9736E" strokeWidth={2} dot={trendData.length === 1} />
                  {!isExpensesOnly && (
                    <Line type="monotone" dataKey="Income" stroke="#4FA981" strokeWidth={2} dot={trendData.length === 1} />
                  )}
                </LineChart>
              </ResponsiveContainer>
            )}
          </motion.div>

          {/* Category donut */}
          <motion.div className="analytics-card" variants={staggerItem}>
            <h2 className="analytics-card-title">Spending by category</h2>
            {categoryData.length === 0 ? (
              <div className="analytics-empty">{emptyText}</div>
            ) : (
              <>
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie
                      data={categoryData}
                      cx="50%" cy="50%"
                      innerRadius={55} outerRadius={85}
                      paddingAngle={2}
                      dataKey="value"
                      nameKey="name"
                    >
                      {categoryData.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip {...TOOLTIP_STYLE} formatter={(v) => formatCurrency(Number(v ?? 0))} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="analytics-legend">
                  {categoryData.map((c, i) => (
                    <div key={c.name} className="analytics-legend-item">
                      <div className="analytics-legend-dot" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
                      <span className="analytics-legend-name">{c.name}</span>
                      <span className="analytics-legend-value">{formatCurrency(c.value)}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </motion.div>

          {/* Spending bars: days, weeks or months, depending on the period */}
          <motion.div className="analytics-card" variants={staggerItem}>
            <h2 className="analytics-card-title">{SPEND_CHART_TITLE[bucketSize(period)]}</h2>
            {spendBars.every((d) => d.amount === 0) ? (
              <div className="analytics-empty">{emptyText}</div>
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={spendBars} margin={{ top: 4, right: 8, bottom: 0, left: 0 }} maxBarSize={period.isSingleMonth ? 6 : 24}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#212A24" vertical={false} />
                  <XAxis dataKey="key" tick={{ fill: '#8A968C', fontSize: 10 }} axisLine={false} tickLine={false}
                    interval={period.isSingleMonth ? 0 : 'preserveStartEnd'}
                    tickFormatter={(key: string) => {
                      const axis = spendBars.find((b) => b.key === key)?.axis ?? ''
                      return period.isSingleMonth && Number(axis) % 5 !== 0 ? '' : axis
                    }} />
                  <YAxis tickFormatter={fmtK} tick={{ fill: '#8A968C', fontSize: 10 }} axisLine={false} tickLine={false} width={50} />
                  <Tooltip {...TOOLTIP_STYLE} formatter={(v) => formatCurrency(Number(v ?? 0))} labelFormatter={(key) => spendBars.find((b) => b.key === key)?.label ?? ''} />
                  <Bar dataKey="amount" name="Spent" fill="#4FA981" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </motion.div>

          {/* Payment method */}
          <motion.div className="analytics-card" variants={staggerItem}>
            <h2 className="analytics-card-title">Payment method split</h2>
            {methodData.length === 0 ? (
              <div className="analytics-empty">{emptyText}</div>
            ) : (
              <>
                <ResponsiveContainer width="100%" height={180}>
                  <PieChart>
                    <Pie data={methodData} cx="50%" cy="50%" outerRadius={75} paddingAngle={2} dataKey="value" nameKey="name">
                      {methodData.map((_, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
                    </Pie>
                    <Tooltip {...TOOLTIP_STYLE} formatter={(v) => formatCurrency(Number(v ?? 0))} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="analytics-legend">
                  {methodData.map((d, i) => (
                    <div key={d.name} className="analytics-legend-item">
                      <div className="analytics-legend-dot" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
                      <span className="analytics-legend-name">{d.name}</span>
                      <span className="analytics-legend-value">{formatCurrency(d.value)}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </motion.div>

        </motion.div>
      )}

      {tab === 'habits' && (
        <motion.div className="analytics-grid" variants={staggerContainer} initial="initial" animate="animate">

          {/* Budget vs actual */}
          <motion.div className="analytics-card analytics-card-wide" variants={staggerItem}>
            <h2 className="analytics-card-title">Budget vs {period.isSingleMonth ? 'actual' : 'average month'}</h2>
            {sources.household && budgetData.length > 0 && (
              <p className="analytics-card-note">Budgets cover personal spending, so your household share isn't in here.</p>
            )}
            {!period.isSingleMonth && budgetData.length > 0 && (
              <p className="analytics-card-note">
                Average over {avgMonths.length} month{avgMonths.length === 1 ? '' : 's'}, against your limits today.
              </p>
            )}
            {budgetData.length === 0 ? (
              <div className="analytics-empty">No budget limits set. Add them in Settings → Budgets.</div>
            ) : (
              <ResponsiveContainer width="100%" height={Math.max(200, budgetData.length * 42)}>
                <BarChart data={budgetData} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 0 }} barSize={10}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#212A24" horizontal={false} />
                  <XAxis type="number" tickFormatter={fmtK} tick={{ fill: '#8A968C', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={90} tick={{ fill: '#8A968C', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip {...TOOLTIP_STYLE} formatter={(v) => formatCurrency(Number(v ?? 0))} />
                  <Legend wrapperStyle={{ fontSize: 12, color: '#8A968C' }} />
                  <Bar dataKey="Budget" fill="#212A24" radius={[0, 4, 4, 0]} />
                  <Bar dataKey="Actual" name={actualLabel} radius={[0, 4, 4, 0]} fill="#4FA981">
                    {budgetData.map((entry, idx) => (
                      <Cell
                        key={`${entry.name}-${idx}`}
                        fill={
                          entry.Actual > entry.Budget
                            ? '#C25B55'
                            : entry.Actual > entry.Budget * 0.8
                              ? '#C2A24E'
                              : '#4FA981'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </motion.div>

          {/* No-spend calendar */}
          <motion.div className="analytics-card" variants={staggerItem}>
            <h2 className="analytics-card-title">
              No-spend calendar
              <span className="analytics-streak-badge"> 🔥 {streak} day streak</span>
            </h2>
            {period.months.length > 1 && (
              <div className="analytics-calendar-nav">
                <button type="button" aria-label="Previous month" disabled={shownIndex <= 0}
                  onClick={() => setCalendarMonth(period.months[shownIndex - 1])}>
                  <ChevronLeft size={16} />
                </button>
                <span aria-live="polite">{formatMonth(shownMonth, 'long')}</span>
                <button type="button" aria-label="Next month" disabled={shownIndex >= period.months.length - 1}
                  onClick={() => setCalendarMonth(period.months[shownIndex + 1])}>
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
            <NoSpendCalendar {...calendarData} />
          </motion.div>

          {/* Top spending days */}
          <motion.div className="analytics-card" variants={staggerItem}>
            <h2 className="analytics-card-title">Biggest spending days</h2>
            {topDays.length === 0 ? (
              <div className="analytics-empty">{emptyText}</div>
            ) : (
              <div className="analytics-top-days">
                {topDays.map((d, i) => (
                  <div key={d.date} className="analytics-top-day-row">
                    <span className="analytics-top-day-rank">#{i + 1}</span>
                    <span className="analytics-top-day-date">
                      {parseDate(d.date).toLocaleDateString('en-GB', period.startMonth.slice(0, 4) === year
                        ? { weekday: 'short', day: 'numeric', month: 'short' }
                        : { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                    <div className="analytics-top-day-bar-wrap">
                      <div
                        className="analytics-top-day-bar"
                        style={{
                          width: `${(d.amount / topDays[0].amount) * 100}%`,
                          background: i === 0 ? 'linear-gradient(90deg,#C25B55,#C9736E)' : 'linear-gradient(90deg,#4FA981,#3E9B72)',
                        }}
                      />
                    </div>
                    <span className="analytics-top-day-amount">{formatCurrency(d.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </motion.div>

        </motion.div>
      )}

      {(tab === 'ai' || tab === 'advisor') && !period.isSingleMonth && isAIEnabled() && (
        <p className="analytics-ai-note">
          {tab === 'ai'
            ? `Period Summary covers the whole period above. The other analyses are based on ${formatMonth(focusMonth, 'long')}.`
            : `The period above doesn't limit the advisor. Its "Selected Month" is ${formatMonth(focusMonth, 'long')}.`}
        </p>
      )}

      {tab === 'ai' && (
        !isAIEnabled() ? (
          <div className="aih-setup">
            <div className="aih-setup-icon">✨</div>
            <h3 className="aih-setup-title">AI Insights is turned off</h3>
            <p className="aih-setup-desc">
              Enable it in <strong>Settings → AI Insights</strong> to unlock analytics, briefs, and chat.
            </p>
            <Link to="/settings" className="aih-setup-link">
              <Settings size={14} /> Go to Settings
            </Link>
          </div>
        ) : (
          <AIHub
            selectedMonth={focusMonth}
            period={period}
            excludeEvents={!sources.events}
            onOpenAdvisorTab={() => setTab('advisor')}
          />
        )
      )}

      {tab === 'advisor' && (
        !isAIEnabled() ? (
          <div className="aih-setup">
            <div className="aih-setup-icon">💬</div>
            <h3 className="aih-setup-title">AI Financial Advisor is turned off</h3>
            <p className="aih-setup-desc">
              Enable it in <strong>Settings → AI Insights</strong> to chat across your entire financial history.
            </p>
            <Link to="/settings" className="aih-setup-link">
              <Settings size={14} /> Go to Settings
            </Link>
          </div>
        ) : (
          <FinancialAdvisorChat
            variant="tab"
            selectedMonth={focusMonth}
            excludeEvents={!sources.events}
          />
        )
      )}

    </motion.div>
  )
}


function SourceButton({ label, icon, on, onToggle }: { label: string; icon: ReactNode; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={`analytics-event-toggle${on ? ' analytics-event-toggle-active' : ''}`}
      aria-pressed={on}
      onClick={onToggle}
    >
      {icon}
      <span>{label}</span>
    </button>
  )
}

// ── No-spend calendar sub-component ──────────────────────────────────────────
function NoSpendCalendar({
  daysInMonth, firstDow, spendMap, maxSpend, y, m,
}: {
  daysInMonth: number
  firstDow: number
  spendMap: Record<string, number>
  maxSpend: number
  y: number
  m: number
}) {
  const today = new Date()
  const todayStr = toISODateString(today)
  const DOW = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

  const cells: (number | null)[] = []
  for (let i = 0; i < firstDow; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)

  return (
    <div className="nsc-wrap">
      <div className="nsc-dow-row">{DOW.map((d) => <div key={d} className="nsc-dow">{d}</div>)}</div>
      <div className="nsc-grid">
        {cells.map((day, i) => {
          if (!day) return <div key={`e-${i}`} className="nsc-day nsc-empty" />
          const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
          const spend = spendMap[dateStr] ?? 0
          const isToday = dateStr === todayStr
          const isFuture = dateStr > todayStr
          const pct = spend / maxSpend

          // The shade alone can't carry the meaning, so each level also has a mark.
          let cls = 'nsc-day'
          let mark: string
          let level = 'no spend'
          let title = spend > 0 ? formatCurrency(spend) : 'No spend'
          if (isFuture && spend === 0) {
            cls += ' nsc-future'
            mark = ''
            level = 'upcoming'
            title = 'Upcoming'
          } else if (spend === 0) { cls += ' nsc-no-spend'; mark = '✓' }
          else if (pct < 0.33) { cls += ' nsc-spend-low'; mark = '•'; level = 'low spend' }
          else if (pct < 0.66) { cls += ' nsc-spend-med'; mark = '••'; level = 'medium spend' }
          else { cls += ' nsc-spend-high'; mark = '•••'; level = 'high spend' }
          if (isToday) cls += ' nsc-today'

          return (
            <div key={day} className={cls} title={title} role="img" aria-label={isFuture && spend === 0 ? `Day ${day}: upcoming` : `Day ${day}: ${level}${spend > 0 ? `, ${formatCurrency(spend)}` : ''}`}>
              <span className="nsc-day-num">{day}</span>
              <span className="nsc-day-mark" aria-hidden="true">{mark}</span>
            </div>
          )
        })}
      </div>
      <div className="nsc-legend">
        <div className="nsc-legend-item"><div className="nsc-legend-swatch" style={{ background: 'rgba(79, 169, 129,0.4)' }} />✓ No spend</div>
        <div className="nsc-legend-item"><div className="nsc-legend-swatch" style={{ background: 'rgba(201, 115, 110,0.25)' }} />• Low spend</div>
        <div className="nsc-legend-item"><div className="nsc-legend-swatch" style={{ background: 'rgba(194, 91, 85,0.5)' }} />••• High spend</div>
      </div>
    </div>
  )
}
