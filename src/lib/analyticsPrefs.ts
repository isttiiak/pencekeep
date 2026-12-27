const KEY = 'pencekeep_analytics_sources'

// What the Analytics page counts besides personal spending
export interface AnalyticsSources {
  events: boolean
  household: boolean
}

const DEFAULTS: AnalyticsSources = { events: true, household: false }

export function getAnalyticsSources(): AnalyticsSources {
  if (typeof localStorage === 'undefined') return DEFAULTS
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<AnalyticsSources> | null
    return {
      events: typeof saved?.events === 'boolean' ? saved.events : DEFAULTS.events,
      household: typeof saved?.household === 'boolean' ? saved.household : DEFAULTS.household,
    }
  } catch {
    return DEFAULTS
  }
}

export function setAnalyticsSources(sources: AnalyticsSources): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(KEY, JSON.stringify(sources))
  } catch {
    // Ignore storage failures in private browsing mode
  }
}
