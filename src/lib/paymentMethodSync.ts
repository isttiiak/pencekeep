import { supabase } from './supabase'
import {
  onPaymentListChange, PAYMENT_LIST_KINDS, readDeviceList, writeDeviceList, type PaymentListKind,
} from './paymentMethodPrefs'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import type { UserProfile } from '@/types/database.types'

// Keeps the wallet and bank lists with the account (046). They used to live
// only in localStorage, which is cleared on sign-out and when a session ends,
// so people's own entries vanished and the defaults came back.
const STATE_KEY = 'pencekeep_payment_lists_sync'

// Whose lists this device holds. Per list: 'saved' = same as the account,
// 'pending' = changed here and not saved yet, missing = from an app version
// that only kept it on the device.
type SyncState = { user: string } & Partial<Record<PaymentListKind, 'saved' | 'pending'>>

const COLUMN = { wallets: 'payment_wallets', banks: 'payment_banks', hidden: 'payment_hidden' } as const

function readState(): SyncState | null {
  try { return JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null') } catch { return null }
}
const writeState = (state: SyncState) => localStorage.setItem(STATE_KEY, JSON.stringify(state))

// Moves on with every change and every finished save, so a profile that was
// requested before it can be recognised as out of date.
let revision = 0
export const paymentListsRevision = () => revision

const isSupported = (profile: UserProfile) => profile.payment_wallets !== undefined && profile.payment_banks !== undefined

// Without 051 the hidden ones stay on this device
const hasColumn = (profile: UserProfile | null, kind: PaymentListKind) => profile?.[COLUMN[kind]] !== undefined

/** The account's list, then anything only this device has. "Other" stays last. */
export function mergeLists(account: string[], device: string[]): string[] {
  const seen = new Set(account.map((v) => v.toLowerCase()))
  const extra = device.filter((v) => !seen.has(v.toLowerCase()))
  if (extra.length === 0) return account
  const isOther = (v: string) => v.toLowerCase() === 'other'
  return [...account.filter((v) => !isOther(v)), ...extra.filter((v) => !isOther(v)), ...[...account, ...extra].filter(isOther)]
}

/**
 * Call with every profile loaded from the server. `since` is
 * paymentListsRevision() from before the request was sent.
 */
export function applyAccountLists(profile: UserProfile, since: number): void {
  if (useDemoStore.getState().isDemo || !isSupported(profile) || since !== revision) return

  let state = readState()
  if (state && state.user !== profile.id) {
    // Left behind by another account on this browser
    for (const kind of PAYMENT_LIST_KINDS) writeDeviceList(kind, null)
    state = null
  }
  const next: SyncState = { ...state, user: profile.id }

  for (const kind of PAYMENT_LIST_KINDS) {
    if (next[kind] === 'pending' || !hasColumn(profile, kind)) continue
    const account = profile[COLUMN[kind]] ?? null
    const device = readDeviceList(kind)
    // A list from before 046 is uploaded once, and never replaces the account's
    const wanted = !next[kind] && device ? (account ? mergeLists(account, device) : device) : account
    if (JSON.stringify(wanted) !== JSON.stringify(device)) writeDeviceList(kind, wanted)
    next[kind] = JSON.stringify(wanted) === JSON.stringify(account) ? 'saved' : 'pending'
  }
  writeState(next)
  void push()
}

let pushing = false

// One save at a time, each with the newest lists, so quick changes can't
// arrive in the wrong order. Only changed lists are sent: the other one may
// have been changed on another device.
async function push(): Promise<void> {
  if (pushing) return
  pushing = true
  try {
    for (;;) {
      const { user, profile } = useAuthStore.getState()
      const userId = user?.id
      const state = readState()
      if (!userId || state?.user !== userId || useDemoStore.getState().isDemo) return
      const kinds = PAYMENT_LIST_KINDS.filter((kind) => state[kind] === 'pending' && hasColumn(profile, kind))
      if (kinds.length === 0) return

      const sent = new Map(kinds.map((kind) => [kind, readDeviceList(kind)]))
      const { error } = await supabase
        .from('profiles')
        .update(Object.fromEntries(kinds.map((kind) => [COLUMN[kind], sent.get(kind) ?? null])))
        .eq('id', userId)
        .select('id')
        .single()

      // Signed out, or in as someone else, while this was saving
      if (useAuthStore.getState().user?.id !== userId) continue
      if (error) {
        // Stays pending: tried again with the next change or profile load
        useUIStore.getState().addToast({
          type: 'error',
          message: 'Your payment methods are only saved on this device for now. Your account could not be reached.',
        })
        return
      }
      const after = readState()
      if (after?.user !== userId) continue
      for (const kind of kinds) {
        if (JSON.stringify(readDeviceList(kind)) === JSON.stringify(sent.get(kind))) after[kind] = 'saved'
      }
      writeState(after)
      revision++
    }
  } finally {
    pushing = false
  }
}

onPaymentListChange((kind) => {
  revision++
  const { user, profile } = useAuthStore.getState()
  // Without 046 there is nowhere to save them
  if (!user || (profile && !hasColumn(profile, kind))) return
  const state = readState()
  writeState({ ...(state?.user === user.id ? state : null), user: user.id, [kind]: 'pending' })
  if (profile) void push()
})
