import { useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { supabase } from '@/lib/supabase'
import { CURRENCIES } from '@/lib/constants'
import { followCurrency } from '@/lib/paymentMethodPrefs'
import { PAYMENT_PRESETS, presetForCurrency } from '@/lib/region'
import { formatCurrency } from '@/lib/utils'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'
import type { UserProfile } from '@/types/database.types'
import './CurrencyCard.css'

function currencyLabel(code: string): string {
  const country = PAYMENT_PRESETS.find((p) => p.currency === code)?.country
  if (country) return `${country} (${code})`
  const name = new Intl.DisplayNames(['en'], { type: 'currency' }).of(code)
  return name && name !== code ? `${name} (${code})` : code
}

/** The account's currency, which also decides which payment options it starts with. */
export default function CurrencyCard() {
  const profile = useAuthStore((s) => s.profile)
  const setProfile = useAuthStore((s) => s.setProfile)
  const isDemo = useDemoStore((s) => s.isDemo)
  const addToast = useUIStore((s) => s.addToast)
  const current = profile?.currency ?? 'BDT'
  const [chosen, setChosen] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const next = chosen && chosen !== current ? chosen : null

  async function save() {
    if (!next || !profile || isDemo || saving) return
    setSaving(true)
    try {
      const { data, error } = await supabase.from('profiles').update({ currency: next }).eq('id', profile.id).select().single()
      if (error) throw error
      setProfile(data as UserProfile)
      followCurrency()
      setChosen(null)
      addToast({ type: 'success', message: `Your currency is now ${next}` })
    } catch {
      addToast({ type: 'error', message: 'Your currency could not be changed. Check your connection and try again.' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="curc-card" aria-labelledby="curc-title">
      <div className="curc-row">
        <div className="curc-text">
          <h2 id="curc-title" className="curc-title">Country and currency</h2>
          <p className="curc-desc">{isDemo ? 'Sign up to choose your own.' : 'Used for every amount and for your payment options.'}</p>
        </div>
        <select className="curc-select" aria-label="Currency" value={chosen ?? current} disabled={isDemo || !profile || saving}
          onChange={(e) => setChosen(e.target.value)}>
          {Array.from(new Set([current, ...CURRENCIES])).map((c) => <option key={c} value={c}>{currencyLabel(c)}</option>)}
        </select>
      </div>
      <AnimatePresence initial={false}>
        {next && (
          <motion.div className="curc-change" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <ul className="curc-list">
              <li><strong>Amounts are not converted.</strong> {formatCurrency(500, current)} becomes {formatCurrency(500, next)}, in past entries too.</li>
              <li>Your payment options change to the list for {presetForCurrency(next).country}. Ones you added yourself stay.</li>
              <li>Past entries keep how they were paid. Your categories and households stay as they are.</li>
            </ul>
            <div className="curc-actions">
              <button type="button" className="btn-ghost" disabled={saving} onClick={() => setChosen(null)}>Cancel</button>
              <button type="button" className="btn-primary" disabled={saving} onClick={save}>{saving ? 'Saving…' : `Change to ${next}`}</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}
