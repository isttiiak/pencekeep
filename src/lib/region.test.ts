import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { CURRENCIES } from './constants'
import {
  currencyForCountry, detectCountry, formatPaymentMethod, householdMethods, PAYMENT_PRESETS, presetForCurrency, regionForCurrency,
} from './region'

describe('payment presets', () => {
  it('follows the currency, with one list for everywhere else', () => {
    expect(presetForCurrency('BDT').wallets).toContain('MFS - bKash')
    expect(presetForCurrency('SEK').wallets[0]).toBe('MFS - Swish')
    expect(presetForCurrency('JPY').country).toBe('Other countries')
    expect(presetForCurrency(undefined).country).toBe('Other countries')
  })

  it('has clean lists for currencies people can choose', () => {
    for (const p of PAYMENT_PRESETS) {
      expect(CURRENCIES).toContain(p.currency)
      expect(p.wallets.every((w) => w.startsWith('MFS - '))).toBe(true)
      expect(p.bankAccounts.at(-1)).toBe('Other')
      const names = [...p.wallets.map(formatPaymentMethod), ...p.bankAccounts].map((n) => n.toLowerCase())
      expect(new Set(names).size).toBe(names.length)
    }
  })

  it('keeps every name that entries were already saved with', () => {
    const { wallets, bankAccounts } = presetForCurrency('BDT')
    expect(wallets).toEqual(expect.arrayContaining(['MFS - bKash', 'MFS - Nagad', 'MFS - Rocket']))
    expect(bankAccounts).toEqual(expect.arrayContaining(
      ['BRAC Bank Savings', 'Islami Bank', 'Prime Bank', 'Dutch Bangla Bank', 'City Bank', 'Other'],
    ))
  })

  it('gives a new household the same methods as the database does', () => {
    const sql = readFileSync('supabase/migrations/050_country_presets.sql', 'utf8')
    const rows = [...sql.matchAll(/WHEN '(\w{3})' THEN ARRAY\[(.+)\]/g)]
    expect(rows.map((r) => r[1])).toEqual(PAYMENT_PRESETS.map((p) => p.currency))
    for (const [, currency, list] of rows) {
      const wallets = [...list.matchAll(/'((?:[^']|'')+)'/g)].map((m) => m[1].replace(/''/g, "'"))
      expect(householdMethods(currency)).toEqual(['Cash', ...wallets, 'Card', 'Bank Transfer'])
    }
    expect(householdMethods('JPY')).toEqual(['Cash', 'PayPal', 'Wise', 'Card', 'Bank Transfer'])
  })
})

describe('regionForCurrency', () => {
  it('keeps Bangladesh presets for BDT and global ones otherwise', () => {
    expect(regionForCurrency('BDT')).toBe('bd')
    expect(regionForCurrency('USD')).toBe('global')
    expect(regionForCurrency(undefined)).toBe('global')
  })
})

describe('detectCountry', () => {
  it('prefers the timezone — a student abroad keeps their home language', () => {
    expect(detectCountry(['en-BD'], 'Europe/London')).toBe('GB')
    expect(detectCountry(['bn-BD'], 'Asia/Dhaka')).toBe('BD')
  })

  it('falls back to the language region for unmapped timezones', () => {
    expect(detectCountry(['en-AU'], 'Australia/Perth')).toBe('AU')
  })

  it('treats unmapped American zones as the US', () => {
    expect(detectCountry(['en'], 'America/Chicago')).toBe('US')
  })

  it('returns null when nothing is known', () => {
    expect(detectCountry(['en'], 'Etc/UTC')).toBeNull()
  })
})

describe('currencyForCountry', () => {
  it('maps known countries and falls back to USD', () => {
    expect(currencyForCountry('BD')).toBe('BDT')
    expect(currencyForCountry('DE')).toBe('EUR')
    expect(currencyForCountry('ZZ')).toBe('USD')
    expect(currencyForCountry(null)).toBe('USD')
  })
})

describe('formatPaymentMethod', () => {
  it('drops the internal wallet prefix only', () => {
    expect(formatPaymentMethod('MFS - bKash')).toBe('bKash')
    expect(formatPaymentMethod('MFS - PayPal')).toBe('PayPal')
    expect(formatPaymentMethod('Bank Transfer')).toBe('Bank Transfer')
  })
})
