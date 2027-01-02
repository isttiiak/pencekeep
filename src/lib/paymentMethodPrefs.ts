import { create } from 'zustand'
import { useDemoStore } from '@/stores/demoStore'
import { getActiveCurrency } from './utils'
import { REGION_PRESETS, regionForCurrency } from './region'

// The user's own MFS / wallet list and the bank list shared by Card and Bank
// Transfer. Until a user customises a list, its defaults come from their
// region's preset (lib/region.ts) — so a BDT user sees bKash/Nagad/Rocket and
// a USD user sees PayPal/Wise/Revolut. Each stored value is the full ordered,
// *visible* list — an item missing from it is hidden; array order is display
// order. Built-in defaults are just the initial value, not a protected subset,
// so users can reorder, rename, or hide any entry (including built-ins) and
// add their own.
//
// The lists belong to the account (profiles.payment_wallets / payment_banks,
// 046). localStorage is this device's copy, cleared on sign-out;
// lib/paymentMethodSync.ts keeps the two the same.
export type PaymentListKind = 'wallets' | 'banks'
export const PAYMENT_LIST_KINDS: PaymentListKind[] = ['wallets', 'banks']

const STORAGE: Record<PaymentListKind, { key: string; field: string }> = {
  wallets: { key: 'pencekeep_method_list', field: 'MFS' },
  banks: { key: 'pencekeep_account_list', field: 'BankAccounts' },
}

// Bumped on every change, so open screens show it
const useVersionStore = create<{ version: number }>(() => ({ version: 0 }))
const bumpVersion = () => useVersionStore.setState((s) => ({ version: s.version + 1 }))

let onUserChange: ((kind: PaymentListKind) => void) | null = null
/** For paymentMethodSync.ts: called after the user changes a list, never in demo mode. */
export function onPaymentListChange(listener: (kind: PaymentListKind) => void) {
  onUserChange = listener
}

/** This device's copy of a customised list, or null when there is none. */
export function readDeviceList(kind: PaymentListKind): string[] | null {
  const { key, field } = STORAGE[kind]
  try {
    const list = (JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, unknown> | null)?.[field]
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : null
  } catch {
    return null
  }
}

export function writeDeviceList(kind: PaymentListKind, list: string[] | null) {
  const { key, field } = STORAGE[kind]
  if (list) localStorage.setItem(key, JSON.stringify({ [field]: list }))
  else localStorage.removeItem(key)
  bumpVersion()
}

function change(kind: PaymentListKind, list: string[] | null) {
  const demo = useDemoStore.getState()
  if (demo.isDemo) {
    demo.setPaymentList(kind, list)
    bumpVersion()
    return
  }
  writeDeviceList(kind, list)
  onUserChange?.(kind)
}

function current(kind: PaymentListKind): string[] {
  const demo = useDemoStore.getState()
  const custom = demo.isDemo ? demo.paymentLists[kind] : readDeviceList(kind)
  if (custom) return custom
  const preset = REGION_PRESETS[regionForCurrency(getActiveCurrency())]
  return [...(kind === 'wallets' ? preset.wallets : preset.bankAccounts)]
}

export const getMfsProviders = () => current('wallets')
export const setMfsProviders = (list: string[]) => change('wallets', list)
export const resetMfsProviders = () => change('wallets', null)

export const getBankAccounts = () => current('banks')
export const setBankAccounts = (list: string[]) => change('banks', list)
export const resetBankAccounts = () => change('banks', null)

/** Both lists, updated when they change here or arrive from the account. */
export function usePaymentLists(): { wallets: string[]; banks: string[] } {
  useVersionStore((s) => s.version)
  return { wallets: current('wallets'), banks: current('banks') }
}
