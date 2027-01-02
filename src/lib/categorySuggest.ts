import { matchKeywords, noteTokens, sameWord } from '@/lib/categoryKeywords'
import { addDaysISO } from '@/lib/utils'
import type { Category, Transaction } from '@/types/expense.types'

type HistoryTxn = Pick<Transaction, 'type' | 'category_id' | 'description'> & Partial<Pick<Transaction, 'txn_date'>>
type SuggestCategory = Pick<Category, 'id' | 'name' | 'type'> & { main_group?: string }

// Category → how many past entries used it
type Tally = Map<string, number>

export interface CategoryIndex {
  phrases: Map<string, Tally>
  words: Map<string, Tally>
  // Two words in a row, as "house rent" can mean something else than "house"
  pairs: Map<string, Tally>
  // How often each category was used, in all and in the last three months
  uses: Map<string, { total: number; recent: number }>
}

export interface CategoryGuess {
  id: string
  // The user filed this exact description here before, so nothing should overrule it
  certain: boolean
}

// Words that say nothing about the category
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'to', 'at', 'in', 'on', 'of', 'my', 'a', 'an', 'some', 'new', 'via', 'by',
  'paid', 'pay', 'payment', 'bill', 'buy', 'bought', 'cost', 'spent', 'gave', 'other', 'others', 'misc',
  'today', 'yesterday', 'ajke', 'kalke', 'gotokal', 'tk', 'taka', 'bdt',
  'er', 'te', 'ke', 'theke', 'jonno', 'diye', 'dilam', 'kinlam', 'korlam',
])
// "Phone Bill" is only named when "bill" is there too, not by "new phone"
const NAME_STOP_WORDS = new Set([...STOP_WORDS].filter((w) => w !== 'bill' && w !== 'payment').concat('general'))

// What follows is a place or a person, which says less than what was bought
const BEFORE_A_PLACE = new Set(['to', 'at', 'from', 'in', 'near', 'for', 'with'])

const MIN_WORD_ENTRIES = 2
const MIN_SHARE = 0.6
const PLACE_VOTE = 0.5
const KEYWORD_VOTE = 1.1
const PHRASE_VOTE = 1.5

const tellsSomething = (w: string) => w.length >= 2 && !/^\p{N}+$/u.test(w) && !STOP_WORDS.has(w)

export function descriptionWords(text: string): string[] {
  return [...new Set(noteTokens(text).filter(tellsSomething))]
}

function phraseKey(type: string, text: string): string {
  return `${type}|${noteTokens(text).join(' ')}`
}

const pairsOf = (tokens: string[]) => tokens.slice(1).map((w, i) => `${tokens[i]} ${w}`)

function add(map: Map<string, Tally>, key: string, categoryId: string) {
  let tally = map.get(key)
  if (!tally) map.set(key, (tally = new Map()))
  tally.set(categoryId, (tally.get(categoryId) ?? 0) + 1)
}

export function buildCategoryIndex(history: HistoryTxn[]): CategoryIndex {
  const index: CategoryIndex = { phrases: new Map(), words: new Map(), pairs: new Map(), uses: new Map() }
  const latest = history.reduce((max, t) => (t.txn_date && t.txn_date > max ? t.txn_date : max), '')
  const recentFrom = latest && addDaysISO(latest, -90)
  for (const t of history) {
    if (!t.category_id) continue
    const used = index.uses.get(t.category_id) ?? { total: 0, recent: 0 }
    used.total++
    if (t.txn_date && t.txn_date > recentFrom) used.recent++
    index.uses.set(t.category_id, used)
    if (!t.description?.trim()) continue
    add(index.phrases, phraseKey(t.type, t.description), t.category_id)
    for (const w of descriptionWords(t.description)) add(index.words, `${t.type}|${w}`, t.category_id)
    for (const p of new Set(pairsOf(noteTokens(t.description)))) add(index.pairs, `${t.type}|${p}`, t.category_id)
  }
  return index
}

/** Most used first: recent use counts before old use. Unused ones keep their order. */
export function byUse<T extends { id: string }>(categories: T[], index: CategoryIndex): T[] {
  const of = (c: T) => index.uses.get(c.id) ?? { total: 0, recent: 0 }
  return [...categories].sort((a, b) => of(b).recent - of(a).recent || of(b).total - of(a).total)
}

// How often a tally used categories the user still has
function entriesIn(tally: Tally | undefined, allowed: Set<string>): number {
  let total = 0
  for (const [id, count] of tally ?? []) if (allowed.has(id)) total += count
  return total
}

// The clear favourite in a tally, or null when past entries disagree
function favourite(tally: Tally | undefined, allowed: Set<string>, minEntries: number) {
  if (!tally) return null
  let total = 0
  let best: string | null = null
  let bestCount = 0
  for (const [id, count] of tally) {
    total += count
    if (allowed.has(id) && count > bestCount) { best = id; bestCount = count }
  }
  if (!best || total < minEntries || bestCount / total < MIN_SHARE) return null
  return { id: best, share: bestCount / total }
}

// Best guess on the device. In order: the same description in past entries,
// the words in them, a category named in the text, then what the words
// usually mean. Returns null rather than a weak guess.
export function guessCategory(
  description: string,
  type: 'Expense' | 'Income',
  categories: SuggestCategory[],
  index: CategoryIndex,
): CategoryGuess | null {
  if (description.trim().length < 2) return null
  // When two categories share a name, the one in use is meant
  const usable = byUse(categories.filter((c) => c.type === type), index)
  const allowed = new Set(usable.map((c) => c.id))

  const phrase = index.phrases.get(phraseKey(type, description))
  const samePhrase = favourite(phrase, allowed, 1)
  if (samePhrase) return { id: samePhrase.id, certain: true }
  // The user files this both ways, so a general guess knows no better
  if (entriesIn(phrase, allowed) >= 2) return null

  const tokens = noteTokens(description)
  const keyword = matchKeywords(description, type, usable)
  const inKeyword = (i: number) => keyword !== null && i >= keyword.at && i < keyword.at + keyword.length
  const isPhrase = keyword !== null && keyword.length > 1
  // The user's own habit for a word or phrase beats its usual meaning
  const habits = (isPhrase ? pairsOf(tokens.filter((_, i) => inKeyword(i))) : tokens.filter((_, i) => inKeyword(i)))
    .map((w) => (isPhrase ? index.pairs : index.words).get(`${type}|${w}`))
  const keywordIsNews = keyword !== null && !habits.every((t) => entriesIn(t, allowed) >= MIN_WORD_ENTRIES)

  const votes = new Map<string, number>()
  const vote = (tally: Tally | undefined, weight: number) => {
    const fav = favourite(tally, allowed, MIN_WORD_ENTRIES)
    if (fav) votes.set(fav.id, (votes.get(fav.id) ?? 0) + fav.share * weight)
  }
  if (isPhrase && !keywordIsNews) for (const t of habits) vote(t, PHRASE_VOTE)
  const seen = new Set<string>()
  tokens.forEach((w, i) => {
    // The words of a phrase say nothing on their own: "pathao food" is no ride
    if (seen.has(w) || !tellsSomething(w) || (isPhrase && inKeyword(i))) return
    seen.add(w)
    vote(index.words.get(`${type}|${w}`), BEFORE_A_PLACE.has(tokens[i - 1]) ? PLACE_VOTE : 1)
  })
  if (votes.size > 0) {
    if (keywordIsNews) votes.set(keyword.id, (votes.get(keyword.id) ?? 0) + KEYWORD_VOTE)
    const ranked = [...votes].sort((a, b) => b[1] - a[1])
    return ranked.length === 1 || ranked[0][1] > ranked[1][1] ? { id: ranked[0][0], certain: false } : null
  }

  if (keyword?.strong && keywordIsNews) return { id: keyword.id, certain: false }
  const named = usable.filter((c) => {
    const nameWords = noteTokens(c.name).filter((w) => w.length >= 2 && !NAME_STOP_WORDS.has(w))
    return nameWords.length > 0 && nameWords.every((w) => tokens.some((t) => sameWord(t, w)))
  })
  const oneName = new Set(named.map((c) => c.name.trim().toLowerCase())).size === 1
  if (oneName) return { id: named[0].id, certain: false }
  return keyword && keywordIsNews ? { id: keyword.id, certain: false } : null
}

export function suggestCategory(
  description: string,
  type: 'Expense' | 'Income',
  categories: SuggestCategory[],
  index: CategoryIndex,
): string | null {
  return guessCategory(description, type, categories, index)?.id ?? null
}
