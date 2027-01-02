import { test, expect } from '@playwright/test'
import { profile, session, signIn, user } from './fakeAccount'

test('the link in an email opens the email switches, and they save', async ({ page }) => {
  let saved: Record<string, unknown> = {}
  let hold: Promise<void> | null = null
  let fail = false
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const reply = (json: unknown) => route.fulfill({ status: 200, json, headers })
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.endsWith('/auth/v1/token')) return reply(session())
    if (path.endsWith('/auth/v1/user')) return reply(user)
    if (path.endsWith('/rest/v1/profiles')) {
      if (req.method() === 'PATCH') {
        await hold
        if (fail) return route.fulfill({ status: 500, json: { message: 'no connection' }, headers })
        saved = { ...saved, ...req.postDataJSON() }
      }
      return reply({ ...profile, deleted_at: null, timezone: 'Asia/Dhaka', summary_week_end: null, summary_time: '21:29:00', ...saved })
    }
    return reply([])
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page)
  await page.waitForURL('**/dashboard')
  await page.goto('/settings#emails')

  await expect(page.getByRole('heading', { name: 'Emails' })).toBeInViewport()
  const yearEnd = page.getByRole('button', { name: 'Year-end summary' })
  const hide = page.getByRole('button', { name: 'Hide amounts' })
  await expect(yearEnd).toHaveAttribute('aria-pressed', 'true')
  await expect(hide).toHaveAttribute('aria-pressed', 'false')
  await hide.click()
  await expect(hide).toHaveAttribute('aria-pressed', 'true')
  await yearEnd.click()
  await expect(yearEnd).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => saved).toEqual({ email_hide_amounts: true, notify_year_end: false })

  const day = page.getByLabel('Weekly email day')
  const time = page.getByLabel('Time for all summaries')
  await expect(day).toHaveValue('5')
  await expect(time).toHaveValue('21:29')
  await expect(page.getByText('covers the 7 days up to Friday')).toBeVisible()
  await day.selectOption('Sunday')
  await expect(day).toHaveValue('0')
  await time.selectOption('8:29 AM')
  await expect(page.getByText('covers the 7 days up to Saturday')).toBeVisible()
  await expect.poll(() => saved).toMatchObject({ summary_week_end: 0, summary_time: '08:29' })

  // A slow save shows the new choice at once, and says when it is done
  let release = () => {}
  hold = new Promise((resolve) => { release = resolve })
  await day.selectOption('Tuesday')
  await expect(day).toBeDisabled()
  await expect(day).toHaveValue('2')
  await expect(page.getByText('Your weekly email comes on Tuesday.')).toHaveCount(0)
  release()
  await expect(page.getByText('Saved. Your weekly email comes on Tuesday.')).toBeVisible()
  await expect(day).toBeEnabled()
  await expect(day).toHaveValue('2')

  // A failed one goes back
  fail = true
  await time.selectOption('6:29 PM')
  await expect(page.getByText('Not saved: no connection')).toBeVisible()
  await expect(time).toHaveValue('08:29')
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/set-emails.png` })
})
