import { useMemo } from 'react'
import { motion } from 'framer-motion'
import { staggerItem } from '@/lib/animations'
import { spendingSources, type AITransaction } from '@/lib/aiHouseholdShare'
import { CHART_COLORS } from '@/lib/chartTheme'
import { formatCurrency, round2 } from '@/lib/utils'
import './SourcesCard.css'

const MAX_ROWS = 8
const COLOR = { Personal: CHART_COLORS[0], Event: CHART_COLORS[1], 'Your share': CHART_COLORS[8] }

interface Row {
  name: string
  kind: keyof typeof COLOR
  amount: number
}

// Splits the total into personal spending, each event and each household. The
// rows always add up to the total above.
export default function SourcesCard({ transactions }: { transactions: AITransaction[] }) {
  const { rows, rest, total } = useMemo(() => {
    const s = spendingSources(transactions)
    const others: Row[] = [
      ...s.events.map((e) => ({ ...e, kind: 'Event' as const })),
      ...s.households.map((h) => ({ ...h, kind: 'Your share' as const })),
    ].sort((a, b) => b.amount - a.amount)
    return {
      rows: [{ name: 'Everyday spending', kind: 'Personal' as const, amount: s.personal }, ...others.slice(0, MAX_ROWS)],
      rest: others.slice(MAX_ROWS),
      total: s.total,
    }
  }, [transactions])

  // With only personal spending there is nothing to split
  if (rows.length === 1) return null

  return (
    <motion.div className="analytics-card analytics-card-wide" variants={staggerItem}>
      <h2 className="analytics-card-title">Where it went</h2>
      <div className="sources-list">
        {rows.map((r) => {
          const pct = total > 0 ? (r.amount / total) * 100 : 0
          return (
            <div key={`${r.kind}:${r.name}`} className="sources-row">
              <div className="sources-row-head">
                <span className="sources-name">{r.name}</span>
                {r.kind !== 'Personal' && <span className="sources-kind">{r.kind}</span>}
                <span className="sources-amount">{formatCurrency(r.amount)}</span>
                <span className="sources-pct">{pct > 0 && pct < 1 ? '<1' : Math.round(pct)}%</span>
              </div>
              <div className="sources-bar" aria-hidden="true">
                <div style={{ width: `${pct}%`, background: COLOR[r.kind] }} />
              </div>
            </div>
          )
        })}
        {rest.length > 0 && (
          <p className="sources-rest">
            {rest.length} more: {formatCurrency(round2(rest.reduce((sum, r) => sum + r.amount, 0)))}
          </p>
        )}
      </div>
    </motion.div>
  )
}
