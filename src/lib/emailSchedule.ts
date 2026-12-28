// When summary emails arrive. The notifications Edge Function can't import from
// src/, so it repeats defaultWeekEnd() and the 8 PM rule in summary.ts;
// tests/summary-email.test.ts compares the two.

export const DEFAULT_SUMMARY_TIME = '21:29'
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** Every hour at :29. The email job runs at that minute in every time zone. */
export const SUMMARY_TIMES = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:29`)

/** The last day of the week where someone lives, 0 = Sunday. */
export function defaultWeekEnd(timezone: string | null | undefined): number {
  if (!timezone || timezone === 'Asia/Dhaka') return 5
  return timezone.startsWith('America/') || timezone === 'Pacific/Honolulu' ? 6 : 0
}

/** From 8 PM the day is nearly over, so the weekly email includes it. */
export function lastDayCovered(sendDay: number, time: string): number {
  return time >= '20:00' ? sendDay : (sendDay + 6) % 7
}

/** "21:29" → "9:29 PM" */
export function formatSummaryTime(time: string): string {
  const [h, m] = time.split(':')
  return `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? 'AM' : 'PM'}`
}
