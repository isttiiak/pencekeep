import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { motion } from 'framer-motion'
import { ArrowLeft, Check, Download, ExternalLink, Plus, Save, Trash2 } from 'lucide-react'
import ErrorBanner from '@/components/common/ErrorBanner'
import ExpenseForm from '@/components/expenses/ExpenseForm'
import { useBalance } from '@/hooks/useBalance'
import { useHouseholdHubSummaries } from '@/hooks/useHousehold'
import { usePersons } from '@/hooks/useLedger'
import { useSaveZakatSettings, useZakatSettings } from '@/hooks/useZakat'
import { fadeUp } from '@/lib/animations'
import { CURRENCIES } from '@/lib/constants'
import { currencyLabel, detectSettings } from '@/lib/region'
import { cn, formatCurrency, formatDate, getActiveCurrency, getActiveCurrencySymbol, toISODateString } from '@/lib/utils'
import {
  computeZakat, hijriDate, nextZakatDate, NISAB_WEIGHTS, pencekeepAmounts, PURITIES, readZakatSettings, savedCurrency, WEIGHT_UNITS,
  type Metal, type WeightUnit, type ZakatSettings,
} from '@/lib/zakat'
import { ZAKAT_REFERENCES, type ZakatReference, type ZakatReferenceId } from '@/lib/zakatReferences'
import { useAuthStore } from '@/stores/authStore'
import { useConfirmStore } from '@/stores/confirmStore'
import { useDemoStore } from '@/stores/demoStore'
import './ZakatPage.css'

const trim = (n: number, digits = 4) => String(Number(n.toFixed(digits)))

interface NumberFieldProps {
  label: string
  value: number | null
  onChange: (value: number | null) => void
  /** Shown after the number, such as g or % */
  unit?: string
  hint?: ReactNode
  placeholder?: string
  hideLabel?: boolean
  max?: number
}

function NumberField({ label, value, onChange, unit, hint, placeholder = '0', hideLabel, max = 1e12 }: NumberFieldProps) {
  // What is being typed, such as "0." on the way to 0.5. Otherwise the value is shown
  const [text, setText] = useState<string | null>(null)
  const display = value === null ? '' : trim(value)
  function type(raw: string) {
    const clean = raw.replace(/,/g, '').trim()
    if (!/^\d*\.?\d*$/.test(clean)) return
    setText(clean)
    onChange(clean === '' || clean === '.' ? null : Math.min(Number(clean), max))
  }
  return (
    <label className="zkt-field">
      <span className={hideLabel ? 'sr-only' : 'zkt-label'}>{label}</span>
      <span className="zkt-input-wrap">
        <input className="zkt-input" inputMode="decimal" autoComplete="off" placeholder={placeholder} value={text ?? display}
          onChange={(e) => type(e.target.value)} onBlur={() => setText(null)} />
        {unit && <span className="zkt-unit" aria-hidden="true">{unit}</span>}
      </span>
      {hint && <span className="zkt-hint">{hint}</span>}
    </label>
  )
}

/** Karat, or the percentage that is pure for anything not in the list. */
function PurityField({ label, metal, value, onChange }: { label: string; metal: Metal; value: number; onChange: (karat: number) => void }) {
  const listed = PURITIES[metal].some((p) => p.karat === value)
  const [other, setOther] = useState(!listed)
  return (
    <div className="zkt-field">
      <label className="zkt-field">
        <span className="zkt-label">{label}</span>
        <select className="zkt-select" value={other || !listed ? 'other' : value} onChange={(e) => {
          setOther(e.target.value === 'other')
          if (e.target.value !== 'other') onChange(Number(e.target.value))
        }}>
          {PURITIES[metal].map((p) => <option key={p.karat} value={p.karat}>{p.label}</option>)}
          <option value="other">Other purity</option>
        </select>
      </label>
      {(other || !listed) && (
        <NumberField label={`${label}, percent pure`} hideLabel unit="%" max={100} value={value / 24 * 100}
          onChange={(v) => v && v >= 5 && onChange(v / 100 * 24)} />
      )}
    </div>
  )
}

function Choices<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T | null
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}) {
  return (
    <div className="zkt-choices" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value}
          className={cn('zkt-choice', value === o.value && 'zkt-choice-on')} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Sources({ ids }: { ids: ZakatReferenceId[] }) {
  return (
    <p className="zkt-sources">
      Sources:{' '}
      {ids.map((id, i) => (
        <span key={id}>{i > 0 && ' · '}<a href={`#ref-${id}`}>{ZAKAT_REFERENCES[id].title}</a></span>
      ))}
    </p>
  )
}

function Card({ title, desc, sources, children }: { title: string; desc?: ReactNode; sources?: ZakatReferenceId[]; children: ReactNode }) {
  return (
    <section className="zkt-card">
      <h2 className="zkt-card-title">{title}</h2>
      {desc && <p className="zkt-desc">{desc}</p>}
      {children}
      {sources && <Sources ids={sources} />}
    </section>
  )
}

/** Offers the account's own number while the field is empty. Nothing is added without a tap. */
function CopyIn({ amount, current, currency, label, onUse }: { amount: number; current: number; currency: string; label: string; onUse: (amount: number) => void }) {
  if (amount <= 0 || current > 0) return null
  return (
    <button type="button" className="zkt-btn" onClick={() => onUse(amount)}>
      <Download size={15} /> Use {label} in Pencekeep, {formatCurrency(amount, currency)}
    </button>
  )
}

const GROUPS: ZakatReference['group'][] = ['Quran', 'Hadith', 'Guidance']

export default function ZakatPage() {
  const isDemo = useDemoStore((st) => st.isDemo)
  const signedIn = useAuthStore((st) => !!st.user)
  const isGuest = !signedIn && !isDemo
  const today = toISODateString(new Date())
  const savedQ = useZakatSettings()
  const { summary } = useBalance()
  const { data: persons } = usePersons()
  const { data: households } = useHouseholdHubSummaries()
  const { mutateAsync: save, isPending: saving } = useSaveZakatSettings()
  const confirm = useConfirmStore((s) => s.confirm)

  const [draft, setDraft] = useState<ZakatSettings | null>(null)
  const [payOpen, setPayOpen] = useState(false)
  const [chosenCurrency, setChosenCurrency] = useState<string | null>(null)
  const saved = savedQ.data
  const accountCurrency = isGuest ? null : getActiveCurrency()
  const currency = chosenCurrency ?? savedCurrency(saved?.settings) ?? accountCurrency ?? detectSettings().currency
  const symbol = getActiveCurrencySymbol(currency)
  const money = (amount: number) => formatCurrency(amount, currency)
  // Amounts typed in one currency mean nothing in another, so they are read again for this one
  const s = useMemo(() => readZakatSettings(draft ?? saved?.settings, currency), [draft, saved, currency])

  const r = useMemo(() => computeZakat(s), [s])
  const mine = useMemo(
    () => pencekeepAmounts({ balance: summary?.balance ?? null, persons, households, currency, today }),
    [summary?.balance, persons, households, currency, today],
  )
  // The account's amounts are in its own currency, and never converted
  const inAccountCurrency = currency === accountCurrency
  const copyIn = (amount: number, current: number, label: string, onUse: (amount: number) => void) =>
    inAccountCurrency && <CopyIn amount={amount} current={current} currency={currency} label={label} onUse={onUse} />

  useEffect(() => {
    const before = document.title
    document.title = 'Zakat calculator | Pencekeep'
    return () => { document.title = before }
  }, [])

  const set = (patch: Partial<ZakatSettings>) => setDraft({ ...s, ...patch })
  const unit = WEIGHT_UNITS[s.unit]
  // Weights and prices are kept per gram, and shown in the unit the user picked
  const toUnit = (price: number | null) => (price === null ? null : price * unit.grams)
  const perGram = (price: number | null) => (price === null ? null : price / unit.grams)
  async function saveNow() {
    try {
      await save(s)
      setDraft(null)
    } catch { /* useSaveZakatSettings shows the error */ }
  }

  async function deleteSaved() {
    const ok = await confirm({
      title: 'Delete your saved Zakat settings?',
      description: 'The prices, weights and choices on this page go back to how they started. Your entries stay as they are.',
      confirmLabel: 'Delete',
    })
    if (!ok) return
    try {
      await save(null)
      setDraft(null)
      setChosenCurrency(null)
    } catch { /* useSaveZakatSettings shows the error */ }
  }

  const needed = s.basis === 'amount' ? 'the minimum amount' : `today's ${s.basis} price`
  // The one the minimum needs is already asked for
  const otherPrices = r.missingPrices.filter((m) => r.nisab !== null || m !== s.basis)
  const todo = [
    r.nisab === null && `Enter ${needed} below.`,
    otherPrices.length > 0 && `Enter the ${otherPrices.join(' and ')} price, so what you own can be counted.`,
    r.assets.length === 0 && r.missingPrices.length === 0 && 'Enter what you have.',
  ].filter((t): t is string => typeof t === 'string')
  const oldPrice = s.priceDate !== null && s.priceDate !== today && s.basis !== 'amount'
  const nextDate = s.zakatDate ? nextZakatDate(s.zakatDate, s.year, today) : null

  const saveButton = saved?.canSave ? (
    <button type="button" className="btn-ghost zkt-action" disabled={!draft || saving} onClick={saveNow}>
      {draft || saving ? <Save size={15} /> : <Check size={15} />} {saving ? 'Saving…' : draft ? 'Save my settings' : saved.settings ? 'Saved' : 'Nothing to save yet'}
    </button>
  ) : null

  return (
    <motion.div variants={fadeUp} initial="initial" animate="animate" className="zkt-page">
      {!isGuest && <Link to="/balance" className="zkt-back"><ArrowLeft size={15} /> Balance</Link>}
      <h1 className="page-title">Zakat calculator</h1>
      <p className="page-subtitle zkt-subtitle">
        An estimate for your savings. Every value can be changed to fit your country and the scholars you follow.
      </p>

      {savedQ.isError && <ErrorBanner onRetry={() => void savedQ.refetch()} />}
      {savedQ.isLoading && <div className="zkt-skeleton" role="status" aria-label="Loading your Zakat" />}

      {!savedQ.isLoading && !savedQ.isError && (
        <>
          <section className="zkt-card">
            <label className="zkt-field">
              <span className="zkt-label">Your country and currency</span>
              <select className="zkt-select" value={currency} onChange={(e) => {
                setDraft(readZakatSettings(s, e.target.value))
                setChosenCurrency(e.target.value)
              }}>
                {Array.from(new Set([currency, ...CURRENCIES])).map((c) => <option key={c} value={c}>{currencyLabel(c)}</option>)}
              </select>
              <span className="zkt-hint">
                Changing this clears the prices and amounts below, because they are not converted.{!isGuest && ' Your account keeps its own currency.'}
              </span>
            </label>
            <p className="zkt-desc">
              Enter everything you have, wherever you keep it.{!isGuest && ' Nothing from Pencekeep is counted unless you choose to copy it in.'}
            </p>
          </section>
          <section className="zkt-card zkt-result" aria-live="polite">
            <p className="zkt-label">{s.paid > 0 && r.isDue ? 'Zakat left to pay' : 'Your Zakat'}</p>
            <p className="zkt-result-value">
              {r.isDue === null || r.assets.length === 0 ? '–' : money(r.left)}
            </p>
            {todo.length > 0 ? (
              <div className="zkt-todo">
                <strong>Not finished yet</strong>
                <ul>{todo.map((t) => <li key={t}>{t}</li>)}</ul>
              </div>
            ) : (
              <p className="zkt-desc">
                {r.isDue
                  ? <>Your {money(r.net)} is above the minimum of {money(r.nisab ?? 0)}. It is due if a {s.year === 'lunar' ? 'lunar ' : ''}year has passed since you first reached the minimum.</>
                  : <>Your {money(r.net)} is below the minimum of {money(r.nisab ?? 0)}, so none is due.</>}
              </p>
            )}
            {r.goldOnly && s.basis === 'silver' && (
              <p className="zkt-note">Gold is all you have here. For that, the National Zakat Foundation and the Center for Zakat Management use the gold minimum.</p>
            )}
            {(r.assets.length > 0 || r.deductions.length > 0) && (
              <dl className="zkt-sum">
                {r.assets.map((l, i) => <div key={i}><dt>{l.label}</dt><dd>{money(l.amount)}</dd></div>)}
                {r.deductions.map((l, i) => <div key={i}><dt>{l.label}</dt><dd>−{money(l.amount)}</dd></div>)}
                <div className="zkt-sum-total"><dt>Counts for Zakat</dt><dd>{money(r.net)}</dd></div>
                {r.isDue && <div><dt>{trim(r.rate)}% of that</dt><dd>{money(r.zakat)}</dd></div>}
                {r.isDue && s.paid > 0 && <div><dt>Already paid</dt><dd>−{money(s.paid)}</dd></div>}
              </dl>
            )}
            <div className="zkt-actions">
              {r.left > 0 && inAccountCurrency && (
                <button type="button" className="btn-primary zkt-action" onClick={() => setPayOpen(true)}><Plus size={15} /> Record a payment</button>
              )}
              {saveButton}
            </div>
            <p className="zkt-note">
              This is a guide, not a religious ruling. Scholars differ on some points, so check with one you trust.
            </p>
          </section>

          <Card title="Minimum amount (nisab)"
            desc="Zakat is due once you have at least this much. Silver gives a lower minimum, so more people pay."
            sources={['bukhari1447', 'abudawud1573', 'nzfNisab', 'czmPersonal']}>
            <Choices label="Minimum based on" value={s.basis} onChange={(basis) => set({ basis })}
              options={[{ value: 'silver', label: 'Silver' }, { value: 'gold', label: 'Gold' }, { value: 'amount', label: 'My own amount' }]} />
            {s.basis === 'amount' ? (
              <NumberField label="Minimum amount" unit={symbol} value={s.nisabAmount} onChange={(nisabAmount) => set({ nisabAmount })}
                hint="For example, the amount announced in your country." />
            ) : (
              <>
                <NumberField label={`Weight of ${s.basis}`} unit="grams" value={s.basis === 'silver' ? s.silverGrams : s.goldGrams}
                  onChange={(v) => v && set(s.basis === 'silver' ? { silverGrams: v } : { goldGrams: v })} />
                <div className="zkt-choices" role="group" aria-label="Common weights">
                  {NISAB_WEIGHTS.map((w) => {
                    const grams = s.basis === 'silver' ? w.silver : w.gold
                    const on = (s.basis === 'silver' ? s.silverGrams : s.goldGrams) === grams
                    return (
                      <button key={grams} type="button" aria-pressed={on} className={cn('zkt-choice', on && 'zkt-choice-on')}
                        onClick={() => set(s.basis === 'silver' ? { silverGrams: grams } : { goldGrams: grams })}>
                        {grams} g
                      </button>
                    )
                  })}
                </div>
                <p className="zkt-hint">Scholars work out the old weights slightly differently. 612.36 g is 52.5 bhori of silver, and 87.48 g is 7.5 bhori of gold.</p>
              </>
            )}
            {r.nisab !== null && <p className="zkt-desc">Your minimum: <strong>{money(r.nisab)}</strong></p>}
          </Card>

          <Card title="Gold and silver prices" desc="Use today's price where you live. A jeweller or your country's jewellers' association can tell you. Pick the purity the price is quoted for. In Bangladesh that is usually 22 karat.">
            <label className="zkt-field">
              <span className="zkt-label">Weigh in</span>
              <select className="zkt-select" value={s.unit} onChange={(e) => set({ unit: e.target.value as WeightUnit })}>
                {Object.entries(WEIGHT_UNITS).map(([id, u]) => <option key={id} value={id}>{u.plural}</option>)}
              </select>
            </label>
            <div className="zkt-grid">
              <NumberField key={`silver-per-${s.unit}`} label={`Silver, per ${unit.label}`} unit={symbol} value={toUnit(s.silverPrice)}
                onChange={(v) => set({ silverPrice: perGram(v), priceDate: today })} />
              <PurityField key={`silver-${currency}`} label="Silver price is for" metal="silver" value={s.silverPriceKarat} onChange={(silverPriceKarat) => set({ silverPriceKarat })} />
              <NumberField key={`gold-per-${s.unit}`} label={`Gold, per ${unit.label}`} unit={symbol} value={toUnit(s.goldPrice)}
                onChange={(v) => set({ goldPrice: perGram(v), priceDate: today })} />
              <PurityField key={`gold-${currency}`} label="Gold price is for" metal="gold" value={s.goldPriceKarat} onChange={(goldPriceKarat) => set({ goldPriceKarat })} />
            </div>
            <p className="zkt-hint">The minimum is a weight of pure metal, so prices are converted to pure first.</p>
            {oldPrice && <p className="zkt-note">These prices are from {formatDate(s.priceDate!)}. Check them before you pay.</p>}
          </Card>

          <Card title="Cash and savings" desc="Money set aside for a goal counts, because it is still yours." sources={['q934', 'czmCalculator']}>
            <NumberField label="Cash, bank and wallets" unit={symbol} value={s.cash || null} onChange={(v) => set({ cash: v ?? 0 })}
              hint="All of it together, at home and in every bank and wallet." />
            {copyIn(mine.cash, s.cash, 'your balance', (cash) => set({ cash }))}
              <NumberField label="Other savings" unit={symbol} value={s.otherAssets || null} onChange={(v) => set({ otherAssets: v ?? 0 })}
                hint="Such as a provident fund you can take out, without interest." />
          </Card>

          <Card title="Gold and silver you own" sources={['abudawud1563', 'askimamJewellery', 'czmPersonal']}>
            {s.gold.map((g, i) => {
              const change = (patch: Partial<typeof g>) => set({ gold: s.gold.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
              return (
                <div key={i} className="zkt-gold">
                  <NumberField key={`gold-in-${s.unit}`} label={`Gold, in ${unit.plural}`} value={g.grams ? g.grams / unit.grams : null} onChange={(v) => change({ grams: (v ?? 0) * unit.grams })} />
                  <PurityField label="Gold purity" metal="gold" value={g.karat} onChange={(karat) => change({ karat })} />
                  <label className="zkt-check"><input type="checkbox" checked={g.worn} onChange={(e) => change({ worn: e.target.checked })} /> Jewellery that is worn</label>
                  <button type="button" className="zkt-btn" aria-label={`Remove gold ${i + 1}`} onClick={() => set({ gold: s.gold.filter((_, j) => j !== i) })}><Trash2 size={15} /> Remove</button>
                </div>
              )
            })}
            {s.silver.map((g, i) => {
              const change = (patch: Partial<typeof g>) => set({ silver: s.silver.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
              return (
                <div key={i} className="zkt-gold">
                  <NumberField key={`silver-in${s.unit}`} label={`Silver, in ${unit.plural}`} value={g.grams ? g.grams / unit.grams : null} onChange={(v) => change({ grams: (v ?? 0) * unit.grams })} />
                  <PurityField label="Silver purity" metal="silver" value={g.karat} onChange={(karat) => change({ karat })} />
                  <button type="button" className="zkt-btn zkt-gold-end" aria-label={`Remove silver ${i + 1}`} onClick={() => set({ silver: s.silver.filter((_, j) => j !== i) })}><Trash2 size={15} /> Remove</button>
                </div>
              )
            })}
            <div className="zkt-actions">
              <button type="button" className="zkt-btn" onClick={() => set({ gold: [...s.gold, { karat: 22, grams: 0, worn: true }] })}><Plus size={15} /> Add gold</button>
              <button type="button" className="zkt-btn" onClick={() => set({ silver: [...s.silver, { karat: s.silverPriceKarat, grams: 0 }] })}><Plus size={15} /> Add silver</button>
            </div>
            <label className="zkt-check">
              <input type="checkbox" checked={s.countWorn} onChange={(e) => set({ countWorn: e.target.checked })} />
              <span>Count gold jewellery that is worn
                <span className="zkt-hint">The Hanafi school counts it. The other three generally don&apos;t, if it is permitted and not excessive.</span>
              </span>
            </label>
          </Card>

          <Card title="Money owed to you" desc="Count what you expect to get back. Leave out a loan you doubt will be repaid." sources={['sgLent', 'czmCalculator', 'q2280']}>
            <NumberField label="Loans you expect to get back" unit={symbol} value={s.otherLent || null} onChange={(v) => set({ otherLent: v ?? 0 })} />
            {copyIn(mine.lent, s.otherLent, 'what people owe you', (otherLent) => set({ otherLent }))}
          </Card>

          <Card title="Investments" desc="What counts depends on why you hold it." sources={['nzfFunds', 'nzfProperty', 'sgInvest', 'czmCalculator']}>
            <div className="zkt-grid">
              <NumberField label="Counts in full" unit={symbol} value={s.otherInvestments || null} onChange={(v) => set({ otherInvestments: v ?? 0 })}
                hint="Deposits, bonds, and anything you hold to sell, such as land or shares." />
              <NumberField label="Held long term" unit={symbol} value={s.otherLongTerm || null} onChange={(v) => set({ otherLongTerm: v ?? 0 })}
                hint={`Shares and funds kept for their dividends. ${trim(s.longTermShare)}% of this counts.`} />
            </div>
            <p className="zkt-hint">
              Leave out property you rent out, because the rent you saved is already in your cash, and leave out interest. For your share of a
              business, count your part of its cash, stock and money owed to it. Farming and crypto need a scholar&apos;s advice, because this
              page has no source for them.
            </p>
            <NumberField label="Share that counts for long term" unit="%" max={100} value={s.longTermShare} onChange={(v) => set({ longTermShare: v ?? 0 })}
              hint="25% is the National Zakat Foundation's estimate for funds held for dividends." />
          </Card>

          <Card title="Business" sources={['abudawud1562', 'q2267', 'sgInvest']}>
            <NumberField label="Cash, goods to sell and money customers owe" unit={symbol} value={s.business || null} onChange={(v) => set({ business: v ?? 0 })}
              hint="Leave out buildings, machines and furniture, and anything already counted above." />
          </Card>

          <Card title="What you owe" desc="Take off what is due now, and up to a year of payments on long loans. Never interest." sources={['nzfDebts', 'sgDebts', 'czmCalculator']}>
            <NumberField label="Money you owe people, due within a year" unit={symbol} value={s.otherDebts || null} onChange={(v) => set({ otherDebts: v ?? 0 })} />
            {copyIn(mine.debts, s.otherDebts, 'what you owe people', (otherDebts) => set({ otherDebts }))}
            <div className="zkt-grid">
              <NumberField label="Bills due now" unit={symbol} value={s.bills || null} onChange={(v) => set({ bills: v ?? 0 })} hint="Such as rent, tax and utilities." />
              <NumberField label="Loan payments in the next 12 months" unit={symbol} value={s.instalments || null} onChange={(v) => set({ instalments: v ?? 0 })}
                hint="Bank loans and mortgages, without interest." />
            </div>
          </Card>

          <Card title="Anything else" desc="Add your own lines for what doesn't fit above. Ask a scholar if you aren't sure whether something counts.">
            {s.extra.map((e, i) => {
              const change = (patch: Partial<typeof e>) => set({ extra: s.extra.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
              return (
                <div key={i} className="zkt-gold">
                  <label className="zkt-field">
                    <span className="zkt-label">Name</span>
                    <input className="zkt-input" maxLength={60} value={e.name} placeholder="Such as a savings group" onChange={(ev) => change({ name: ev.target.value })} />
                  </label>
                  <NumberField label="Amount" unit={symbol} value={e.amount || null} onChange={(v) => change({ amount: v ?? 0 })} />
                  <Choices label={`Line ${i + 1}`} value={e.takeOff ? 'off' : 'add'} onChange={(v) => change({ takeOff: v === 'off' })}
                    options={[{ value: 'add', label: 'Add' }, { value: 'off', label: 'Take off' }]} />
                  <button type="button" className="zkt-btn" aria-label={`Remove line ${i + 1}`} onClick={() => set({ extra: s.extra.filter((_, j) => j !== i) })}><Trash2 size={15} /> Remove</button>
                </div>
              )
            })}
            {s.extra.length < 50 && (
              <button type="button" className="zkt-btn" onClick={() => set({ extra: [...s.extra, { name: '', amount: 0, takeOff: false }] })}><Plus size={15} /> Add a line</button>
            )}
          </Card>

          <Card title="Year and rate" sources={['bukhari1454', 'ibnmajah1792', 'nzfSolar', 'czmCalculator']}>
            <Choices label="Type of year" value={s.year} onChange={(year) => set({ year })}
              options={[{ value: 'lunar', label: 'Lunar year' }, { value: 'solar', label: 'Calendar year' }]} />
            <NumberField label="Rate" unit="%" max={100} value={s.year === 'lunar' ? s.lunarRate : s.solarRate}
              onChange={(v) => set(s.year === 'lunar' ? { lunarRate: v ?? 0 } : { solarRate: v ?? 0 })}
              hint={s.year === 'lunar' ? 'The usual rate is 2.5%.' : 'Usually 2.577%, because a calendar year is about 11 days longer. Some use 2.58%.'} />
            <label className="zkt-field">
              <span className="zkt-label">Your Zakat date</span>
              <input type="date" className="zkt-input" value={s.zakatDate ?? ''} onChange={(e) => set({ zakatDate: e.target.value || null })} />
              <span className="zkt-hint">
                {nextDate
                  ? <>Next: {formatDate(nextDate)} ({hijriDate(nextDate)}). Moon sighting can change this by a day or two.</>
                  : 'The day you first had the minimum, or the day you pay each year.'}
              </span>
            </label>
            <NumberField label="Already paid for this year" unit={symbol} value={s.paid || null} onChange={(v) => set({ paid: v ?? 0 })}
              hint="Count your cash as it was on your Zakat date, before you paid this." />
          </Card>

          <div className="zkt-actions">
            {saveButton}
            {!!saved?.settings && (
              <button type="button" className="zkt-btn" disabled={saving} onClick={deleteSaved}><Trash2 size={15} /> Delete saved settings</button>
            )}
          </div>
          <p className="zkt-note zkt-save-note">
            {isGuest
              ? 'Your numbers stay in this browser and are never sent to us. Pressing Save keeps them here for next time, so skip it on a shared device.'
              : saved?.canSave ? 'Nothing here is saved until you press Save. Only you can see it, and it is never sent to the AI.'
              : 'Saving is not available yet. It needs a database update (migration 052).'}
          </p>

          <section className="zkt-card" aria-labelledby="zkt-refs">
            <h2 id="zkt-refs" className="zkt-card-title">Who can receive Zakat</h2>
            <p className="zkt-desc">
              The Quran names eight groups: the poor, the needy, those who collect and manage Zakat, those whose hearts are to be won over, freeing people
              from slavery, people in debt, the way of Allah, and travellers in need.
            </p>
            <Sources ids={['q960', 'bukhari1395']} />
          </section>

          <section className="zkt-card">
            <h2 className="zkt-card-title">References</h2>
            <p className="zkt-desc">The notes are short summaries in our own words. Open the link to read the source itself.</p>
            {GROUPS.map((group) => (
              <div key={group}>
                <h3 className="zkt-ref-group">{group === 'Guidance' ? 'Scholars and Zakat organisations' : group}</h3>
                <ul className="zkt-refs">
                  {Object.entries(ZAKAT_REFERENCES).filter(([, ref]) => ref.group === group).map(([id, ref]) => (
                    <li key={id} id={`ref-${id}`}>
                      <a href={ref.url} target="_blank" rel="noopener noreferrer">{ref.title} <ExternalLink size={12} aria-hidden="true" /></a>
                      <span>{ref.note}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        </>
      )}

      {payOpen && <ExpenseForm prefill={{ amount: r.left, description: 'Zakat' }} onClose={() => setPayOpen(false)} />}
    </motion.div>
  )
}
