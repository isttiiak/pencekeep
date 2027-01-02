import { test, expect, type Page } from '@playwright/test'
import { profile, session, signIn, user } from './fakeAccount'

async function serve(page: Page, server: { zakat?: Record<string, unknown>[] }) {
  await page.route(/https:\/\/[^/]+\.supabase\.co\//, async (route) => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
    const reply = (json: unknown, status = 200) => route.fulfill({ status, json, headers })
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (path.endsWith('/auth/v1/token')) return reply(session())
    if (path.endsWith('/auth/v1/user')) return reply(user)
    if (path.endsWith('/rest/v1/profiles')) return reply({ ...profile, deleted_at: null })
    if (path.endsWith('/rest/v1/zakat_settings')) {
      if (!server.zakat) return reply({ code: 'PGRST205', message: "Could not find the table 'public.zakat_settings' in the schema cache" }, 404)
      if (req.method() === 'POST') { server.zakat = [req.postDataJSON()]; return reply(null, 201) }
      if (req.method() === 'DELETE') { server.zakat = []; return reply(null, 204) }
      return reply(server.zakat)
    }
    return reply([])
  })
  await signIn(page)
  await page.waitForURL('**/dashboard')
  await page.goto('/zakat')
}

test('Zakat is worked out from the user’s own prices, and kept with the account', async ({ page }) => {
  const server: { zakat?: Record<string, unknown>[] } = { zakat: [] }
  await serve(page, server)
  const result = page.locator('.zkt-result-value')

  await expect(page.getByText('Enter today\'s silver price below.')).toBeVisible()
  await expect(result).toHaveText('–')
  await page.getByLabel('Cash, bank and wallets').fill('200000')
  await page.getByLabel('Silver, per gram').fill('200')
  await expect(result).toHaveText('৳5,000')
  // Prices are quoted for 22 karat in Bangladesh, until the user says otherwise
  await expect(page.getByText('Your minimum: ৳133,605.82')).toBeVisible()
  await page.getByLabel('Silver price is for').selectOption('Pure (999)')
  await expect(page.getByText('Your minimum: ৳122,472')).toBeVisible()
  await page.getByLabel('Silver price is for').selectOption('Other purity')
  await page.getByLabel('Silver price is for, percent pure').fill('80')
  await expect(page.getByText('Your minimum: ৳153,090')).toBeVisible()
  await page.getByLabel('Silver price is for').first().selectOption('Pure (999)')

  // Prices per bhori mean the same thing
  await page.getByLabel('Weigh in').selectOption('bhori')
  await expect(page.getByLabel('Silver, per bhori (tola)')).toHaveValue('2332.8')
  await expect(result).toHaveText('৳5,000')

  await page.getByRole('button', { name: '595 g' }).click()
  await page.getByRole('button', { name: 'Calendar year' }).click()
  await expect(result).toHaveText('৳5,154')

  await page.getByLabel('Bills due now').fill('100000')
  await expect(page.getByText('so none is due.')).toBeVisible()
  await page.getByLabel('Bills due now').fill('')

  // Small amounts can be typed one key at a time, and a cleared weight comes back
  await page.getByRole('button', { name: 'Add gold' }).click()
  const gold = page.getByLabel('Gold, in bhori (tola)')
  await gold.pressSequentially('0.5')
  await expect(gold).toHaveValue('0.5')
  await expect(page.getByText('Enter the gold price, so what you own can be counted.')).toBeVisible()
  await page.getByRole('button', { name: 'Remove gold 1' }).click()
  await page.getByLabel('Weight of silver').fill('')
  await page.getByLabel('Weight of silver').blur()
  await expect(page.getByLabel('Weight of silver')).toHaveValue('595')

  expect(server.zakat).toEqual([])
  await page.getByRole('button', { name: 'Save my settings' }).first().click()
  await expect.poll(() => server.zakat).toMatchObject([{ user_id: user.id, settings: { silverGrams: 595, silverPrice: 200, cash: 200000, year: 'solar' } }])
  await page.reload()
  await expect(result).toHaveText('৳5,154')

  await page.getByRole('button', { name: 'Record a payment' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByRole('dialog').locator('input[value="5154"]')).toBeVisible()
})

test('the calculator works before its database update, without saving', async ({ page }) => {
  await serve(page, {})
  await page.getByLabel('Cash, bank and wallets').fill('200000')
  await page.getByLabel('Silver, per gram').fill('200')
  await expect(page.locator('.zkt-result-value')).toHaveText('৳5,000')
  await expect(page.getByRole('button', { name: 'Save my settings' })).toHaveCount(0)
  await expect(page.getByText('Saving is not available yet.')).toBeVisible()
})

test('nothing from Pencekeep is counted until it is copied in', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /try demo/i }).first().click()
  await page.waitForURL('**/dashboard')
  await page.evaluate(() => { history.pushState({}, '', '/zakat'); dispatchEvent(new PopStateEvent('popstate')) })
  await page.getByLabel('Silver, per gram').fill('275')
  const result = page.locator('.zkt-result-value')
  await expect(page.getByText('Enter what you have.')).toBeVisible()
  await expect(page.locator('.zkt-sum')).toHaveCount(0)

  const copy = page.getByRole('button', { name: /Use your balance in Pencekeep/ })
  await copy.click()
  await expect(copy).toHaveCount(0)
  await expect(page.getByLabel('Cash, bank and wallets')).not.toHaveValue('')
  await page.getByLabel('Cash, bank and wallets').fill('200000')

  await page.getByRole('button', { name: 'Add a line' }).click()
  await page.getByPlaceholder('Such as a savings group').fill('Savings group')
  await page.getByRole('textbox', { name: 'Amount', exact: true }).fill('100000')
  await expect(page.locator('.zkt-sum')).toContainText('Savings group')
  await expect(result).toHaveText('৳7,500')
  await page.getByRole('button', { name: 'Take off' }).click()
  await expect(page.getByText('so none is due.')).toBeVisible()

  // Another currency is fine too, without the account's own amounts
  await page.getByLabel('Your country and currency').selectOption('USD')
  await expect(copy).toHaveCount(0)
})

test.describe('without an account', () => {
  test.use({ timezoneId: 'Europe/London' })

  test('anyone can use the calculator, and nothing leaves the browser', async ({ page }) => {
    const calls: string[] = []
    await page.route(/https:\/\/[^/]+\.supabase\.co\//, (route) => { calls.push(route.request().url()); return route.abort() })
    await page.goto('/zakat')
    await expect(page).toHaveURL(/\/zakat$/)
    await expect(page).toHaveTitle('Zakat calculator | Pencekeep')
    const result = page.locator('.zkt-result-value')

    // Starts in the visitor's own currency
    await expect(page.getByLabel('Your country and currency')).toHaveValue('GBP')
    await page.getByLabel('Silver, per gram').fill('1.07')
    await page.getByLabel('Cash, bank and wallets').fill('10000')
    await page.getByLabel('Loans you expect to get back').fill('1000')
    await page.getByLabel('Counts in full').fill('2000')
    await page.getByLabel('Held long term').fill('4000')
    await page.getByLabel('Money you owe people, due within a year').fill('2000')
    await expect(result).toHaveText('£300') // 2.5% of 10,000 + 1,000 + 2,000 + 1,000 − 2,000
    await expect(page.getByRole('button', { name: 'Record a payment' })).toHaveCount(0)

    await page.getByRole('button', { name: 'Save my settings' }).first().click()
    await expect(page.getByText('Zakat settings saved')).toBeVisible()
    await page.reload()
    await expect(result).toHaveText('£300')

    // Another country: nothing is converted, and prices there start at 22 karat
    await page.getByLabel('Your country and currency').selectOption('BDT')
    await expect(result).toHaveText('–')
    await expect(page.getByLabel('Cash, bank and wallets')).toHaveValue('')
    await expect(page.getByLabel('Silver price is for')).toHaveValue('22')

    await page.getByRole('button', { name: 'Delete saved settings' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Yes, delete' }).click()
    await expect(page.getByText('Saved Zakat settings deleted')).toBeVisible()
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('zakat')))).toEqual([])
    expect(calls).toEqual([])
  })

  test('other pages still need an account', async ({ page }) => {
    await page.goto('/balance')
    await expect(page).toHaveURL(/\/login$/)
  })
})
