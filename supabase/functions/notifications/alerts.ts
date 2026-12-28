// Budget alert rules without the database and email calls, so
// tests/budget-alerts.test.ts can run them.
import { escapeHtml, formatMoney } from './format.ts'

export interface AlertCount { sent: number; failed: number }

/** Runs every check for every user. A user with nothing for one check still
 *  gets the others, and one failure doesn't stop the rest. */
export async function runChecks<U extends { id: string }>(
  users: U[],
  checks: ((user: U) => Promise<AlertCount>)[],
): Promise<AlertCount> {
  const total = { sent: 0, failed: 0 }
  for (const user of users) {
    for (const check of checks) {
      try {
        const { sent, failed } = await check(user)
        total.sent += sent
        total.failed += failed
      } catch (err) {
        console.error(`budget check failed for user ${user.id}:`, err)
        total.failed++
      }
    }
  }
  return total
}

/** 100 = the budget is used up, 80 = nearly, null = no alert */
export function eventThreshold(spent: number, budget: number): 80 | 100 | null {
  if (!Number.isFinite(budget) || budget <= 0) return null
  return spent >= budget ? 100 : spent >= budget * 0.8 ? 80 : null
}

export function eventAlert(e: {
  name: string; spent: number; budget: number; threshold: 80 | 100; currency: string | null; hide: boolean
}): { subject: string; body: string } {
  // Rounded down, so 99.6% isn't called 100% while the budget isn't used up
  const pct = Math.floor((e.spent / e.budget) * 100)
  const amount = e.hide
    ? `<strong>${pct}% of its budget</strong>`
    : `<strong>${formatMoney(e.spent, e.currency)}</strong> (${pct}% of its ${formatMoney(e.budget, e.currency)} budget)`
  return {
    subject: e.threshold === 100 ? `Event budget exceeded: ${e.name}` : `Event budget warning (${pct}%): ${e.name}`,
    body: `<p>Your event <strong>${escapeHtml(e.name)}</strong> ${e.threshold === 100 ? 'has reached' : 'is at'} ${amount}.</p>`,
  }
}
