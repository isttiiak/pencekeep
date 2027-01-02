// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import {
  addCountryOptions, addPaymentOption, followCurrency, getAllMfsProviders, getBankAccounts, getMfsProviders, hidePaymentOption,
  isDefaultOption, rememberPaymentLists, removePaymentOption, renamePaymentOption, restoreDefaultOptions, setBankAccounts, showPaymentOption,
} from './paymentMethodPrefs'
import { presetForCurrency } from './region'
import { setActiveCurrency } from './utils'
import { useDemoStore } from '@/stores/demoStore'

const bd = presetForCurrency('BDT')

describe('payment options', () => {
  beforeEach(() => {
    localStorage.clear()
    useDemoStore.setState({ isDemo: false, paymentLists: {} })
    setActiveCurrency('BDT')
  })

  it('hides an option, and shows it again in the same place', () => {
    hidePaymentOption('MFS - Nagad')
    expect(getMfsProviders()).not.toContain('MFS - Nagad')
    expect(getAllMfsProviders()).toEqual(bd.wallets)
    showPaymentOption('MFS - Nagad')
    expect(getMfsProviders()).toEqual(bd.wallets)
  })

  it('restores every option of the country, shown, and keeps added ones as they were', () => {
    setBankAccounts(['Trust Bank', 'My Bank', 'City Bank']) // the others were removed before hiding existed
    hidePaymentOption('City Bank')
    hidePaymentOption('My Bank')
    restoreDefaultOptions('banks')
    expect(getBankAccounts()).toEqual(expect.arrayContaining([...bd.bankAccounts, 'Trust Bank']))
    expect(getBankAccounts()).not.toContain('My Bank')
    expect(getBankAccounts().at(-1)).toBe('Other')
  })

  it('restores one list without touching the other', () => {
    hidePaymentOption('MFS - Nagad')
    hidePaymentOption('City Bank')
    restoreDefaultOptions('banks')
    expect(getBankAccounts()).toEqual(bd.bankAccounts)
    expect(getMfsProviders()).not.toContain('MFS - Nagad')
  })

  it('follows a new currency, and keeps only what the user added', () => {
    addPaymentOption('banks', 'Trust Bank')
    hidePaymentOption('MFS - Nagad')
    setActiveCurrency('SEK')
    followCurrency()
    const se = presetForCurrency('SEK')
    expect(getBankAccounts()).toEqual(expect.arrayContaining([...se.bankAccounts, 'Trust Bank']))
    expect(getBankAccounts()).not.toContain('City Bank')
    expect(getMfsProviders()).toEqual(se.wallets)
  })

  it("adds another country's options, and restoring takes them out", () => {
    setActiveCurrency('SEK')
    addCountryOptions(bd.country)
    expect(getMfsProviders()).toEqual(expect.arrayContaining([...bd.wallets, ...presetForCurrency('SEK').wallets]))
    restoreDefaultOptions('wallets')
    expect(getMfsProviders()).toEqual(presetForCurrency('SEK').wallets)
  })

  it('shows a hidden option when it is added again', () => {
    hidePaymentOption('City Bank')
    expect(addPaymentOption('banks', 'city bank')).toBe('City Bank')
    expect(getBankAccounts()).toEqual(bd.bankAccounts)
  })

  it('renames without repeating a name, and stays hidden', () => {
    expect(renamePaymentOption('banks', 'City Bank', 'prime bank')).toBe(false)
    hidePaymentOption('City Bank')
    expect(renamePaymentOption('banks', 'City Bank', 'City Savings')).toBe(true)
    expect(getBankAccounts()).not.toContain('City Savings')
    showPaymentOption('City Savings')
    expect(getBankAccounts()).toContain('City Savings')
  })

  it('deletes an added option, and can put it back', () => {
    addPaymentOption('banks', 'Trust Bank')
    hidePaymentOption('Trust Bank')
    expect(isDefaultOption('banks', 'Trust Bank')).toBe(false)
    const undo = rememberPaymentLists()
    removePaymentOption('banks', 'Trust Bank')
    addPaymentOption('banks', 'Trust Bank')
    expect(getBankAccounts()).toContain('Trust Bank')
    undo()
    expect(getBankAccounts()).not.toContain('Trust Bank')
  })
})
