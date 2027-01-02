import type { ParsedTransactionDraft } from '@/lib/aiParseTransaction'
import { noteTokens } from '@/lib/categoryKeywords'
import { guessCategory, type CategoryGuess, type CategoryIndex } from '@/lib/categorySuggest'
import { parseFlexibleDate, type DateOrder } from '@/lib/flexibleDate'
import { formatPaymentMethod } from '@/lib/region'
import { CODES, currencyOf, findBankAccount } from '@/lib/smsParse'
import { addDaysISO, round2 } from '@/lib/utils'
import type { Category } from '@/types/expense.types'

// Reads a short note such as "lunch 250 bkash yesterday" on the device. It
// fills the form when AI is off or can't be reached, and checks the AI's
// answer when it is on.

export interface NoteContext {
  today: string
  currency: string
  dateOrder: DateOrder
  wallets: string[]
  bankAccounts: string[]
  categories: Category[]
  index: CategoryIndex
  allowIncome: boolean
  /** The type chosen on the form, for a note that doesn't say */
  type: 'Expense' | 'Income'
}

export interface NoteReading {
  draft: ParsedTransactionDraft
  /** Set when the amount is in another currency, so it can't be filled in */
  foreign: string | null
}

const MAX_AMOUNT = 9_999_999_999.99

// \b doesn't know Bangla letters
const word = (source: string, flags = 'iu') =>
  new RegExp(`(^|[^\\p{L}\\p{M}\\p{N}])(?:${source.normalize('NFC')})(?![\\p{L}\\p{M}\\p{N}])`, flags)

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MONTH = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'

// Dates in a note are nearly always in the past, so "12 dec" in January means last month
function recentDate(dayMonth: string, today: string): string | null {
  const year = Number(today.slice(0, 4))
  for (const y of [year, year - 1]) {
    const date = parseFlexibleDate(`${dayMonth} ${y}`, 'DMY')
    if (date && date <= today) return date
  }
  return null
}

function takeDate(text: string, ctx: NoteContext): { date: string | null; rest: string } {
  const { today } = ctx
  const rules: [RegExp, (m: RegExpExecArray) => string | null][] = [
    [word('(\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4})'), (m) => parseFlexibleDate(m[2], ctx.dateOrder)],
    [word(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH})\\.?,?\\s+(\\d{4})`), (m) => parseFlexibleDate(`${m[2]} ${m[3]} ${m[4]}`, 'DMY')],
    [word(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH})`), (m) => recentDate(`${m[2]} ${m[3]}`, today)],
    [word(`(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?`), (m) => recentDate(`${m[3]} ${m[2]}`, today)],
    [word('(?:the )?day before yesterday|porshu|parshu|গত পরশু|পরশু'), () => addDaysISO(today, -2)],
    [word('yesterday|last night|gotokal(?:ke)?|gotkal|গতকাল|গতকালকে'), () => addDaysISO(today, -1)],
    [word('(\\d{1,2})\\s+(?:days?|din)\\s+(?:ago|age)'), (m) => addDaysISO(today, -Number(m[2]))],
    [word('today|tonight|ajke|ajk|aj|আজ|আজকে'), () => today],
    [word('(?:(?:last|on|this)\\s+)?(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)day'), (m) => {
      const [y, mo, d] = today.split('-').map(Number)
      const back = (new Date(y, mo - 1, d).getDay() - WEEKDAYS.indexOf(m[2].slice(0, 3).toLowerCase()) + 7) % 7
      return addDaysISO(today, -(back || (/last/i.test(m[0]) ? 7 : 0)))
    }],
  ]
  for (const [pattern, read] of rules) {
    const m = pattern.exec(text)
    const date = m && read(m)
    if (date) return { date, rest: text.replace(pattern, '$1 ').replace(/\bon\s*$/i, ' ') }
  }
  return { date: null, rest: text }
}

const SYMBOL = `tk\\.?|taka|bdt|৳|টাকা|usd|us\\$|\\$|gbp|£|eur|€|inr|₹|rs\\.?|kr|${CODES}`
const MONEY = new RegExp(
  `(?:(${SYMBOL})\\s*)?(\\d[\\d,]*(?:\\.\\d+)?)(?![\\d.]*\\d)(?:\\s*(k|hajar|hazar|thousand|lakh|lac|হাজার|লাখ)(?![\\p{L}\\p{M}]))?(?:\\s*(/-|/=|(?:${SYMBOL})(?![\\p{L}\\p{M}])))?`,
  'giu',
)
// "5 km", "2 kg", "30GB": a quantity, not money
const UNIT = /^\s*(?:kgs?|g|gm|grams?|ml|l|lt?r|litres?|liters?|pcs?|pieces?|km|gb|mb|mins?|minutes?|hours?|hrs?|days?|din|months?|%|x|ta|টা|টি|জন|কেজি|st|nd|rd|th|am|pm)(?![\p{L}\p{M}])/iu

function multiplier(word: string | undefined): number {
  const w = word?.toLowerCase()
  if (!w) return 1
  return w === 'lakh' || w === 'lac' || w === 'লাখ' ? 100_000 : 1_000
}

function takeAmount(text: string, currency: string): { amount?: number; foreign: string | null; rest: string } {
  const all = [...text.matchAll(MONEY)].flatMap((m) => {
    // The "rs" in "2 burgers 450" is no currency
    const partOfWord = Boolean(m[1]) && /\p{L}/u.test(m[1][0]) && /[\p{L}\p{M}]/u.test(text[m.index - 1] ?? ' ')
    const start = partOfWord ? m.index + m[0].indexOf(m[2]) : m.index
    const before = text[start - 1] ?? ' '
    const end = m.index + m[0].length
    const value = Number(m[2].replace(/,/g, '')) * multiplier(m[3])
    const symbol = (partOfWord ? undefined : m[1]) ?? m[4]
    const isMoney = symbol || (!/[\p{L}\p{M}\p{N}.-]/u.test(before) && !UNIT.test(text.slice(end)) && !/\p{L}/u.test(text[end] ?? ' ') && !/^0\d/.test(m[2]))
    return isMoney && value > 0 && value <= MAX_AMOUNT ? [{ value, symbol, start, end }] : []
  })
  const marked = all.filter((c) => c.symbol)
  // Two prices are two purchases, and "200+50" is for the user to add up
  if (marked.length > 1 || /\d\s*[+*×]\s*\d/.test(text)) return { foreign: null, rest: text }
  // "2 burgers 450": the price is the larger number
  const pick = marked[0] ?? all.sort((a, b) => b.value - a.value)[0]
  if (!pick) return { foreign: null, rest: text }
  const found = pick.symbol && !pick.symbol.startsWith('/')
    ? pick.symbol === 'টাকা' ? 'BDT' : currencyOf(pick.symbol)
    : null
  return {
    ...(found && found !== currency ? { foreign: found } : { amount: round2(pick.value), foreign: null }),
    rest: `${text.slice(0, pick.start)} ${text.slice(pick.end)}`,
  }
}

const VIA = '(?:paid\\s+)?(?:via|by|with|using|through|from|in|on)\\s+(?:my\\s+)?'
const AFTER = '(?:\\s+(?:e|te|diye|theke|payment|দিয়ে))?'
// How people write a wallet's name in a note
const SPELLINGS: Record<string, string> = {
  bkash: 'bkash|bikash|b-kash|বিকাশ',
  'google pay': 'google ?pay|gpay',
  phonepe: 'phone ?pe',
  easypaisa: 'easy ?paisa',
  'interac e-transfer': 'interac(?: e-?transfer)?|e-?transfer',
  "touch 'n go": "touch ?[’']?n[’']? ?go|tng",
  grabpay: 'grab ?pay',
  'e& money': 'e& ?money',
}
const NOT_A_PAYMENT_CARD = /\b(?:gift|sim|metro|birthday|wedding|eid|graphics|memory|sd|id|business|greeting|invitation)\s+cards?\b/i
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function takePayment(text: string, ctx: NoteContext): { method?: string; account?: string; rest: string } {
  for (const wallet of ctx.wallets) {
    const name = formatPaymentMethod(wallet)
    const spelling = SPELLINGS[name.toLowerCase()] ?? escape(name)
    if (!word(spelling).test(text)) continue
    // "bKash charge 15" is what it was for, as well as how it was paid
    const isSubject = word(`(?:${spelling})\\s+(?:cash ?out|charge|fee|send money)`).test(text)
    const rest = isSubject ? text : text.replace(word(`(?:${VIA})?(?:${spelling})${AFTER}`), '$1 ')
    return { method: wallet, account: name, rest }
  }

  const hasCard = word('cards?').test(text) && !NOT_A_PAYMENT_CARD.test(text)
  const hasBank = word('bank(?: transfer)?|a/c').test(text)
  if (hasCard || hasBank) {
    const phrase = word(`${VIA}(?:[\\p{L}\\p{N}]+\\s+){0,3}?(?:cards?|bank(?: transfer| cards?)?)|(?:credit|debit|visa|master) ?card|bank transfer|card(?=\\s*$)`)
    // A bank that isn't said to be how it was paid may be what it was for
    if (hasCard || phrase.test(text)) {
      return {
        method: hasCard ? 'Card' : 'Bank Transfer',
        account: findBankAccount(text, ctx.bankAccounts),
        rest: text.replace(phrase, '$1 '),
      }
    }
  }

  const cash = word(`${VIA}cash|cash(?:\\s+(?:e|diye|payment))?(?=\\s*$)|^\\s*cash(?!\\s*(?:out|in|back))`)
  if (cash.test(text)) return { method: 'Cash', account: 'Cash', rest: text.replace(cash, '$1 ') }
  return { rest: text }
}

const EARNED = word('salary|beton|বেতন|bonus|বোনাস|scholarship|stipend|received|earned|got paid|refund(?:ed)?|income|cashback|pelam|paisi|peyechi|পেলাম|পেয়েছি')
const PAID_OUT = word('paid|pay|gave|spent|sent|bua|maid|driver|cook|guard|darwan|dilam|diyechi|দিলাম|দিয়েছি')

const LEAD_VERB = /^(?:i|we|ami)\s+(?=\S)|^(?:just\s+)?(?:spent|spend|paid|pay|bought|buy|purchased|ordered|had|khoroch|খরচ)(?:\s+(?:for|on|to|a|an|some|the))*(?:\s+|$)/i
const LEAD_LINK = /^(?:for|on|at|of|and|was|a|an|the)\s+/i
const TAIL = /\s+(?:for|on|at|to|via|by|with|from|in|of|and|was|cost|costs|costed|kinlam|kinsi|korlam|khoroch|dilam|holo|laglo|কিনলাম|খরচ|দিলাম)$/i

/** What is left of the note once the amount, date and payment are out of it. */
export function tidyDescription(text: string): string {
  let s = text.replace(/\s+/g, ' ').replace(/^[\s,.;:|–-]+|[\s,.;:|–-]+$/g, '')
  for (let before = ''; before !== s;) {
    before = s
    s = s.replace(LEAD_VERB, '').replace(LEAD_LINK, '').replace(TAIL, '').replace(/^[\s,.;:|–-]+|[\s,.;:|–-]+$/g, '')
  }
  // "kfc" and "gp" are initials: no vowels, so not a word
  s = s.replace(/^[bcdfghjklmnpqrstvwxz]{2,4}(?=\s|$)/, (w) => w.toUpperCase())
  return (s.charAt(0).toUpperCase() + s.slice(1)).slice(0, 200)
}

export function readNote(raw: string, ctx: NoteContext): NoteReading {
  const text = raw.normalize('NFC').replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6)).replace(/\s+/g, ' ').trim()
  const { date, rest: noDate } = takeDate(text, ctx)
  const { amount, foreign, rest: noAmount } = takeAmount(noDate, ctx.currency)
  const { method, account, rest } = takePayment(noAmount, ctx)
  const description = tidyDescription(rest)

  const type = !ctx.allowIncome ? 'Expense' : EARNED.test(text) && !PAID_OUT.test(text) ? 'Income' : ctx.type
  const guess = guessCategory(description, type, ctx.categories, ctx.index)
  return {
    foreign,
    draft: {
      type,
      ...(amount !== undefined && { amount }),
      ...(date && { txn_date: date }),
      ...(description && { description }),
      ...(guess && { category_id: guess.id }),
      ...(method && { payment_method: method, account }),
    },
  }
}

const sameText = (a: string, b: string) => noteTokens(a).join(' ') === noteTokens(b).join(' ')

/**
 * The AI's answer, corrected by what the note and the user's past entries say
 * for certain. Without an answer it is the reading of the note alone, or null
 * when that isn't enough to fill a form with.
 */
export function completeDraft(ai: ParsedTransactionDraft | null, raw: string, ctx: NoteContext): NoteReading | null {
  const { draft: local, foreign } = readNote(raw, ctx)
  if (!ai && !foreign && local.amount === undefined && !local.category_id) return null

  const type = ai?.type ?? local.type ?? ctx.type
  const aiDescription = ai?.description && !sameText(ai.description, raw) ? tidyDescription(ai.description) : undefined
  const description = aiDescription || local.description

  const guesses = [local.description, description]
    .map((d) => (d ? guessCategory(d, type, ctx.categories, ctx.index) : null))
    .filter((g): g is CategoryGuess => g !== null)
  const category = guesses.find((g) => g.certain)?.id ?? ai?.category_id ?? guesses[0]?.id

  const draft: ParsedTransactionDraft = { ...ai, type, txn_date: local.txn_date ?? ai?.txn_date ?? ctx.today }
  const amount = foreign ? undefined : ai?.amount ?? local.amount
  if (amount !== undefined) draft.amount = amount
  else delete draft.amount
  if (description) draft.description = description
  if (category) draft.category_id = category
  if (local.payment_method) {
    draft.payment_method = local.payment_method
    draft.account = local.account ?? (ai?.payment_method === local.payment_method ? ai.account : undefined)
  }
  return { draft, foreign }
}
