import { describe, expect, it } from 'vitest'
import { buildCategoryIndex, suggestCategory } from '@/lib/categorySuggest'
import { readFileSync } from 'node:fs'
import { DEFAULT_CATEGORIES, LOCAL_CATEGORIES } from '@/lib/constants'

type Cat = { id: string; name: string; main_group: string; type: 'Expense' | 'Income' }
const list = (items: readonly { name: string; main_group: string; type: 'Expense' | 'Income' }[]): Cat[] =>
  items.map((c) => ({ ...c, id: c.name }))

const BD = list(DEFAULT_CATEGORIES)
const SQL = readFileSync('supabase/migrations/050_country_presets.sql', 'utf8').split('── 2.')[1]
const SHARED = [...SQL.matchAll(/\(p_user_id, '([^']+)',\s+'([^']+)',\s+'(Expense|Income)'/g)]
  .map(([, name, main_group, type]) => ({ name, main_group, type: type as 'Expense' | 'Income' }))
const GLOBAL = list(SHARED)
const inCountry = (currency: string) => list([
  ...SHARED, ...LOCAL_CATEGORIES.filter((c) => c.currencies.includes(currency)).map((c) => ({ ...c, type: 'Expense' as const })),
])

const empty = buildCategoryIndex([])
const guess = (text: string, cats: Cat[], type: 'Expense' | 'Income' = 'Expense') => suggestCategory(text, type, cats, empty)

// What someone with no past entries should get
const BD_NOTES: [string, string | null][] = [
  ['Uber to office', 'Uber/Pathao'], ['Pathao bike to Banani', 'Uber/Pathao'], ['Pathao Food burger', 'Restaurants'],
  ['Foodpanda order', 'Restaurants'], ['rickshaw to market', 'Rickshaw Fare'], ['riksha vara', 'Rickshaw Fare'],
  ['রিকশা ভাড়া', 'Rickshaw Fare'], ['bus to Gazipur', 'Bus Fare'], ['বাসের ভাড়া', 'Bus Fare'], ['bashar vara', 'Rent'],
  ['বাসা ভাড়া', 'Rent'], ['house rent', 'Rent'], ['CNG to hospital', 'Other Transport'], ['metro rail', 'Other Transport'],
  ['train ticket to Sylhet', 'Other Transport'], ['hospital to home rickshaw', 'Rickshaw Fare'],
  ['Lunch at office', 'Food'], ['dupurer khabar', 'Food'], ['রাতের খাবার', 'Food'], ['nasta', 'Food'],
  ['Dinner at KFC', 'Food'], ['KFC', 'Restaurants'], ['kacchi', 'Restaurants'], ['chicken burger', 'Restaurants'],
  ['cha', 'Coffee'], ['milk tea', 'Coffee'], ['North End', 'Coffee'], ['chicken', 'Groceries'],
  ['Shwapno', 'Groceries'], ['kacha bazar', 'Groceries'], ['বাজার', 'Groceries'], ['rice and oil', 'Groceries'],
  ['dim and milk', 'Groceries'], ['mangoes', 'Fruits'], ['ice cream', 'Snacks'], ['chips and chocolate', 'Snacks'],
  ['GP recharge', 'Phone Bill'], ['flexiload', 'Phone Bill'], ['MB pack', 'Phone Bill'], ['wifi bill', 'Internet Bill'],
  ['current bill', 'Electricity, Gas & Water'], ['DESCO prepaid', 'Electricity, Gas & Water'], ['বিদ্যুৎ বিল', 'Electricity, Gas & Water'],
  ['gas cylinder', 'Electricity, Gas & Water'], ['medicine for mom', 'Medical'], ['oshudh', 'Medical'], ['ডাক্তার', 'Medical'],
  ['Napa', 'Medical'], ['semester fee', 'Education'], ['tuition fees', 'Education'], ['khata kolom', 'Education'],
  ['Netflix', 'Subscriptions'], ['Star Cineplex', 'Entertainment'], ['haircut', 'Personal Care'], ['shampoo', 'Personal Care'],
  ['panjabi for Eid', 'Shopping'], ['new shoes', 'Shopping'], ['Daraz order', 'Shopping'], ['phone case', 'Shopping'],
  ['new phone', 'Shopping'], ['attar', 'Personal Care'], ['zakat', 'Donate'], ['mosque donation', 'Donate'],
  ['birthday gift for Rafi', 'Gift'], ['sent to parents', 'Family Support'], ['bua salary', 'Household'],
  ['detergent', 'Household'], ['cash out charge', 'Cashout Charge'], ['petrol', 'Other Transport'], ['hotel in Sylhet', 'Travel'], ['auto', 'Rickshaw Fare'], ['laundry', 'Household'],
  // Nothing to go on, so no guess
  ['Rahim', null], ['something', null], ['500', null], ['office', null], ['others', null],
]
const GLOBAL_NOTES: [string, string | null][] = [
  ['Tesco', 'Groceries'], ['weekly shop at Lidl', 'Groceries'], ['lunch', 'Restaurants'], ['Starbucks', 'Coffee'],
  ['Uber to airport', 'Taxi / Rideshare'], ['Uber Eats', 'Restaurants'], ['bus pass', 'Public Transport'],
  ['monthly rent', 'Rent'], ['electricity', 'Electricity, Gas & Water'], ['chips', 'Snacks'], ['health insurance', 'Insurance'], ['visa fee', 'Travel'], ['gas', 'Fuel'], ['maid', 'Household'], ['gym membership', 'Personal Care'],
  ['Spotify', 'Subscriptions'], ['pharmacy', 'Medical'], ['cinema tickets', 'Entertainment'], ['gas station', 'Fuel'],
  ['textbooks', 'Education'], ['jeans', 'Shopping'], ['SIM top up', 'Phone Bill'], ['money sent home', 'Family Support'],
]
const INCOME_NOTES: [string, string | null][] = [
  ['December salary', 'Salary'], ['বেতন', 'Salary'], ['Upwork payment', 'Freelance'], ['from parents', 'Family Support Received'], ['Eid salami', 'Gift Received'],
  ['refund from Daraz', null], ['from Rahim', null],
]

describe('suggestCategory with no past entries', () => {
  const wrong = (notes: [string, string | null][], cats: Cat[], type?: 'Income') =>
    notes.map(([text, want]) => ({ text, want, got: guess(text, cats, type) })).filter((r) => r.got !== r.want)

  it('sorts everyday notes into the Bangladesh categories', () => expect(wrong(BD_NOTES, BD)).toEqual([]))
  it('sorts everyday notes into the global categories', () => expect(wrong(GLOBAL_NOTES, GLOBAL)).toEqual([]))
  it('sorts income', () => expect(wrong(INCOME_NOTES, BD, 'Income')).toEqual([]))

  it('knows the words and categories of each country', () => {
    const cases: Record<string, [string, string][]> = {
      INR: [['auto to station', 'Auto Rickshaw'], ['maid salary', 'House Help'], ['Blinkit order', 'Groceries'], ['Ola cab', 'Taxi / Rideshare'], ['Jio recharge', 'Phone Bill']],
      PKR: [['rickshaw', 'Rickshaw Fare'], ['K-Electric', 'Electricity, Gas & Water'], ['Careem', 'Taxi / Rideshare']],
      GBP: [['council tax', 'Council Tax'], ['Waitrose', 'Groceries'], ['oyster top up', 'Public Transport']],
      USD: [['parking', 'Car & Parking'], ['gas', 'Fuel'], ['Kroger', 'Groceries']],
      AED: [['Emirates ID', 'Visa & Documents'], ['Talabat', 'Restaurants'], ['DEWA', 'Electricity, Gas & Water']],
      SAR: [['iqama renewal', 'Visa & Documents'], ['HungerStation', 'Restaurants']],
      MYR: [['toll', 'Car & Parking'], ['99 speedmart', 'Groceries'], ['GrabFood', 'Restaurants']],
      SEK: [['ICA', 'Groceries']],
    }
    for (const [currency, notes] of Object.entries(cases)) expect(wrong(notes, inCountry(currency)), currency).toEqual([])
  })

  it('copes with a list that grew by itself', () => {
    const own = list([
      ['Restaurants', 'Dining Out'], ['Restaurants', 'Food'], ['Food', 'Food'], ['Snaks', 'Dining Out'], ['Grocery', 'Grocery'],
      ['Youtube Subscription', 'Entertainment'], ['Subscription (general)', 'Subscription'], ['Skill Train', 'Skill Train'],
      ['Transport', 'Transport'], ['Toiletries', 'Cleaning'], ['Personal Care (general)', 'Personal Care'],
    ].map(([name, main_group]) => ({ name, main_group, type: 'Expense' as const }))).map((c) => ({ ...c, id: `${c.main_group}/${c.name}` }))
    const txn = (category_id: string, description = '') => ({ type: 'Expense' as const, category_id, description, txn_date: '2026-12-01' })
    const used = buildCategoryIndex([txn('Food/Restaurants'), txn('Dining Out/Restaurants'), txn('Dining Out/Restaurants')])
    const pick = (text: string) => suggestCategory(text, 'Expense', own, used)
    expect(pick('kfc')).toBe('Dining Out/Restaurants')
    expect(pick('restaurants')).toBe('Dining Out/Restaurants')
    expect(pick('netflix')).toBe('Subscription/Subscription (general)')
    expect(pick('shampoo')).toBe('Personal Care/Personal Care (general)')
    expect(pick('train ticket')).toBe('Transport/Transport')
    expect(pick('chips')).toBe('Dining Out/Snaks')
  })
})
