import { describe, expect, it } from 'vitest'
import { buildCategoryIndex } from '@/lib/categorySuggest'
import { DEFAULT_CATEGORIES } from '@/lib/constants'
import { presetForCurrency } from '@/lib/region'
import { completeDraft, readNote, type NoteContext } from '@/lib/quickNote'

const ctx: NoteContext = {
  today: '2027-01-02', // a Saturday
  currency: 'BDT',
  dateOrder: 'DMY',
  wallets: ['MFS - bKash', 'MFS - Nagad', 'MFS - Rocket'],
  bankAccounts: ['BRAC Bank Savings', 'City Bank', 'Prime Bank'],
  categories: DEFAULT_CATEGORIES.map((c) => ({
    ...c, id: c.name, user_id: 'u', color_hex: null, is_default: true, created_at: '',
  })),
  index: buildCategoryIndex([]),
  allowIncome: true,
  type: 'Expense',
}
const read = (text: string, over: Partial<NoteContext> = {}) => readNote(text, { ...ctx, ...over }).draft

describe('readNote', () => {
  it.each([
    // note, amount, description, category
    ['Spent 450 on Uber', 450, 'Uber', 'Uber/Pathao'],
    ['lunch 250', 250, 'Lunch', 'Food'],
    ['Paid 1,200 tk for internet bill', 1200, 'Internet bill', 'Internet Bill'],
    ['i bought a shirt for 1.5k', 1500, 'Shirt', 'Shopping'],
    ['bashar vara 12 hajar', 12000, 'Bashar vara', 'Rent'],
    ['2 burgers 450', 450, '2 burgers', 'Restaurants'],
    ['rice 5 kg 400 taka', 400, 'Rice 5 kg', 'Groceries'],
    ['GP 30GB pack 498', 498, 'GP 30GB pack', 'Phone Bill'],
    ['uber 5km 180', 180, 'Uber 5km', 'Uber/Pathao'],
    ['kfc 890/-', 890, 'KFC', 'Restaurants'],
    ['রিকশা ভাড়া ৪০ টাকা', 40, 'রিকশা ভাড়া', 'Rickshaw Fare'],
    ['৳300 medicine for mom', 300, 'Medicine for mom', 'Medical'],
    ['rahim 300', 300, 'Rahim', undefined],
  ])('%s', (note, amount, description, category) => {
    const draft = read(note)
    expect([draft.amount, draft.description, draft.category_id]).toEqual([amount, description, category])
  })

  it('leaves the amount for the user when there are two prices or a sum', () => {
    expect(read('lunch 200tk uber 100tk').amount).toBeUndefined()
    expect(read('lunch 200+50').amount).toBeUndefined()
    expect(read('recharge 01712345678').amount).toBeUndefined()
  })

  it('does not fill in an amount in another currency', () => {
    expect(readNote('netflix 10 usd', ctx)).toMatchObject({ foreign: 'USD', draft: { description: 'Netflix' } })
    expect(read('netflix 10 usd').amount).toBeUndefined()
    expect(read('netflix $10', { currency: 'USD' }).amount).toBe(10)
  })

  it.each([
    ['tea 20 yesterday', '2027-01-01', 'Tea'],
    ['gotokal cha 20', '2027-01-01', 'Cha'],
    ['tea 20 3 days ago', '2026-12-30', 'Tea'],
    ['tea 20 on friday', '2027-01-01', 'Tea'],
    ['tea 20 last saturday', '2026-12-26', 'Tea'],
    ['tea 20 on 28 dec', '2026-12-28', 'Tea'],
    ['tea 20 28/12/2026', '2026-12-28', 'Tea'],
    ['tea 20', undefined, 'Tea'],
  ])('dates: %s', (note, date, description) => {
    const draft = read(note)
    expect([draft.txn_date, draft.amount, draft.description]).toEqual([date, 20, description])
  })

  it.each([
    ['lunch 250 bkash', 'MFS - bKash', 'bKash', 'Lunch'],
    ['lunch 250 paid by nagad', 'MFS - Nagad', 'Nagad', 'Lunch'],
    ['shoes 2500 with city bank card', 'Card', 'City Bank', 'Shoes'],
    ['lunch 250 cash', 'Cash', 'Cash', 'Lunch'],
    ['birthday card 100', undefined, undefined, 'Birthday card'],
    ['amazon prime 300', undefined, undefined, 'Amazon prime'],
    ['bkash cash out charge 18', 'MFS - bKash', 'bKash', 'Bkash cash out charge'],
  ])('payment: %s', (note, method, account, description) => {
    const draft = read(note)
    expect([draft.payment_method, draft.account, draft.description]).toEqual([method, account, description])
  })

  it('tells income from a salary someone else was paid', () => {
    expect(read('salary 50000')).toMatchObject({ type: 'Income', category_id: 'Salary' })
    expect(read('bua salary 3000')).toMatchObject({ type: 'Expense', category_id: 'Household' })
    expect(read('salary 50000', { allowIncome: false }).type).toBe('Expense')
  })
})

describe('completeDraft', () => {
  const history = buildCategoryIndex([{ type: 'Expense', description: 'Uber', category_id: 'Entertainment' }])

  it('fills what the AI left out', () => {
    expect(completeDraft({ amount: 450, txn_date: ctx.today }, 'uber to airport 450 bkash', ctx)?.draft).toEqual({
      type: 'Expense', amount: 450, txn_date: ctx.today, description: 'Uber to airport',
      category_id: 'Uber/Pathao', payment_method: 'MFS - bKash', account: 'bKash',
    })
  })

  it("keeps the AI's choice, unless the user filed the same thing elsewhere before", () => {
    const ai = { type: 'Expense' as const, amount: 450, description: 'Uber', category_id: 'Others' }
    expect(completeDraft(ai, 'uber 450', ctx)?.draft.category_id).toBe('Others')
    expect(completeDraft(ai, 'uber 450', { ...ctx, index: history })?.draft.category_id).toBe('Entertainment')
  })

  it('does not accept the whole note as a description, or a wrong date', () => {
    const ai = { amount: 450, description: 'Spent 450 on Uber yesterday', txn_date: '2026-12-25' }
    expect(completeDraft(ai, 'Spent 450 on Uber yesterday', ctx)?.draft)
      .toMatchObject({ description: 'Uber', txn_date: '2027-01-01' })
  })

  it('returns null when a note says too little and there is no AI answer', () => {
    expect(completeDraft(null, 'hello there', ctx)).toBeNull()
    expect(completeDraft(null, 'zorpa 10 usd', ctx)).toMatchObject({ foreign: 'USD', draft: { description: 'Zorpa' } })
    expect(completeDraft(null, 'lunch', ctx)?.draft).toMatchObject({ description: 'Lunch', category_id: 'Food' })
  })
})

describe('paying in other countries', () => {
  const read = (note: string, currency: string) => {
    const { wallets, bankAccounts } = presetForCurrency(currency)
    return readNote(note, { ...ctx, currency, wallets, bankAccounts })
  }

  it.each([
    ['lunch 120 swish', 'SEK', 120, 'MFS - Swish', 'Swish'],
    ['coffee 45 kr', 'SEK', 45, undefined, undefined],
    ['RM 15 nasi lemak tng', 'MYR', 15, "MFS - Touch 'n Go", "Touch 'n Go"],
    ['groceries 800 gpay', 'INR', 800, 'MFS - Google Pay', 'Google Pay'],
    ['dinner 30 cash app', 'USD', 30, 'MFS - Cash App', 'Cash App'],
    ['taxi 25 aed by mashreq card', 'AED', 25, 'Card', 'Mashreq'],
    ['taxis 40 by card', 'INR', 40, 'Card', undefined],
    ['rent 900 td bank transfer', 'CAD', 900, 'Bank Transfer', 'TD Bank'],
  ])('reads "%s"', (note, currency, amount, method, account) => {
    const { draft, foreign } = read(note, currency)
    expect(foreign).toBeNull()
    expect([draft.amount, draft.payment_method, draft.account]).toEqual([amount, method, account])
  })

  it('does not take another currency for this one', () => {
    expect(read('hotel 200 aed', 'BDT')).toMatchObject({ foreign: 'AED' })
    expect(read('confirm 12 items 300', 'BDT').foreign).toBeNull()
  })
})
