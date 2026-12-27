import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase, fetchAllRows } from '@/lib/supabase'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import type { Category, Transaction, TransactionFilters } from '@/types/expense.types'
import { resolveDateRange } from '@/lib/utils'
import { useUIStore } from '@/stores/uiStore'
import { toastWithUndo } from '@/lib/undo'
import type { NewExpense } from '@/lib/aiReceipt'
import { isHouseholdCopy } from '@/lib/householdBridge'
import { compressReceiptImage } from '@/lib/imageCompress'
import { deleteReceipt, uploadReceipt } from '@/lib/receipts'

const withoutHouseholdCopies = (txns: Transaction[]) => txns.filter((t) => !isHouseholdCopy(t))

// Leaves out household money copied by older versions, because it must not count
// in any total. Only lists and exports of the entries themselves ask for it.
export function useExpenses(
  filters?: TransactionFilters,
  options?: { enabled?: boolean; includeHouseholdCopies?: boolean },
) {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)

  const { from, to } = resolveDateRange(filters)

  return useQuery({
    queryKey: ['expenses', userId, filters, from, to],
    enabled: (isDemo || !!userId) && (options?.enabled ?? true),
    select: options?.includeHouseholdCopies ? undefined : withoutHouseholdCopies,
    queryFn: async (): Promise<Transaction[]> => {
      if (isDemo) {
        // Read the store at fetch time, not from this render's closure — a
        // refetch fired right after a demo add/remove (e.g. Undo) would
        // otherwise still see the old list.
        let txns = useDemoStore.getState().transactions
        if (from) txns = txns.filter((t) => t.txn_date >= from)
        if (to)   txns = txns.filter((t) => t.txn_date <= to)
        if (filters?.type && filters.type !== 'All') txns = txns.filter((t) => t.type === filters.type)
        if (filters?.category_ids?.length) txns = txns.filter((t) => t.category_id && filters.category_ids!.includes(t.category_id))
        if (filters?.payment_method && filters.payment_method !== 'All') txns = txns.filter((t) => t.payment_method === filters.payment_method)
        if (filters?.min_amount !== undefined) txns = txns.filter((t) => t.amount >= filters.min_amount!)
        if (filters?.max_amount !== undefined) txns = txns.filter((t) => t.amount <= filters.max_amount!)
        if (filters?.search?.trim()) {
          const q = filters.search.trim().toLowerCase()
          txns = txns.filter((t) => t.description?.toLowerCase().includes(q))
        }
        if (filters?.event_filter && filters.event_filter !== 'All') {
          if (filters.event_filter === 'Regular') {
            txns = txns.filter((t) => !t.event_id)
          } else if (filters.event_filter === 'Events') {
            txns = txns.filter((t) => Boolean(t.event_id))
          } else {
            txns = txns.filter((t) => t.event_id === filters.event_filter)
          }
        }
        return [...txns].sort((a, b) => b.txn_date.localeCompare(a.txn_date))
      }

      let query = supabase
        .from('transactions')
        .select('*, category:categories(*), event:events(*)')
        .eq('user_id', userId!)
        .order('txn_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id') // stable tiebreaker — needed so paginated .range() calls can't skip/duplicate rows that tie on the columns above

      if (from) query = query.gte('txn_date', from)
      if (to)   query = query.lte('txn_date', to)
      if (filters?.type && filters.type !== 'All') query = query.eq('type', filters.type)
      if (filters?.category_ids?.length) query = query.in('category_id', filters.category_ids)
      if (filters?.payment_method && filters.payment_method !== 'All') query = query.eq('payment_method', filters.payment_method)
      if (filters?.min_amount !== undefined) query = query.gte('amount', filters.min_amount)
      if (filters?.max_amount !== undefined) query = query.lte('amount', filters.max_amount)
      if (filters?.search?.trim()) query = query.ilike('description', `%${filters.search.trim()}%`)
      if (filters?.event_filter && filters.event_filter !== 'All') {
        if (filters.event_filter === 'Regular') {
          query = query.is('event_id', null)
        } else if (filters.event_filter === 'Events') {
          query = query.not('event_id', 'is', null)
        } else {
          query = query.eq('event_id', filters.event_filter)
        }
      }

      // PostgREST caps responses at 1,000 rows by default — page through it
      // rather than awaiting `query` directly, or a long-history "all time"
      // fetch (Dashboard/AIHub/AnalyticsPage all call this hook that way)
      // silently truncates. See TODO.md §3.1.
      return await fetchAllRows<Transaction>((f, t) => query.range(f, t))
    },
  })
}

export function useCreateExpense() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)
  const addDemoTransaction = useDemoStore((s) => s.addTransaction)
  const removeDemoTransaction = useDemoStore((s) => s.removeTransaction)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async (txn: Omit<Transaction, 'id' | 'user_id' | 'created_at' | 'category' | 'event'>) => {
      if (isDemo) {
        // The one demo-mode mutation that actually persists (in-memory) —
        // see the comment on demoStore's addTransaction for why.
        const demoState = useDemoStore.getState()
        const created: Transaction = {
          ...txn,
          id: `demo-${Date.now()}`,
          user_id: 'demo',
          created_at: new Date().toISOString(),
          category: demoState.categories.find((c) => c.id === txn.category_id) ?? null,
          event: txn.event_id ? (demoState.events.find((e) => e.id === txn.event_id) ?? null) : null,
        }
        addDemoTransaction(created)
        return created
      }
      const { data, error } = await supabase
        .from('transactions')
        .insert({ ...txn, user_id: userId! })
        .select('*, category:categories(*), event:events(*)')
        .single()
      if (error) throw error
      return data
    },
    onSuccess: async (created: Transaction) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['expenses'] }),
        qc.invalidateQueries({ queryKey: ['events'] }),
      ])
      toastWithUndo(addToast, 'Transaction saved', async () => {
        if (isDemo) {
          removeDemoTransaction(created.id)
        } else {
          const { error } = await supabase.from('transactions').delete().eq('id', created.id).eq('user_id', userId!)
          if (error) throw error
        }
        qc.invalidateQueries({ queryKey: ['expenses'] })
        qc.invalidateQueries({ queryKey: ['events'] })
      }, 'Transaction removed')
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}

/** Saves several expenses in one go, such as a receipt split by category, with one Undo for all. */
export function useCreateExpenses() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['expenses'] }),
    qc.invalidateQueries({ queryKey: ['events'] }),
    qc.invalidateQueries({ queryKey: ['categories'] }),
  ])

  return useMutation({
    // Rows may point at a suggested category by its placeholder id; those are created first
    mutationFn: async ({ rows, newCategories = [], photo }: {
      rows: NewExpense[]
      newCategories?: Category[]
      photo?: File
      onUndone?: () => void
    }) => {
      const realIds = new Map<string | null, string>()
      const demo = useDemoStore.getState()
      if (demo.isDemo) {
        newCategories.forEach((c, i) => {
          const id = `demo-cat-${Date.now()}-${i}`
          realIds.set(c.id, id)
          demo.addCategory({ ...c, id, user_id: 'demo' })
        })
        const all = useDemoStore.getState().categories
        const created = rows.map((row, i): Transaction => ({
          ...row,
          category_id: realIds.get(row.category_id) ?? row.category_id,
          id: `demo-${Date.now()}-${i}`,
          user_id: 'demo',
          created_at: new Date().toISOString(),
          category: all.find((c) => c.id === (realIds.get(row.category_id) ?? row.category_id)) ?? null,
        }))
        created.forEach((t) => demo.addTransaction(t))
        return { ids: created.map((t) => t.id), categoryIds: [...realIds.values()], receiptPath: null }
      }
      if (newCategories.length > 0) {
        const { data, error } = await supabase
          .from('categories')
          .insert(newCategories.map(({ name, main_group, type, color_hex }) => (
            { name, main_group, type, color_hex, is_default: false, user_id: userId! }
          )))
          .select('id, name')
        if (error) throw error
        for (const c of newCategories) realIds.set(c.id, (data as Category[]).find((d) => d.name === c.name)!.id)
      }
      const categoryIds = [...realIds.values()]
      const removeCategories = async () => {
        if (categoryIds.length > 0) await supabase.from('categories').delete().in('id', categoryIds).eq('user_id', userId!)
      }
      const receiptPath = photo ? await uploadReceipt(await compressReceiptImage(photo), userId!, 'transactions') : null
      // A file belongs to one entry, so it goes with the largest
      const largest = rows.reduce((best, r, i) => (r.amount > rows[best].amount ? i : best), 0)
      const { data, error } = await supabase
        .from('transactions')
        .insert(rows.map((row, i) => ({
          ...row,
          category_id: realIds.get(row.category_id) ?? row.category_id,
          user_id: userId!,
          // Every row needs the same keys
          ...(receiptPath ? { receipt_path: i === largest ? receiptPath : null } : {}),
        })))
        .select('id')
      if (error) {
        if (receiptPath) deleteReceipt(receiptPath).catch(() => {})
        await removeCategories()
        throw error
      }
      return { ids: (data as { id: string }[]).map((t) => t.id), categoryIds, receiptPath }
    },
    onSuccess: async ({ ids, categoryIds, receiptPath }, { onUndone }) => {
      await refresh()
      const what = ids.length === 1 ? 'expense' : 'expenses'
      toastWithUndo(addToast, `${ids.length} ${what} added`, async () => {
        const demo = useDemoStore.getState()
        if (demo.isDemo) {
          ids.forEach((id) => demo.removeTransaction(id))
          categoryIds.forEach((id) => demo.removeCategory(id))
        } else {
          const { error } = await supabase.from('transactions').delete().in('id', ids).eq('user_id', userId!)
          if (error) throw error
          // Nothing else can be using a category made moments ago
          if (categoryIds.length > 0) await supabase.from('categories').delete().in('id', categoryIds).eq('user_id', userId!)
          if (receiptPath) deleteReceipt(receiptPath).catch(() => {})
        }
        onUndone?.()
        void refresh()
      }, `${ids.length} ${what} removed`)
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}

export function useUpdateExpense() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    // Snapshot the row from the cache first, so the success toast can offer
    // to put the old values back
    onMutate: ({ id }: Partial<Transaction> & { id: string }) => {
      for (const [, rows] of qc.getQueriesData<Transaction[]>({ queryKey: ['expenses'] })) {
        const found = rows?.find((t) => t.id === id)
        if (found) return { previous: found }
      }
      return { previous: undefined as Transaction | undefined }
    },
    mutationFn: async ({ id, ...txn }: Partial<Transaction> & { id: string }) => {
      if (useDemoStore.getState().isDemo) {
        const updated = useDemoStore.getState().updateTransaction(id, txn)
        if (!updated) throw new Error('Transaction not found')
        return updated
      }
      const { data, error } = await supabase
        .from('transactions')
        .update(txn)
        .eq('id', id)
        .eq('user_id', userId!)
        .select('*, category:categories(*), event:events(*)')
        .single()
      if (error) throw error
      return data
    },
    onSuccess: (_row, _vars, ctx) => {
      qc.invalidateQueries({ queryKey: ['expenses'] })
      qc.invalidateQueries({ queryKey: ['events'] })
      const prev = ctx?.previous
      if (!prev) { addToast({ type: 'success', message: 'Transaction updated' }); return }
      toastWithUndo(addToast, 'Transaction updated', async () => {
        const rollback = {
          type: prev.type, amount: prev.amount, category_id: prev.category_id, description: prev.description,
          txn_date: prev.txn_date, payment_method: prev.payment_method, account: prev.account,
          event_id: prev.event_id ?? null,
          ...(prev.shared_expense_id ? { shared_expense_id: prev.shared_expense_id } : {}),
          ...(prev.settlement_id ? { settlement_id: prev.settlement_id } : {}),
          ...(prev.receipt_path ? { receipt_path: prev.receipt_path } : {}),
        }
        if (useDemoStore.getState().isDemo) {
          useDemoStore.getState().updateTransaction(prev.id, rollback)
        } else {
          const { error } = await supabase
            .from('transactions')
            .update(rollback)
            .eq('id', prev.id)
            .eq('user_id', userId!)
          if (error) throw error
        }
        qc.invalidateQueries({ queryKey: ['expenses'] })
        qc.invalidateQueries({ queryKey: ['events'] })
      }, 'Change undone')
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}

export function useDeleteExpense() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    onMutate: (id: string) => {
      if (useDemoStore.getState().isDemo) {
        return { previous: useDemoStore.getState().transactions.find((t) => t.id === id) }
      }
      for (const [, rows] of qc.getQueriesData<Transaction[]>({ queryKey: ['expenses'] })) {
        const found = rows?.find((t) => t.id === id)
        if (found) return { previous: found }
      }
      return { previous: undefined as Transaction | undefined }
    },
    mutationFn: async (id: string) => {
      if (useDemoStore.getState().isDemo) {
        useDemoStore.getState().removeTransaction(id)
        return
      }
      const { error } = await supabase
        .from('transactions')
        .delete()
        .eq('id', id)
        .eq('user_id', userId!)
      if (error) throw error
    },
    onSuccess: (_data, deletedId, ctx) => {
      qc.setQueriesData<Transaction[]>(
        { queryKey: ['expenses'] },
        (old) => old?.filter((t) => t.id !== deletedId),
      )
      qc.invalidateQueries({ queryKey: ['expenses'] })
      qc.invalidateQueries({ queryKey: ['events'] })
      const prev = ctx?.previous
      if (!prev) {
        addToast({ type: 'success', message: 'Transaction deleted' })
        return
      }
      toastWithUndo(addToast, 'Transaction deleted', async () => {
        if (useDemoStore.getState().isDemo) {
          useDemoStore.getState().addTransaction(prev)
        } else {
          const { error } = await supabase.from('transactions').insert({
            id: prev.id,
            user_id: userId!,
            created_at: prev.created_at, // the total balance depends on it (lib/balance.ts)
            type: prev.type,
            amount: prev.amount,
            category_id: prev.category_id,
            description: prev.description,
            txn_date: prev.txn_date,
            payment_method: prev.payment_method,
            account: prev.account,
            event_id: prev.event_id ?? null,
            ...(prev.shared_expense_id ? { shared_expense_id: prev.shared_expense_id } : {}),
            ...(prev.settlement_id ? { settlement_id: prev.settlement_id } : {}),
            ...(prev.receipt_path ? { receipt_path: prev.receipt_path } : {}),
          })
          if (error) throw error
        }
        qc.invalidateQueries({ queryKey: ['expenses'] })
        qc.invalidateQueries({ queryKey: ['events'] })
      }, 'Transaction restored')
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}

export function useBulkAssignEvent() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async ({
      transactionIds,
      eventId,
    }: {
      transactionIds: string[]
      eventId: string | null
    }): Promise<number> => {
      if (transactionIds.length === 0) return 0

      if (useDemoStore.getState().isDemo) {
        const state = useDemoStore.getState()
        for (const id of transactionIds) {
          const txn = state.transactions.find((t) => t.id === id)
          if (!txn) continue
          const catEventId = txn.category?.event_id ?? null
          const clearCat = catEventId !== null && catEventId !== eventId
          state.updateTransaction(id, {
            event_id: eventId,
            ...(clearCat ? { category_id: null } : {}),
          })
        }
        return transactionIds.length
      }

      if (!userId) throw new Error('You must be signed in')
      const { error } = await supabase
        .from('transactions')
        .update({ event_id: eventId })
        .in('id', transactionIds)
        .eq('user_id', userId)
      if (error) throw error
      return transactionIds.length
    },
    onSuccess: (count, vars) => {
      qc.invalidateQueries({ queryKey: ['expenses'] })
      qc.invalidateQueries({ queryKey: ['events'] })
      if (count > 0) {
        addToast({
          type: 'success',
          message: vars.eventId
            ? `Linked ${count} transaction${count === 1 ? '' : 's'} to event`
            : `Removed ${count} transaction${count === 1 ? '' : 's'} from event`,
        })
      }
    },
    onError: (err: Error) => {
      addToast({ type: 'error', message: err.message })
    },
  })
}

// Ids go in the URL, so a long selection is sent in batches
const BULK_CHUNK = 100

async function inChunks<T>(items: T[], run: (chunk: T[]) => PromiseLike<{ error: { message: string } | null }>) {
  for (let i = 0; i < items.length; i += BULK_CHUNK) {
    const { error } = await run(items.slice(i, i + BULK_CHUNK))
    if (error) throw new Error(error.message)
  }
}

const countLabel = (n: number) => `${n} transaction${n === 1 ? '' : 's'}`

export function useBulkSetCategory() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  async function setCategory(ids: string[], categoryId: string | null) {
    if (useDemoStore.getState().isDemo) {
      for (const id of ids) useDemoStore.getState().updateTransaction(id, { category_id: categoryId })
      return
    }
    if (!userId) throw new Error('You must be signed in')
    await inChunks(ids, (chunk) =>
      supabase.from('transactions').update({ category_id: categoryId }).in('id', chunk).eq('user_id', userId))
  }
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['expenses'] })
    qc.invalidateQueries({ queryKey: ['events'] })
  }

  return useMutation({
    mutationFn: ({ txns, categoryId }: { txns: Transaction[]; categoryId: string }) =>
      setCategory(txns.map((t) => t.id), categoryId),
    onSuccess: (_data, { txns }) => {
      toastWithUndo(addToast, `${countLabel(txns.length)} recategorised`, async () => {
        const before = new Map<string | null, string[]>()
        for (const t of txns) before.set(t.category_id, [...(before.get(t.category_id) ?? []), t.id])
        try {
          for (const [categoryId, ids] of before) await setCategory(ids, categoryId)
        } finally {
          refresh()
        }
      }, 'Categories restored')
    },
    onError: (err: Error) => addToast({ type: 'error', message: err.message }),
    onSettled: refresh, // also after a failure: earlier batches may have been saved
  })
}

export function useBulkDeleteExpenses() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['expenses'] })
    qc.invalidateQueries({ queryKey: ['events'] })
  }

  return useMutation({
    mutationFn: async (txns: Transaction[]) => {
      if (useDemoStore.getState().isDemo) {
        for (const t of txns) useDemoStore.getState().removeTransaction(t.id)
        return
      }
      if (!userId) throw new Error('You must be signed in')
      await inChunks(txns, (chunk) =>
        supabase.from('transactions').delete().in('id', chunk.map((t) => t.id)).eq('user_id', userId))
    },
    onSuccess: (_data, txns) => {
      toastWithUndo(addToast, `${countLabel(txns.length)} deleted`, async () => {
        try {
          if (useDemoStore.getState().isDemo) {
            for (const t of txns) useDemoStore.getState().addTransaction(t)
            return
          }
          // Everything except the joined rows, so nothing about an entry is lost
          const rows = txns.map((t) => {
            const row: Partial<Transaction> = { ...t }
            delete row.category
            delete row.event
            return row
          })
          await inChunks(rows, (chunk) => supabase.from('transactions').insert(chunk))
        } finally {
          refresh()
        }
      }, 'Transactions restored')
    },
    onError: (err: Error) => addToast({ type: 'error', message: err.message }),
    onSettled: refresh,
  })
}
