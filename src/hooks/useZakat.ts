import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { clearGuestZakat, readGuestZakat, saveGuestZakat, type ZakatSettings } from '@/lib/zakat'
import { useAuthStore } from '@/stores/authStore'
import { useDemoStore } from '@/stores/demoStore'
import { useUIStore } from '@/stores/uiStore'

// True on a database that hasn't run 052: the calculator works but can't save
function isZakatSchemaMissing(error: unknown): boolean {
  const msg = (error as { message?: string } | null)?.message ?? ''
  return /zakat_settings/i.test(msg) && /could not find|does not exist|schema cache/i.test(msg)
}

interface SavedZakat {
  /** As stored; read it with readZakatSettings(). null = nothing saved */
  settings: unknown
  canSave: boolean
}

/** Saved with the account, or in this browser for someone who isn't signed in. */
export function useZakatSettings() {
  const userId = useAuthStore((s) => s.user?.id)
  const isDemo = useDemoStore((s) => s.isDemo)

  return useQuery({
    queryKey: ['zakat', userId, isDemo],
    networkMode: userId ? 'online' : 'always',
    queryFn: async (): Promise<SavedZakat> => {
      if (isDemo) return { settings: useDemoStore.getState().zakatSettings, canSave: true }
      if (!userId) return { settings: readGuestZakat(), canSave: true }
      const { data, error } = await supabase.from('zakat_settings').select('settings').eq('user_id', userId).maybeSingle()
      if (error) {
        if (isZakatSchemaMissing(error)) return { settings: null, canSave: false }
        throw error
      }
      return { settings: data?.settings ?? null, canSave: true }
    },
  })
}

/** Saves the settings, or deletes what was saved when given null. */
export function useSaveZakatSettings() {
  const qc = useQueryClient()
  const userId = useAuthStore((s) => s.user?.id)
  const addToast = useUIStore((s) => s.addToast)

  return useMutation({
    networkMode: userId ? 'online' : 'always',
    mutationFn: async (settings: ZakatSettings | null) => {
      const demo = useDemoStore.getState()
      if (demo.isDemo) {
        demo.setZakatSettings(settings)
        return
      }
      if (!userId) {
        if (settings) saveGuestZakat(settings)
        else clearGuestZakat()
        return
      }
      const { error } = settings
        ? await supabase.from('zakat_settings').upsert({ user_id: userId, settings, updated_at: new Date().toISOString() })
        : await supabase.from('zakat_settings').delete().eq('user_id', userId)
      if (error) throw error
    },
    onSuccess: async (_data, settings) => {
      await qc.invalidateQueries({ queryKey: ['zakat'] })
      addToast({ type: 'success', message: settings ? 'Zakat settings saved' : 'Saved Zakat settings deleted' })
    },
    onError: () => addToast({
      type: 'error',
      message: userId ? 'That could not be saved. Check your connection and try again.' : 'This browser did not allow saving. Private windows often block it.',
    }),
  })
}
