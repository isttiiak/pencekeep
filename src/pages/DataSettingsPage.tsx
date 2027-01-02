import { useState, useMemo } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { motion, AnimatePresence } from 'framer-motion'
import {
  ArrowLeft, ArrowDown, ArrowUp, Plus, Edit2, Check, X, Trash2, ChevronDown, ChevronRight, Eye, EyeOff, Merge, RotateCcw,
  type LucideIcon,
} from 'lucide-react'
import {
  useCategories, useCreateCategory, useUpdateCategory,
  useDeleteCategory, useRenameMainGroup, useDeleteMainGroup,
} from '@/hooks/useCategories'
import { categoryLabel, existingGroupName, findSameCategory, missingCategories } from '@/lib/categories'
import { useUIStore } from '@/stores/uiStore'
import { useAuthStore } from '@/stores/authStore'
import { useConfirmStore } from '@/stores/confirmStore'
import {
  addCountryOptions, addPaymentOption, hidePaymentOption, isDefaultOption, rememberPaymentLists, removePaymentOption,
  renamePaymentOption, restoreDefaultOptions, setPaymentOptions, showPaymentOption, usePaymentSettings, type PaymentOptionKind,
} from '@/lib/paymentMethodPrefs'
import { supabase } from '@/lib/supabase'
import ErrorBanner from '@/components/common/ErrorBanner'
import SelectDropdown from '@/components/common/SelectDropdown'
import { fadeUp } from '@/lib/animations'
import { DemoBlockedError } from '@/hooks/useDemoGuard'
import { ALL_PRESETS, presetForCurrency, formatPaymentMethod, WALLET_PREFIX } from '@/lib/region'
import { cn, getActiveCurrency } from '@/lib/utils'
import { useIsExpensesOnly } from '@/hooks/useTrackingMode'
import type { Category } from '@/types/expense.types'
import CurrencyCard from '@/components/common/CurrencyCard'
import MergeCategoriesModal from '@/components/expenses/MergeCategoriesModal'
import './DataSettingsPage.css'

type DSTab = 'categories' | 'methods'
type TypeFilter = 'All' | 'Expense' | 'Income'

interface RowButtonProps {
  icon: LucideIcon
  text: string
  label: string // also names the row, for screen readers
  onClick: () => void
  tone?: 'ok' | 'del'
  disabled?: boolean
}

function RowButton({ icon: Icon, text, label, onClick, tone, disabled }: RowButtonProps) {
  return (
    <button type="button" className={cn('dsc-btn', tone && `dsc-btn-${tone}`)} aria-label={label} disabled={disabled} onClick={onClick}>
      <Icon size={16} aria-hidden="true" /> {text}
    </button>
  )
}

// ── Categories tab — unified tree view ───────────────────────────────────────
function CategoriesTab({ categories }: { categories: Category[] }) {
  const isExpensesOnly = useIsExpensesOnly()
  const { mutateAsync: updateCat }  = useUpdateCategory()
  const { mutateAsync: deleteCat }  = useDeleteCategory()
  const { mutateAsync: createCat }  = useCreateCategory()
  const { mutateAsync: renameGroup }= useRenameMainGroup()
  const { mutateAsync: deleteGroup }= useDeleteMainGroup()
  const confirm = useConfirmStore((s) => s.confirm)
  const addToast = useUIStore((s) => s.addToast)

  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [editingGroupName, setEditingGroupName] = useState<{ old: string; val: string } | null>(null)
  const [editingSubcat, setEditingSubcat] = useState<{ id: string; name: string; group: string } | null>(null)
  const [addingSubTo, setAddingSubTo] = useState<string | null>(null)
  const [newSubName, setNewSubName] = useState('')
  const [addingGroup, setAddingGroup] = useState(false)
  const [newGroupName, setNewGroupName] = useState('')
  const [newGroupType, setNewGroupType] = useState<'Expense' | 'Income'>('Expense')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('All')

  const [merging, setMerging] = useState<Category | null>(null)
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [addingSuggestion, setAddingSuggestion] = useState<string | null>(null)
  const suggestions = missingCategories(categories, !isExpensesOnly, getActiveCurrency())

  const grouped = useMemo(() => {
    const map: Record<string, Category[]> = {}
    for (const c of categories) {
      if (!map[c.main_group]) map[c.main_group] = []
      map[c.main_group].push(c)
    }
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b))
  }, [categories])

  const visibleGrouped = useMemo(() => {
    if (typeFilter === 'All') return grouped
    return grouped.filter(([, cats]) => cats[0]?.type === typeFilter)
  }, [grouped, typeFilter])

  function toggleExpand(group: string) {
    setExpanded((prev) => {
      const n = new Set(prev)
      if (n.has(group)) n.delete(group)
      else n.add(group)
      return n
    })
  }

  async function saveGroupRename() {
    if (!editingGroupName) return
    const name = editingGroupName.val.trim()
    try {
      if (name && name !== editingGroupName.old) await renameGroup({ oldName: editingGroupName.old, newName: name })
      setEditingGroupName(null)
    } catch (err) {
      if (err instanceof DemoBlockedError) setEditingGroupName(null)
    }
  }

  async function handleDeleteGroup(group: string, count: number) {
    const ok = await confirm({ title: `Delete "${group}"?`, description: `All ${count} sub-categories will be permanently deleted.`, itemName: group })
    if (!ok) return
    try {
      await deleteGroup(group)
    } catch { /* DemoBlockedError already toasted; nothing else to undo here */ }
  }

  function rejectSame(name: string, group: string, exceptId?: string): boolean {
    const same = findSameCategory(categories, name, group, exceptId)
    if (same) addToast({ type: 'error', message: `"${same.name}" is already in ${same.main_group}` })
    return Boolean(same)
  }

  async function saveSubEdit() {
    if (!editingSubcat) return
    const name = editingSubcat.name.trim()
    const group = existingGroupName(categories.filter((c) => c.id !== editingSubcat.id), editingSubcat.group)
    if (!name || !group) {
      addToast({ type: 'error', message: 'Enter a name and a group' })
      return
    }
    if (rejectSame(name, group, editingSubcat.id)) return
    try {
      await updateCat({ id: editingSubcat.id, name, main_group: group })
      setEditingSubcat(null)
    } catch (err) {
      if (err instanceof DemoBlockedError) setEditingSubcat(null)
    }
  }

  async function handleDeleteSubcat(cat: Category) {
    // category_id is ON DELETE SET NULL — transactions aren't deleted, but they
    // do lose their category, so the confirm copy must say so accurately.
    const { count } = await supabase
      .from('transactions')
      .select('id', { count: 'exact', head: true })
      .eq('category_id', cat.id)
    const affected = count ?? 0
    const description = affected > 0
      ? `${affected} transaction${affected !== 1 ? 's' : ''} using this category will become Uncategorized.`
      : 'No transactions currently use this category.'
    const ok = await confirm({ title: 'Delete sub-category?', description, itemName: categoryLabel(cat) })
    if (!ok) return
    try {
      await deleteCat(cat.id)
    } catch { /* DemoBlockedError already toasted; nothing else to undo here */ }
  }

  async function saveNewSub(group: string) {
    const name = newSubName.trim()
    if (!name || rejectSame(name, group)) return
    // Type is always inherited from the parent group — a sub-category can't
    // be a different type than the group it lives under.
    const groupCats = grouped.find(([g]) => g === group)?.[1] ?? []
    const type = groupCats[0]?.type ?? 'Expense'
    try {
      await createCat({ name, main_group: group, type, color_hex: null, is_default: false })
      setAddingSubTo(null); setNewSubName('')
    } catch (err) {
      if (err instanceof DemoBlockedError) { setAddingSubTo(null); setNewSubName('') }
    }
  }

  async function addSuggestion(s: (typeof suggestions)[number]) {
    if (addingSuggestion) return
    setAddingSuggestion(s.name)
    const group = existingGroupName(categories, s.main_group)
    try {
      await createCat({ ...s, main_group: group, color_hex: null, is_default: false })
      addToast({ type: 'success', message: `Added "${s.name}" to ${group}` })
    } catch { /* useCreateCategory already showed why */ } finally {
      setAddingSuggestion(null)
    }
  }

  async function saveNewGroup() {
    const name = newGroupName.trim()
    if (!name) return
    const existing = existingGroupName(categories, name)
    if (categories.some((c) => c.main_group === existing)) {
      addToast({ type: 'error', message: `"${existing}" already exists. Use its + button to add to it.` })
      return
    }
    try {
      // A group only exists through its categories, so it starts with one of the same name
      await createCat({ name, main_group: name, type: newGroupType, color_hex: null, is_default: false })
      setAddingGroup(false); setNewGroupName('')
      setExpanded((prev) => new Set([...prev, name]))
      // Otherwise the filter could hide what was just added
      if (typeFilter !== 'All' && typeFilter !== newGroupType) setTypeFilter('All')
    } catch (err) {
      if (err instanceof DemoBlockedError) { setAddingGroup(false); setNewGroupName('') }
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* Add new main group + type filter */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'stretch' }}>
        <AnimatePresence>
          {addingGroup ? (
            <motion.div className="dsc-add-group-form" style={{ flex: 1 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              <Plus size={14} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
              <input
                className="dsc-inline-input" style={{ flex: 1 }}
                placeholder="New main category name…" value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && saveNewGroup()} autoFocus
              />
              <select aria-label="Category type" className="dsc-type-select" value={newGroupType}
                onChange={(e) => setNewGroupType(e.target.value as 'Expense' | 'Income')}>
                <option value="Expense">Expense</option>
                {!isExpensesOnly && <option value="Income">Income</option>}
              </select>
              <RowButton icon={Check} text="Save" label="Save main category" tone="ok" onClick={saveNewGroup} disabled={!newGroupName.trim()} />
              <RowButton icon={X} text="Cancel" label="Cancel adding main category" onClick={() => setAddingGroup(false)} />
            </motion.div>
          ) : (
            <button className="dsc-add-group-btn" style={{ flex: 1 }} onClick={() => setAddingGroup(true)}>
              <Plus size={14} /> Add main category
            </button>
          )}
        </AnimatePresence>

        <SelectDropdown
          ariaLabel="Filter by type"
          className="dsc-type-trigger"
          value={typeFilter}
          onChange={(v) => setTypeFilter(v as TypeFilter)}
          options={[
            { value: 'All', label: 'All types' },
            { value: 'Expense', label: 'Expense only' },
            ...(!isExpensesOnly ? [{ value: 'Income', label: 'Income only' }] : []),
          ]}
        />
      </div>

      {suggestions.length > 0 && (
        <div className="dsc-suggest">
          <button type="button" className="dsc-suggest-toggle" aria-expanded={showSuggestions}
            onClick={() => setShowSuggestions((v) => !v)}>
            {showSuggestions ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            Suggested categories ({suggestions.length})
          </button>
          <AnimatePresence initial={false}>
            {showSuggestions && (
              <motion.div className="dsc-suggest-chips" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                {suggestions.map((s) => (
                  <button key={s.name} type="button" className="dsc-suggest-chip" aria-label={`Add ${s.name} to ${s.main_group}`}
                    disabled={addingSuggestion !== null} onClick={() => addSuggestion(s)}>
                    <Plus size={12} /> {s.name}
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {visibleGrouped.map(([group, cats]) => {
        const isOpen = expanded.has(group)
        const isEditingGroup = editingGroupName?.old === group
        const isAddingSub = addingSubTo === group
        const groupType = cats[0]?.type ?? 'Expense'

        return (
          <div key={group} className={cn('dsc-group-card', isOpen && 'dsc-group-open')}>
            {/* Group header */}
            <div className="dsc-group-header">
              <button type="button" className="dsc-expand-btn" onClick={() => toggleExpand(group)}
                aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${group}`} aria-expanded={isOpen}>
                {isOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                {!isEditingGroup && <span className="dsc-group-name">{group}</span>}
              </button>

              {isEditingGroup && (
                <input
                  className="dsc-inline-input dsc-group-input"
                  value={editingGroupName.val}
                  onChange={(e) => setEditingGroupName({ old: group, val: e.target.value })}
                  onKeyDown={(e) => e.key === 'Enter' && saveGroupRename()}
                  autoFocus
                />
              )}

              <span className={`dsc-group-type-tag dsc-type-tag-${groupType.toLowerCase()}`}>{groupType}</span>
              <span className="dsc-group-count">{cats.length}</span>

              <div className="dsc-group-actions">
                {isEditingGroup ? (
                  <>
                    <RowButton icon={Check} text="Save" label="Save group name" tone="ok" onClick={saveGroupRename} />
                    <RowButton icon={X} text="Cancel" label="Cancel group rename" onClick={() => setEditingGroupName(null)} />
                  </>
                ) : (
                  <>
                    <RowButton icon={Edit2} text="Rename" label={`Rename ${group}`}
                      onClick={() => { setEditingGroupName({ old: group, val: group }); setExpanded((p) => new Set([...p, group])) }} />
                    <RowButton icon={Plus} text="Add" label={`Add sub-category to ${group}`}
                      onClick={() => { setAddingSubTo(isAddingSub ? null : group); setNewSubName(''); setExpanded((p) => new Set([...p, group])) }} />
                    <RowButton icon={Trash2} text="Delete" label={`Delete ${group}`} tone="del" onClick={() => handleDeleteGroup(group, cats.length)} />
                  </>
                )}
              </div>
            </div>

            {/* Sub-categories */}
            <AnimatePresence>
              {isOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.18 }}
                  style={{ overflow: 'hidden' }}
                >
                  <div className="dsc-sub-list">
                    {cats.map((cat) => {
                      const isEditingSub = editingSubcat?.id === cat.id
                      return (
                        <div key={cat.id} className="dsc-sub-row">
                          <span className={`dsc-type-dot dsc-type-${cat.type.toLowerCase()}`} title={cat.type} />

                          {isEditingSub ? (
                            <div style={{ flex: 1, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <input
                                className="dsc-inline-input"
                                style={{ flex: 1, minWidth: 100 }}
                                value={editingSubcat.name}
                                onChange={(e) => setEditingSubcat({ ...editingSubcat, name: e.target.value })}
                                onKeyDown={(e) => e.key === 'Enter' && saveSubEdit()}
                                placeholder="Name" autoFocus
                              />
                              <input
                                className="dsc-inline-input"
                                style={{ flex: 1, minWidth: 100 }}
                                value={editingSubcat.group}
                                onChange={(e) => setEditingSubcat({ ...editingSubcat, group: e.target.value })}
                                onKeyDown={(e) => e.key === 'Enter' && saveSubEdit()}
                                placeholder="Group"
                              />
                            </div>
                          ) : (
                            <span className="dsc-sub-name">{cat.name}</span>
                          )}

                          <div className="dsc-sub-actions">
                            {isEditingSub ? (
                              <>
                                <RowButton icon={Check} text="Save" label="Save category" tone="ok" onClick={saveSubEdit} />
                                <RowButton icon={X} text="Cancel" label="Cancel category edit" onClick={() => setEditingSubcat(null)} />
                              </>
                            ) : (
                              <>
                                <RowButton icon={Edit2} text="Edit" label={`Edit ${cat.name}`} onClick={() => setEditingSubcat({ id: cat.id, name: cat.name, group: cat.main_group })} />
                                <RowButton icon={Merge} text="Merge" label={`Merge ${cat.name} into another category`} onClick={() => setMerging(cat)} />
                                <RowButton icon={Trash2} text="Delete" label={`Delete ${cat.name}`} tone="del" onClick={() => handleDeleteSubcat(cat)} />
                              </>
                            )}
                          </div>
                        </div>
                      )
                    })}

                    {/* Add sub-category inline — type is inherited from the group, no selector needed */}
                    <AnimatePresence>
                      {isAddingSub && (
                        <motion.div
                          className="dsc-add-sub-form"
                          initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                          <input
                            className="dsc-inline-input" style={{ flex: 1 }}
                            placeholder="Sub-category name…" value={newSubName}
                            onChange={(e) => setNewSubName(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && saveNewSub(group)} autoFocus
                          />
                          <span className={`dsc-group-type-tag dsc-type-tag-${groupType.toLowerCase()}`}>{groupType}</span>
                          <RowButton icon={Check} text="Save" label="Save sub-category" tone="ok" onClick={() => saveNewSub(group)} disabled={!newSubName.trim()} />
                          <RowButton icon={X} text="Cancel" label="Cancel adding sub-category" onClick={() => setAddingSubTo(null)} />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )
      })}

      <AnimatePresence>
        {merging && <MergeCategoriesModal from={merging} categories={categories} onClose={() => setMerging(null)} />}
      </AnimatePresence>
    </div>
  )
}

// ── Payment Methods tab ──────────────────────────────────────────────────────
// Cash is fixed. Wallets and banks can be reordered, renamed and hidden, and the
// user can add their own. The country's own options can't be deleted, only
// hidden; an option the user added can be both. Card and Bank Transfer share the
// bank list (see lib/paymentMethodPrefs.ts).

/** Makes the change, and offers to put the lists back. */
function changeWithUndo(message: string, change: () => void) {
  const undo = rememberPaymentLists()
  change()
  useUIStore.getState().addToast({ type: 'success', message, duration: 6000, action: { label: 'Undo', onClick: undo } })
}

interface OptionListProps {
  kind: PaymentOptionKind
  items: string[]
  isHidden: (name: string) => boolean
  country: string
  placeholder: string
}

function OptionList({ kind, items, isHidden, country, placeholder }: OptionListProps) {
  const addToast = useUIStore((s) => s.addToast)
  const [newVal, setNewVal] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ name: string; val: string } | null>(null)
  const toStored = (v: string) => (kind === 'wallets' ? `${WALLET_PREFIX}${v}` : v)

  function move(i: number, dir: -1 | 1) {
    const next = [...items]
    ;[next[i], next[i + dir]] = [next[i + dir], next[i]]
    setPaymentOptions(kind, next)
  }
  function saveEdit() {
    const val = editing?.val.trim()
    if (!editing || !val) { setEditing(null); return }
    if (renamePaymentOption(kind, editing.name, toStored(val))) setEditing(null)
    else addToast({ type: 'error', message: `"${val}" is already in this list` })
  }
  function addItem() {
    const val = newVal?.trim()
    if (!val) return
    addPaymentOption(kind, toStored(val))
    setNewVal(null)
  }

  return (
    <>
      <div className="dsc-pm-list">
        {items.map((item, i) => {
          const name = formatPaymentMethod(item)
          const hidden = isHidden(item)
          return (
            <div key={item} className={cn('dsc-sub-row', hidden && 'dsc-row-hidden')}>
              {editing?.name === item ? (
                <>
                  <input
                    className="dsc-inline-input" style={{ flex: 1 }} aria-label={`New name for ${name}`}
                    value={editing.val}
                    onChange={(e) => setEditing({ name: item, val: e.target.value })}
                    onKeyDown={(e) => e.key === 'Enter' && saveEdit()}
                    autoFocus
                  />
                  <div className="dsc-sub-actions">
                    <RowButton icon={Check} text="Save" label="Save item" tone="ok" onClick={saveEdit} />
                    <RowButton icon={X} text="Cancel" label="Cancel item edit" onClick={() => setEditing(null)} />
                  </div>
                </>
              ) : (
                <>
                  <span className="dsc-sub-name">{name}</span>
                  {hidden && <span className="dsc-hidden-tag">Hidden</span>}
                  <div className="dsc-sub-actions">
                    <div className="dsc-move">
                      <button type="button" className="dsc-btn" aria-label={`Move ${name} up`} title="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={16} /></button>
                      <button type="button" className="dsc-btn" aria-label={`Move ${name} down`} title="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} /></button>
                    </div>
                    <RowButton icon={Edit2} text="Edit" label={`Edit ${name}`} onClick={() => setEditing({ name: item, val: name })} />
                    {hidden
                      ? <RowButton icon={Eye} text="Show" label={`Show ${name}`} tone="ok" onClick={() => showPaymentOption(item)} />
                      : <RowButton icon={EyeOff} text="Hide" label={`Hide ${name}`} onClick={() => hidePaymentOption(item)} />}
                    {!isDefaultOption(kind, item) && (
                      <RowButton icon={Trash2} text="Delete" label={`Delete ${name}`} tone="del"
                        onClick={() => changeWithUndo(`Deleted ${name}`, () => removePaymentOption(kind, item))} />
                    )}
                  </div>
                </>
              )}
            </div>
          )
        })}
        <AnimatePresence>
          {newVal !== null && (
            <motion.div className="dsc-add-sub-form" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <input
                className="dsc-inline-input" style={{ flex: 1 }}
                placeholder={placeholder}
                value={newVal}
                onChange={(e) => setNewVal(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addItem()} autoFocus
              />
              <RowButton icon={Check} text="Save" label="Save item" tone="ok" onClick={addItem} disabled={!newVal.trim()} />
              <RowButton icon={X} text="Cancel" label="Cancel adding item" onClick={() => setNewVal(null)} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <div className="dsc-pm-footer">
        <button type="button" className="dsc-btn dsc-btn-ok" onClick={() => setNewVal((v) => (v === null ? '' : null))}><Plus size={16} /> Add</button>
        <button type="button" className="dsc-btn"
          onClick={() => changeWithUndo(`Restored the options for ${country}`, () => restoreDefaultOptions(kind))}>
          <RotateCcw size={16} /> Restore defaults
        </button>
      </div>
    </>
  )
}

function PaymentMethodsTab() {
  const { wallets, banks, isHidden } = usePaymentSettings()
  const preset = presetForCurrency(getActiveCurrency())
  const others = ALL_PRESETS.filter((p) => p.country !== preset.country)
  const [other, setOther] = useState('')

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <p className="dsc-pm-help">
        Hide what you don&apos;t use, and it won&apos;t be offered when you add an entry. Past entries keep it.
      </p>

      <div className="dsc-tag-card">
        <div className="dsc-pm-header">
          <div className="dsc-pm-icon" style={{ background: '#4FA9811c', color: '#4FA981' }}>💵</div>
          <div style={{ flex: 1 }}>
            <div className="dsc-pm-title">Cash</div>
            <div className="dsc-pm-sub">Always available</div>
          </div>
        </div>
      </div>

      <div className="dsc-tag-card">
        <div className="dsc-pm-header">
          <div className="dsc-pm-icon" style={{ background: '#4FA9811c', color: '#4FA981' }}>📱</div>
          <div style={{ flex: 1 }}>
            <div className="dsc-pm-title">{preset.walletLabel}</div>
            <div className="dsc-pm-sub">Wallets and payment apps</div>
          </div>
        </div>
        <OptionList kind="wallets" items={wallets} isHidden={isHidden} country={preset.country} placeholder="Provider name…" />
      </div>

      <div className="dsc-tag-card">
        <div className="dsc-pm-header">
          <div className="dsc-pm-icon" style={{ background: '#C2A24E1c', color: '#C2A24E' }}>🏦</div>
          <div style={{ flex: 1 }}>
            <div className="dsc-pm-title">Bank Accounts</div>
            <div className="dsc-pm-sub">For card and bank transfer</div>
          </div>
        </div>
        <OptionList kind="banks" items={banks} isHidden={isHidden} country={preset.country} placeholder="Account name…" />
      </div>

      {/* For example a student abroad who still pays home through bKash */}
      <div className="dsc-tag-card dsc-other-country">
        <div style={{ flex: '1 1 220px' }}>
          <div className="dsc-pm-title">Use another country too?</div>
          <p className="dsc-pm-help">Adds its wallets and banks to yours. Nothing is removed.</p>
        </div>
        <select className="dsc-preset-select" aria-label="Another country" value={other} onChange={(e) => setOther(e.target.value)}>
          <option value="">Choose a country…</option>
          {others.map((p) => <option key={p.country} value={p.country}>{p.country}</option>)}
        </select>
        <button type="button" className="dsc-btn dsc-btn-ok" disabled={!other}
          onClick={() => { changeWithUndo(`Added the options for ${other}`, () => addCountryOptions(other)); setOther('') }}>
          <Plus size={16} /> Add options
        </button>
      </div>
    </div>
  )
}

// ── Root ──────────────────────────────────────────────────────────────────────
export default function DataSettingsPage() {
  const navigate = useNavigate()
  // Suggestions and payment options follow the currency, so draw again when it changes
  useAuthStore((s) => s.profile?.currency)
  const categoriesQ = useCategories()
  const { data: categories = [] } = categoriesQ
  const [tab, setTab] = useState<DSTab>('categories')

  const TABS: { id: DSTab; label: string }[] = [
    { id: 'categories', label: '🏷️ Categories' },
    { id: 'methods',    label: '💳 Payment Methods' },
  ]

  return (
    <motion.div className="dsp-page" variants={fadeUp} initial="initial" animate="animate">
      <button className="dsp-back-btn" onClick={() => navigate({ to: '/settings' })}>
        <ArrowLeft size={16} /> Back to Settings
      </button>
      <h1 className="dsp-title">Data Preferences</h1>
      <p className="dsp-sub">Currency, categories and payment methods</p>

      <CurrencyCard />

      {categoriesQ.isError && <ErrorBanner onRetry={() => categoriesQ.refetch()} />}

      <div className="dsp-tabs">
        {TABS.map((t) => (
          <button key={t.id} aria-pressed={tab === t.id} className={`dsp-tab ${tab === t.id ? 'dsp-tab-active' : ''}`}
            onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
      </div>

      <div className="dsp-content">
        <AnimatePresence mode="wait">
          <motion.div key={tab}
            initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.15 }}>
            {tab === 'categories' && <CategoriesTab categories={categories} />}
            {tab === 'methods'    && <PaymentMethodsTab />}
          </motion.div>
        </AnimatePresence>
      </div>

    </motion.div>
  )
}

