import { create } from 'zustand'
import { useDemoStore } from '@/stores/demoStore'
import { getActiveCurrency } from './utils'
import { ALL_PRESETS, presetForCurrency } from './region'

// The user's own MFS / wallet list and the bank list shared by Card and Bank
// Transfer. Until a user customises a list, its defaults come from their
// country's preset (lib/region.ts): a BDT user sees bKash/Nagad/Rocket and a
// GBP user sees PayPal/Revolut/Wise. Each stored value is the full list in
// display order. What the user hid stays in it and is also named in the 'hidden'
// list, so it keeps its place and is easy to show again.
//
// The lists belong to the account (profiles.payment_wallets / payment_banks,
// 046, and payment_hidden, 051). localStorage is this device's copy, cleared on sign-out;
// lib/paymentMethodSync.ts keeps the two the same.
export type PaymentOptionKind = 'wallets' | 'banks'
export type PaymentListKind = PaymentOptionKind | 'hidden'
export const PAYMENT_LIST_KINDS: PaymentListKind[] = ['wallets', 'banks', 'hidden']
const OPTION_KINDS: PaymentOptionKind[] = ['wallets', 'banks']

const STORAGE: Record<PaymentListKind, { key: string; field: string }> = {
  wallets: { key: 'pencekeep_method_list', field: 'MFS' },
  banks: { key: 'pencekeep_account_list', field: 'BankAccounts' },
  hidden: { key: 'pencekeep_hidden_methods', field: 'Hidden' },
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

// null = never changed
function customList(kind: PaymentListKind): string[] | null {
  const demo = useDemoStore.getState()
  return (demo.isDemo ? demo.paymentLists[kind] : readDeviceList(kind)) ?? null
}

const defaults = (kind: PaymentOptionKind, preset = presetForCurrency(getActiveCurrency())) =>
  [...(kind === 'wallets' ? preset.wallets : preset.bankAccounts)]

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const has = (list: string[], name: string) => list.some((v) => same(v, name))

/** Adds what is missing, keeping "Other" last. */
function withExtras(list: string[], extras: string[]): string[] {
  const all = [...list]
  for (const name of extras) if (!has(all, name)) all.push(name)
  return [...all.filter((v) => !same(v, 'Other')), ...all.filter((v) => same(v, 'Other'))]
}

const allOf = (kind: PaymentOptionKind) => customList(kind) ?? defaults(kind)
const hiddenList = () => customList('hidden') ?? []
const setHidden = (list: string[]) => change('hidden', list.length > 0 ? list : null)
function visible(kind: PaymentOptionKind): string[] {
  const hidden = hiddenList()
  return allOf(kind).filter((v) => !has(hidden, v))
}

// What can be chosen for a new entry
export const getMfsProviders = () => visible('wallets')
export const getBankAccounts = () => visible('banks')
/** Hidden ones too, for finding past entries */
export const getAllMfsProviders = () => allOf('wallets')

export const setMfsProviders = (list: string[]) => change('wallets', list)
export const setBankAccounts = (list: string[]) => change('banks', list)
export const setPaymentOptions = (kind: PaymentOptionKind, list: string[]) => change(kind, list)

/** One of the country's own options: it can be hidden, and always comes back with the defaults. */
export const isDefaultOption = (kind: PaymentOptionKind, name: string) => has(defaults(kind), name)

/** Adds an option, or shows the hidden one with that name. Returns the name as it is listed. */
export function addPaymentOption(kind: PaymentOptionKind, name: string): string {
  const existing = allOf(kind).find((v) => same(v, name))
  if (existing) showPaymentOption(existing)
  else {
    showPaymentOption(name)
    change(kind, withExtras(allOf(kind), [name]))
  }
  return existing ?? name
}

export function hidePaymentOption(name: string) {
  if (!has(hiddenList(), name)) setHidden([...hiddenList(), name])
}

export function showPaymentOption(name: string) {
  if (has(hiddenList(), name)) setHidden(hiddenList().filter((v) => !same(v, name)))
}

export function removePaymentOption(kind: PaymentOptionKind, name: string) {
  change(kind, allOf(kind).filter((v) => v !== name))
  showPaymentOption(name)
}

/** False when the list already has another option with the new name. */
export function renamePaymentOption(kind: PaymentOptionKind, from: string, to: string): boolean {
  const list = allOf(kind)
  if (list.some((v) => v !== from && same(v, to))) return false
  if (from === to) return true
  const wasHidden = has(hiddenList(), from)
  change(kind, list.map((v) => (v === from ? to : v)))
  if (wasHidden) setHidden([...hiddenList().filter((v) => !same(v, from)), to])
  return true
}

/** The country's list, plus what the user added. Options of other countries' lists are left out. */
function rebuild(kind: PaymentOptionKind) {
  const custom = customList(kind)
  if (!custom) return
  const own = custom.filter((v) => !ALL_PRESETS.some((p) => has(defaults(kind, p), v)))
  change(kind, own.length > 0 ? withExtras(defaults(kind), own) : null)
}

/** Brings back and shows every option of the country. */
export function restoreDefaultOptions(kind: PaymentOptionKind) {
  rebuild(kind)
  const hidden = hiddenList()
  const left = hidden.filter((v) => !isDefaultOption(kind, v))
  if (left.length < hidden.length) setHidden(left)
}

/** Call after the account's currency changed. */
export function followCurrency() {
  OPTION_KINDS.forEach(rebuild)
}

/** Adds the options of another country to the user's own. */
export function addCountryOptions(country: string) {
  const preset = ALL_PRESETS.find((p) => p.country === country)
  if (!preset) return
  for (const kind of OPTION_KINDS) {
    const names = defaults(kind, preset)
    change(kind, withExtras(allOf(kind), names))
    const hidden = hiddenList()
    const left = hidden.filter((v) => same(v, 'Other') || !has(names, v))
    if (left.length < hidden.length) setHidden(left)
  }
}

/** Remembers the lists, and returns what puts them back. */
export function rememberPaymentLists(): () => void {
  const before = PAYMENT_LIST_KINDS.map((kind) => [kind, customList(kind)] as const)
  return () => {
    for (const [kind, list] of before) {
      if (JSON.stringify(customList(kind)) !== JSON.stringify(list)) change(kind, list)
    }
  }
}

/** What can be chosen, updated when it changes here or arrives from the account. */
export function usePaymentLists(): { wallets: string[]; banks: string[] } {
  useVersionStore((s) => s.version)
  return { wallets: visible('wallets'), banks: visible('banks') }
}

/** Everything in the lists, for the settings page. */
export function usePaymentSettings(): { wallets: string[]; banks: string[]; isHidden: (name: string) => boolean } {
  useVersionStore((s) => s.version)
  const hidden = hiddenList()
  return { wallets: allOf('wallets'), banks: allOf('banks'), isHidden: (name) => has(hidden, name) }
}
