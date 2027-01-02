import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { readZakatSettings, type ZakatSettings } from '@/lib/zakat'
import { getActiveCurrency } from '@/lib/utils'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'

// True on a database that hasn't run 052: the calculator works but can't save
function isZakatSchemaMissing(error: unknown): boolean {
  const msg = (error as { message?: string } | null)?.message ?? ''
  return /zakat_settings/i.test(msg) && /could not find|does not exist|schema cache/i.test(msg)
}

interface SavedZakat {
  /** null = nothing saved */
  settings: ZakatSettings | null
  canSave: boolean
}

export function useZakatSettings() {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)
  const currency = getActiveCurrency()

  return useQuery({
    queryKey: ['zakat', userId, isDemo, currency],
    enabled: isDemo || !!userId,
    // The page copies this into its form, so a silent reload must not replace it
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<SavedZakat> => {
      if (isDemo) return { settings: useDemoStore.getState().zakatSettings, canSave: true }
      const { data, error } = await supabase.from('zakat_settings').select('settings').eq('user_id', userId!).maybeSingle()
      if (error) {
        if (isZakatSchemaMissing(error)) return { settings: null, canSave: false }
        throw error
      }
      return { settings: data ? readZakatSettings(data.settings, currency) : null, canSave: true }
    },
  })
}

/** Saves the settings, or deletes what was saved when given null. */
export function useSaveZakatSettings() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    mutationFn: async (settings: ZakatSettings | null) => {
      const demo = useDemoStore.getState()
      if (demo.isDemo) {
        demo.setZakatSettings(settings)
        return
      }
      if (!userId) throw new Error('You must be signed in')
      const { error } = settings
        ? await supabase.from('zakat_settings').upsert({ user_id: userId, settings, updated_at: new Date().toISOString() })
        : await supabase.from('zakat_settings').delete().eq('user_id', userId)
      if (error) throw error
    },
    onSuccess: async (_data, settings) => {
      await qc.invalidateQueries({ queryKey: ['zakat'] })
      addToast({ type: 'success', message: settings ? 'Zakat settings saved' : 'Saved Zakat settings deleted' })
    },
    onError: () => addToast({ type: 'error', message: 'That could not be saved. Check your connection and try again.' }),
  })
}
