import { useEffect, useMemo, useRef } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useBudgets } from '@/hooks/useBudgets'
import { useEvents } from '@/hooks/useEvents'
import { useExpenses } from '@/hooks/useExpenses'
import { alertMessage, findBudgetAlerts, raisedAlerts, type BudgetAlert } from '@/lib/budgetAlerts'
import { toISODateString } from '@/lib/utils'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'

const MAX_MESSAGES = 2

export function useBudgetAlerts() {
  const month = toISODateString(new Date()).slice(0, 7)
  const range = useMemo(() => {
    const [y, m] = month.split('-').map(Number)
    return { from: toISODateString(new Date(y, m - 1, 1)), to: toISODateString(new Date(y, m, 0)) }
  }, [month])

  const budgetsQ = useBudgets(month)
  const eventsQ = useEvents()
  // Entries are only loaded for someone who has a budget
  const needMonth = !!budgetsQ.data?.length
  const needEvents = !!eventsQ.data?.some((e) => e.status === 'active' && Number(e.budget) > 0)
  const monthQ = useExpenses(range, { enabled: needMonth })
  const eventTxnsQ = useExpenses({ from: null, to: null, event_filter: 'Events' }, { enabled: needEvents })

  const ready = !!budgetsQ.data && !!eventsQ.data && (!needMonth || !!monthQ.data) && (!needEvents || !!eventTxnsQ.data)
  const alerts = useMemo(
    () => (ready
      ? findBudgetAlerts({
          budgets: budgetsQ.data ?? [], events: eventsQ.data ?? [],
          monthTxns: monthQ.data ?? [], eventTxns: eventTxnsQ.data ?? [],
        })
      : []),
    [ready, budgetsQ.data, eventsQ.data, monthQ.data, eventTxnsQ.data],
  )

  const queries = [budgetsQ, eventsQ, monthQ, eventTxnsQ]
  return {
    alerts, ready, month,
    isError: queries.some((q) => q.isError),
    refetch: () => queries.filter((q) => q.isError).forEach((q) => q.refetch()),
  }
}

/**
 * Mount once inside AppShell. Says so when an entry takes a budget to 80% or
 * uses it up, wherever it was added. Nothing is said for budgets that were
 * already there when the app opened: Home shows those.
 */
export function useBudgetWarnings() {
  const { alerts, ready, month } = useBudgetAlerts()
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)
  const addToast = useUIStore((s) => s.addToast)
  const navigate = useNavigate()
  const seen = useRef<{ who: string; alerts: BudgetAlert[] } | null>(null)
  const who = `${isDemo ? 'demo' : userId}:${month}`

  useEffect(() => {
    if (!ready) return
    const before = seen.current?.who === who ? seen.current.alerts : null
    seen.current = { who, alerts }
    if (!before) return

    const raised = raisedAlerts(before, alerts)
    if (raised.length > MAX_MESSAGES) {
      addToast({
        type: 'warning', duration: 8000, message: `${raised.length} budgets are nearly or fully used`,
        action: { label: 'View', onClick: () => void navigate({ to: '/dashboard' }) },
      })
      return
    }
    for (const a of raised) {
      addToast({
        type: 'warning', duration: 8000, message: alertMessage(a),
        action: {
          label: 'View',
          onClick: () => void (a.kind === 'event'
            ? navigate({ to: '/events/$eventId', params: { eventId: a.id } })
            : navigate({ to: '/expenses' })),
        },
      })
    }
  }, [alerts, ready, who, addToast, navigate])
}
