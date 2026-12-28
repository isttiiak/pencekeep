import { describe, expect, it, vi } from 'vitest'
import { eventAlert, eventThreshold, runChecks } from '../supabase/functions/notifications/alerts.ts'

describe('runChecks', () => {
  const none = { sent: 0, failed: 0 }

  it('checks event budgets for someone without category budgets', async () => {
    const categories = vi.fn(async () => none)
    const events = vi.fn(async () => ({ sent: 1, failed: 0 }))
    expect(await runChecks([{ id: 'a' }, { id: 'b' }], [categories, events])).toEqual({ sent: 2, failed: 0 })
    expect(events).toHaveBeenCalledTimes(2)
  })

  it('goes on after a failure', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = async () => { throw new Error('database') }
    expect(await runChecks([{ id: 'a' }, { id: 'b' }], [broken, async () => ({ sent: 1, failed: 0 })])).toEqual({ sent: 2, failed: 2 })
    log.mockRestore()
  })
})

describe('event alerts', () => {
  const trip = { name: 'Trip <b>', spent: 8300, budget: 10000, threshold: 80 as const, currency: 'BDT', hide: false }

  it('warns at 80% and again at 100%', () => {
    expect([799, 800, 999, 1000, 1500].map((spent) => eventThreshold(spent, 1000))).toEqual([null, 80, 80, 100, 100])
    expect([eventThreshold(5, 0), eventThreshold(5, NaN)]).toEqual([null, null])
  })

  it('says how much is used, and escapes the name', () => {
    const { subject, body } = eventAlert(trip)
    expect(subject).toBe('Event budget warning (83%): Trip <b>')
    expect(body).toContain('Trip &lt;b&gt;</strong> is at <strong>৳8,300</strong> (83% of its ৳10,000 budget)')
    expect(eventAlert({ ...trip, spent: 9960 }).subject).toContain('(99%)')
    expect(eventAlert({ ...trip, spent: 10000, threshold: 100 }).body).toContain('has reached')
  })

  it('leaves amounts out when they are hidden', () => {
    expect(eventAlert({ ...trip, hide: true }).body).not.toMatch(/8,300|10,000/)
  })
})
