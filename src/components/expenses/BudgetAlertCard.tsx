import { Link } from '@tanstack/react-router'
import { motion } from 'framer-motion'
import { AlertTriangle, ChevronRight } from 'lucide-react'
import { fadeUp } from '@/lib/animations'
import { alertStatus, type BudgetAlert } from '@/lib/budgetAlerts'
import { formatCurrency } from '@/lib/utils'
import './BudgetAlertCard.css'

const MAX_ROWS = 4

function Row({ alert: a }: { alert: BudgetAlert }) {
  const body = (
    <>
      <span className="budget-alert-line">
        <span className="budget-alert-name">{a.name}</span>
        {a.kind === 'event' && <span className="budget-alert-kind">Event</span>}
        <span className="budget-alert-status">{alertStatus(a)}</span>
        <ChevronRight size={14} aria-hidden="true" className="budget-alert-arrow" />
      </span>
      <span className="budget-alert-track" aria-hidden="true">
        <span className="budget-alert-bar" style={{ width: `${Math.min(100, (a.spent / a.limit) * 100)}%` }} />
      </span>
      <span className="budget-alert-detail">{formatCurrency(a.spent)} of {formatCurrency(a.limit)} · {a.pct} used</span>
    </>
  )
  const className = `budget-alert-row budget-alert-row-${a.level}`
  return a.kind === 'event'
    ? <Link to="/events/$eventId" params={{ eventId: a.id }} className={className}>{body}</Link>
    : <Link to="/expenses" className={className}>{body}</Link>
}

export default function BudgetAlertCard({ alerts }: { alerts: BudgetAlert[] }) {
  if (alerts.length === 0) return null
  const used = alerts.filter((a) => a.level === 'exceeded').length
  const title = used > 0
    ? `${used} ${used === 1 ? 'budget' : 'budgets'} used up`
    : `${alerts.length} ${alerts.length === 1 ? 'budget' : 'budgets'} nearly used`
  const near = alerts.length - used

  return (
    <motion.section
      className={`budget-alert budget-alert-${used > 0 ? 'exceeded' : 'warning'}`}
      aria-label="Budget warnings"
      variants={fadeUp}
      initial="initial"
      animate="animate"
    >
      <h2 className="budget-alert-title">
        <AlertTriangle size={17} aria-hidden="true" />
        {title}{used > 0 && near > 0 && `, ${near} nearly used`}
      </h2>
      <div className="budget-alert-rows">
        {alerts.slice(0, MAX_ROWS).map((a) => <Row key={a.key} alert={a} />)}
      </div>
      {alerts.length > MAX_ROWS && <p className="budget-alert-more">and {alerts.length - MAX_ROWS} more</p>}
    </motion.section>
  )
}
