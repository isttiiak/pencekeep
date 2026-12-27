import { useQuery } from '@tanstack/react-query'
import { supabase, fetchAllRows } from '@/lib/supabase'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { isHouseholdSchemaMissing } from '@/hooks/useHousehold'
import type { HouseholdShareData } from '@/lib/aiHouseholdShare'

const EMPTY: HouseholdShareData = { households: [], shares: [] }

interface ShareRow {
  expense_id: string
  household_id: string
  household_name: string
  currency: string
  expense_date: string
  description: string | null
  category: string | null
  share: number | string
}

// The signed-in user's own share of every household expense, including
// households they have left. Never what other members owe.
// The key sits under 'household-hub-summaries' so every household change
// refreshes it.
export function useHouseholdShares(options?: { enabled?: boolean }) {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)

  return useQuery({
    queryKey: ['household-hub-summaries', 'my-shares', userId, isDemo],
    enabled: (isDemo || !!userId) && (options?.enabled ?? true),
    staleTime: 0,
    queryFn: async (): Promise<HouseholdShareData> => {
      if (isDemo) return demoShares()

      const { data: hhData, error: hhErr } = await supabase
        .from('households').select('id, name, currency').order('created_at')
      if (hhErr) {
        if (isHouseholdSchemaMissing(hhErr)) return EMPTY
        throw hhErr
      }
      const rows = await fetchAllRows<ShareRow>((f, t) =>
        supabase.rpc('get_my_household_shares').order('expense_date').order('expense_id').range(f, t),
      )

      const households = [...((hhData ?? []) as HouseholdShareData['households'])]
      const known = new Set(households.map((h) => h.id))
      for (const r of rows) {
        if (known.has(r.household_id)) continue
        known.add(r.household_id)
        households.push({ id: r.household_id, name: r.household_name, currency: r.currency })
      }

      return {
        households,
        shares: rows.map((r) => ({
          expenseId: r.expense_id,
          householdId: r.household_id,
          date: r.expense_date,
          description: r.description,
          category: r.category,
          share: Number(r.share),
        })),
      }
    },
  })
}

function demoShares(): HouseholdShareData {
  const { households } = useDemoStore.getState()
  const details = Object.values(households)
    .sort((a, b) => a.household.created_at.localeCompare(b.household.created_at))
  return {
    households: details.map(({ household: h }) => ({ id: h.id, name: h.name, currency: h.currency })),
    shares: details.flatMap((d) => {
      const mine = new Set(d.members.filter((m) => m.user_id === 'demo').map((m) => m.id))
      return d.expenses.map((e) => ({
        expenseId: e.id,
        householdId: d.household.id,
        date: e.expense_date,
        description: e.description,
        category: e.category,
        share: e.splits.filter((s) => mine.has(s.member_id)).reduce((sum, s) => sum + s.share, 0),
      }))
    }),
  }
}
