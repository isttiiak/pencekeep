import { useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { X } from 'lucide-react'
import ModalPortal from '@/components/common/ModalPortal'
import { useMergeCategories } from '@/hooks/useCategories'
import { useCategoryIndex } from '@/hooks/useCategoryIndex'
import { useModalA11y } from '@/hooks/useModalA11y'
import { categoryLabel } from '@/lib/categories'
import { scaleIn } from '@/lib/animations'
import type { Category } from '@/types/expense.types'
import './MergeCategoriesModal.css'

interface MergeCategoriesModalProps {
  /** The category whose merge button was pressed: ticked from the start */
  from: Category
  categories: Category[]
  onClose: () => void
}

export default function MergeCategoriesModal({ from, categories, onClose }: MergeCategoriesModalProps) {
  const { mutateAsync: merge, isPending } = useMergeCategories()
  const { index } = useCategoryIndex()
  useModalA11y(onClose)

  const [ticked, setTicked] = useState<Set<string>>(() => new Set([from.id]))
  const [into, setInto] = useState('')

  const choices = useMemo(
    () => categories
      .filter((c) => c.type === from.type && !c.event_id)
      .sort((a, b) => a.main_group.localeCompare(b.main_group) || a.name.localeCompare(b.name)),
    [categories, from.type],
  )
  const target = choices.find((c) => c.id === into)
  const merged = choices.filter((c) => ticked.has(c.id) && c.id !== into)
  const entries = merged.reduce((n, c) => n + (index.uses.get(c.id)?.total ?? 0), 0)

  function toggle(id: string) {
    setTicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function handleMerge() {
    if (!target || merged.length === 0 || isPending) return
    try {
      await merge({ from: merged.map((c) => c.id), into: target })
      onClose()
    } catch { /* useMergeCategories already showed why; keep the choices */ }
  }

  return (
    <ModalPortal>
      <div className="mcm-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <motion.div role="dialog" aria-modal="true" aria-labelledby="mcm-title" className="mcm-panel"
          variants={scaleIn} initial="initial" animate="animate" exit="exit">
          <div className="mcm-header">
            <h2 id="mcm-title" className="mcm-title">Merge categories</h2>
            <button type="button" aria-label="Close" className="mcm-close" onClick={onClose}><X size={18} /></button>
          </div>

          <label className="mcm-label" htmlFor="mcm-into">Keep this category</label>
          <select id="mcm-into" className="mcm-select" value={into} onChange={(e) => setInto(e.target.value)}>
            <option value="">Choose…</option>
            {choices.map((c) => <option key={c.id} value={c.id}>{categoryLabel(c)}</option>)}
          </select>

          <span className="mcm-label" id="mcm-from">Merge these into it</span>
          <div className="mcm-list" role="group" aria-labelledby="mcm-from">
            {choices.filter((c) => c.id !== into).map((c) => {
              const uses = index.uses.get(c.id)?.total ?? 0
              return (
                <label key={c.id} className="mcm-row">
                  <input type="checkbox" checked={ticked.has(c.id)} onChange={() => toggle(c.id)} />
                  <span className="mcm-name">{categoryLabel(c)}</span>
                  <span className="mcm-uses">{uses} {uses === 1 ? 'entry' : 'entries'}</span>
                </label>
              )
            })}
          </div>

          <p className="mcm-note">
            {target && merged.length > 0
              ? `${entries} ${entries === 1 ? 'entry moves' : 'entries move'} to ${categoryLabel(target)}, along with any recurring rules. The merged ${merged.length === 1 ? 'category and its budget are' : 'categories and their budgets are'} removed. This can't be undone.`
              : 'Your entries stay. They only move to the category you keep.'}
          </p>

          <div className="mcm-actions">
            <button type="button" className="mcm-cancel" onClick={onClose}>Cancel</button>
            <button type="button" className="btn-primary mcm-submit" disabled={!target || merged.length === 0 || isPending} onClick={handleMerge}>
              {isPending ? 'Merging…' : target && merged.length > 0 ? `Merge ${merged.length} into ${target.name}` : 'Merge'}
            </button>
          </div>
        </motion.div>
      </div>
    </ModalPortal>
  )
}
