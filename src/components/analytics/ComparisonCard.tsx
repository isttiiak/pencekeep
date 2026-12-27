import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import TrendArrow from '@/components/common/TrendArrow'
import { staggerItem } from '@/lib/animations'
import type { AITransaction } from '@/lib/aiHouseholdShare'
import { compareRanges, comparisonRanges, percentChange, type ComparisonRange } from '@/lib/analyticsCompare'
import type { AnalyticsPeriod } from '@/lib/analyticsPeriod'
import { formatCurrency } from '@/lib/utils'
import './ComparisonCard.css'

const MAX_ROWS = 6
const KIND_LABEL = { previous: 'Period before', last_year: 'Last year' } as const

interface Props {
  transactions: AITransaction[]
  period: AnalyticsPeriod
  firstDate: string | null
  showIncome: boolean
}

export default function ComparisonCard({ transactions, period, firstDate, showIncome }: Props) {
  const [kind, setKind] = useState<ComparisonRange['kind']>('previous')
  const ranges = useMemo(() => comparisonRanges(period, firstDate), [period, firstDate])
  const range = ranges.find((r) => r.kind === kind) ?? ranges[0]
  const c = useMemo(() => (range ? compareRanges(transactions, range) : null), [transactions, range])

  // Nothing to say when the history is too short, or both sides are empty
  if (!c || (c.spent.now === 0 && c.spent.before === 0)) return null

  const rows = c.changes.slice(0, MAX_ROWS)
  const totals = [
    { label: 'Spent', ...c.spent, good: c.spent.diff < 0 },
    ...(showIncome && (c.income.now > 0 || c.income.before > 0) ? [{ label: 'Income', ...c.income, good: c.income.diff > 0 }] : []),
  ]

  return (
    <motion.div className="analytics-card analytics-card-wide" variants={staggerItem}>
      <div className="compare-head">
        <h2 className="analytics-card-title compare-title">What changed</h2>
        {ranges.length > 1 && (
          <div className="compare-choice" role="group" aria-label="Compare with">
            {ranges.map((r) => (
              <button
                key={r.kind}
                type="button"
                className={`compare-chip${r.kind === c.kind ? ' compare-chip-active' : ''}`}
                aria-pressed={r.kind === c.kind}
                onClick={() => setKind(r.kind)}
              >
                {KIND_LABEL[r.kind]}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="compare-range">{c.current.label} against {c.base.label}</p>

      <div className="compare-totals">
        {totals.map((t) => (
          <div key={t.label} className="compare-total">
            <span className="compare-total-label">{t.label}</span>
            <span className="compare-total-value">{formatCurrency(t.now)}</span>
            <span className={`compare-diff ${t.diff === 0 ? '' : t.good ? 'compare-good' : 'compare-bad'}`}>
              {t.diff === 0 ? 'No change' : (
                <>
                  <TrendArrow positive={t.diff > 0} size={13} />
                  {formatCurrency(Math.abs(t.diff))} {t.diff > 0 ? 'more' : 'less'}
                  {t.before > 0 && ` (${percentChange(t.before, t.now)})`}
                </>
              )}
            </span>
          </div>
        ))}
      </div>

      {rows.length > 0 && (
        <>
          <h3 className="compare-subtitle">Biggest changes in spending</h3>
          <ul className="compare-list">
            {rows.map((r) => (
              <li key={r.key} className="compare-row">
                <div className="compare-row-main">
                  <span className="compare-name">{r.name}</span>
                  {r.kind !== 'Category' && <span className="compare-kind">{r.kind}</span>}
                </div>
                <span className="compare-from">{formatCurrency(r.before)} → {formatCurrency(r.now)}</span>
                <span className={`compare-diff compare-row-diff ${r.diff > 0 ? 'compare-bad' : 'compare-good'}`}>
                  {r.diff > 0 ? '+' : '-'}{formatCurrency(Math.abs(r.diff))}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </motion.div>
  )
}
