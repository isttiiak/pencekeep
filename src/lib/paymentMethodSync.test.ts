// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getBankAccounts, getMfsProviders, hidePaymentOption, restoreDefaultOptions, setBankAccounts, setMfsProviders, showPaymentOption,
} from './paymentMethodPrefs'
import { applyAccountLists, mergeLists, paymentListsRevision } from './paymentMethodSync'
import { clearLocalUserData } from './utils'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import type { UserProfile } from '@/types/database.types'

// A pretend profiles row
const server = vi.hoisted(() => ({
  row: {} as Record<string, unknown>,
  sent: [] as Record<string, unknown>[],
  fail: false,
  hold: null as Promise<void> | null,
}))
vi.mock('./supabase', () => ({
  supabase: {
    from: () => ({
      update: (values: Record<string, unknown>) => ({
        eq: () => ({
          select: () => ({
            single: async () => {
              server.sent.push(values)
              await server.hold
              if (server.fail) return { data: null, error: { message: 'offline' } }
              Object.assign(server.row, values)
              return { data: {}, error: null }
            },
          }),
        }),
      }),
    }),
  },
  fetchAllRows: vi.fn(),
}))

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))
const profileOf = (id = 'u1') => ({ id, currency: 'BDT', ...server.row }) as unknown as UserProfile

async function load(id = 'u1') {
  useAuthStore.setState({ user: { id } as never })
  useAuthStore.getState().setProfile(profileOf(id))
  applyAccountLists(profileOf(id), paymentListsRevision())
  await settle()
}

function signOut() {
  useAuthStore.getState().clear()
  clearLocalUserData()
}

describe('payment lists and the account', () => {
  beforeEach(() => {
    localStorage.clear()
    useDemoStore.setState({ isDemo: false, paymentLists: {} })
    Object.assign(server, { row: { payment_wallets: null, payment_banks: null }, sent: [], fail: false, hold: null })
  })

  it('brings added banks and wallets back after signing out and in', async () => {
    await load()
    setBankAccounts([...getBankAccounts(), 'Trust Bank'])
    setMfsProviders([...getMfsProviders(), 'MFS - Tap'])
    await settle()

    signOut()
    expect(getBankAccounts()).not.toContain('Trust Bank')

    await load()
    expect(getBankAccounts()).toContain('Trust Bank')
    expect(getMfsProviders()).toContain('MFS - Tap')
  })

  it('uploads a list from before, without losing what the account has', async () => {
    localStorage.setItem('pencekeep_account_list', JSON.stringify({ BankAccounts: ['Prime Bank', 'Trust Bank', 'Other'] }))
    server.row.payment_banks = ['Prime Bank', 'Pubali Bank', 'Other']
    await load()
    expect(server.row.payment_banks).toEqual(['Prime Bank', 'Pubali Bank', 'Trust Bank', 'Other'])
    expect(getBankAccounts()).toEqual(server.row.payment_banks)
    expect(server.sent).toHaveLength(1)
    expect(server.sent[0]).not.toHaveProperty('payment_wallets')
  })

  it('follows a change or a reset made on another device', async () => {
    await load()
    setBankAccounts(['A'])
    await settle()
    server.row.payment_banks = ['A', 'B']
    await load()
    expect(getBankAccounts()).toEqual(['A', 'B'])
    server.row.payment_banks = null
    await load()
    expect(getBankAccounts()).toContain('City Bank')
  })

  it('keeps a change that could not be saved, and saves it later', async () => {
    await load()
    server.fail = true
    setBankAccounts(['A'])
    await settle()
    expect(server.row.payment_banks).toBeNull()
    server.fail = false
    await load()
    expect(getBankAccounts()).toEqual(['A'])
    expect(server.row.payment_banks).toEqual(['A'])
  })

  it('saves quick changes in order, and a reset as the defaults', async () => {
    await load()
    let release = () => {}
    server.hold = new Promise((resolve) => { release = resolve })
    setBankAccounts(['A'])
    setBankAccounts(['A', 'B'])
    setBankAccounts(['A', 'B', 'C'])
    release()
    await settle()
    expect(server.sent.map((v) => v.payment_banks)).toEqual([['A'], ['A', 'B', 'C']])
    setBankAccounts(['City Bank'])
    restoreDefaultOptions('banks')
    await settle()
    expect(server.row.payment_banks).toBeNull()
  })

  it('keeps hidden options with the account', async () => {
    server.row.payment_hidden = null
    await load()
    hidePaymentOption('City Bank')
    await settle()
    expect(server.sent).toEqual([{ payment_hidden: ['City Bank'] }])
    signOut()
    await load()
    expect(getBankAccounts()).not.toContain('City Bank')
    showPaymentOption('City Bank')
    await settle()
    expect(server.row.payment_hidden).toBeNull()
  })

  it('hides on the device without migration 051, and uploads once it has run', async () => {
    await load()
    hidePaymentOption('City Bank')
    setBankAccounts([...getBankAccounts(), 'Trust Bank'])
    await settle()
    expect(server.sent).toHaveLength(1)
    expect(server.sent[0]).not.toHaveProperty('payment_hidden')
    await load()
    expect(getBankAccounts()).not.toContain('City Bank')
    server.row.payment_hidden = null
    await load()
    expect(server.row.payment_hidden).toEqual(['City Bank'])
  })

  it('ignores a profile requested before the last change', async () => {
    await load()
    const old = profileOf()
    const since = paymentListsRevision()
    setBankAccounts(['A'])
    await settle()
    applyAccountLists(old, since)
    expect(getBankAccounts()).toEqual(['A'])
  })

  it("never gives one account another one's list", async () => {
    await load('u1')
    setBankAccounts(['Private Bank'])
    await settle()
    server.row = { payment_wallets: null, payment_banks: null }
    server.sent = []
    await load('u2') // no sign-out event in between
    expect(getBankAccounts()).not.toContain('Private Bank')
    expect(server.sent).toEqual([])
  })

  it('stays on the device without migration 046, and uploads once it has run', async () => {
    server.row = {}
    await load()
    setBankAccounts(['A'])
    await settle()
    expect(server.sent).toEqual([])
    expect(getBankAccounts()).toEqual(['A'])
    server.row = { payment_wallets: null, payment_banks: null }
    await load()
    expect(server.row.payment_banks).toEqual(['A'])
  })

  it('keeps demo changes in memory only', async () => {
    useDemoStore.getState().enterDemo()
    setBankAccounts(['Demo Bank'])
    await settle()
    expect(getBankAccounts()).toEqual(['Demo Bank'])
    expect(localStorage.getItem('pencekeep_account_list')).toBeNull()
    useDemoStore.getState().exitDemo()
    expect(getBankAccounts()).toContain('City Bank')
    expect(server.sent).toEqual([])
  })

  it('merges without repeating a name in another case', () => {
    expect(mergeLists(['bKash'], ['BKASH', 'Upay'])).toEqual(['bKash', 'Upay'])
  })
})
