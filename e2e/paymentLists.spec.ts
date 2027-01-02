import { test, expect } from '@playwright/test'
import { profile, session, signIn, user } from './fakeAccount'

test('an added bank and category are still there after signing out and in', async ({ page }) => {
  const saved: Record<string, unknown> = { payment_wallets: null, payment_banks: null, payment_hidden: null }
  const categories: Record<string, unknown>[] = [
    { id: 'c1', user_id: user.id, name: 'Groceries', main_group: 'Food', type: 'Expense', color_hex: null, is_default: true, event_id: null },
  ]
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const reply = (json: unknown) => route.fulfill({ status: 200, json, headers })
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.endsWith('/auth/v1/token')) return reply(session())
    if (path.endsWith('/auth/v1/user')) return reply(user)
    if (path.endsWith('/rest/v1/profiles')) {
      if (req.method() === 'PATCH') Object.assign(saved, req.postDataJSON())
      return reply({ ...profile, deleted_at: null, ...saved })
    }
    if (path.endsWith('/rest/v1/categories')) {
      if (req.method() !== 'POST') return reply(categories)
      const row = { id: `c${categories.length + 1}`, ...req.postDataJSON() }
      categories.push(row)
      return reply(row)
    }
    return reply([])
  })

  await signIn(page)
  await page.waitForURL('**/dashboard')
  await page.goto('/settings/data')

  await page.getByRole('button', { name: 'Add sub-category to Food' }).click()
  await page.getByPlaceholder('Sub-category name…').fill('groceries')
  await page.getByRole('button', { name: 'Save sub-category' }).click()
  await expect(page.getByText('"Groceries" is already in Food')).toBeVisible()
  await page.getByPlaceholder('Sub-category name…').fill('Street food')
  await page.getByRole('button', { name: 'Save sub-category' }).click()
  await expect(page.getByText('Street food', { exact: true })).toBeVisible()

  const openMethods = () => page.getByRole('button', { name: 'Payment Methods' }).click()
  await openMethods()
  await expect(page.getByText('City Bank', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Add', exact: true }).last().click()
  await page.getByPlaceholder('Account name…').fill('Trust Bank')
  await page.getByRole('button', { name: 'Save item' }).click()
  await expect.poll(() => saved.payment_banks).toContain('Trust Bank')
  expect(saved.payment_wallets).toBeNull()

  await page.getByRole('button', { name: 'Hide Nagad' }).click()
  await expect(page.getByRole('button', { name: 'Show Nagad' })).toBeVisible()
  await expect.poll(() => saved.payment_hidden).toEqual(['MFS - Nagad'])

  // Another currency brings that country's options and keeps the added bank
  await page.getByLabel('Currency', { exact: true }).selectOption('SEK')
  await expect(page.getByText('Amounts are not converted.')).toBeVisible()
  await page.getByRole('button', { name: 'Change to SEK' }).click()
  await expect(page.getByText('Swish', { exact: true })).toBeVisible()
  await expect(page.getByText('City Bank', { exact: true })).toBeHidden()
  await expect(page.getByText('Trust Bank', { exact: true })).toBeVisible()
  expect(saved.currency).toBe('SEK')
  await page.getByLabel('Currency', { exact: true }).selectOption('BDT')
  await page.getByRole('button', { name: 'Change to BDT' }).click()
  await expect(page.getByText('City Bank', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: /sign out/i }).first().click()
  await page.waitForURL('**/login')
  expect(await page.evaluate(() => localStorage.getItem('pencekeep_account_list'))).toBeNull()

  await signIn(page)
  await page.waitForURL('**/dashboard')
  await page.goto('/settings/data')
  await page.getByRole('button', { name: 'Expand Food' }).click()
  await expect(page.getByText('Street food', { exact: true })).toBeVisible()
  await openMethods()
  await expect(page.getByText('Trust Bank', { exact: true })).toBeVisible()
  await expect(page.getByText('City Bank', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Show Nagad' })).toBeVisible()
  await page.getByRole('button', { name: 'Restore defaults' }).first().click()
  await expect(page.getByRole('button', { name: 'Hide Nagad' })).toBeVisible()
})
