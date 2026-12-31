import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchPlan, savePlan, type PlannerRecipe, type Recipe } from '@/lib/api'
import { decideSync, planFromEntries, planSignature, toPlanEntries, unknownIds } from '@/lib/plan-sync'

const SAVE_DELAY_MS = 800
const CHECK_INTERVAL_MS = 60_000

interface PlanSyncOptions {
  userId: number
  planner: PlannerRecipe[]
  recipes: Recipe[]
  /** Przepisy i plan z przeglądarki są już wczytane. */
  ready: boolean
  /** Pobiera przepisy od nowa. Rzuca błąd, gdy się nie uda. */
  refreshRecipes: () => Promise<Recipe[]>
  onPull: (plan: PlannerRecipe[]) => void
}

/** Trzyma plan tygodnia także na serwerze, żeby widziały go inne urządzenia i ekran domowy. */
export function usePlanSync({ userId, planner, recipes, ready, refreshRecipes, onPull }: PlanSyncOptions) {
  const syncedKey = `kitchenOS_planner_synced_${userId}`
  const [checked, setChecked] = useState(false)
  const signature = planSignature(planner)
  const latest = useRef({ planner, recipes, signature, refreshRecipes, onPull })
  latest.current = { planner, recipes, signature, refreshRecipes, onPull }
  const busy = useRef(false)
  // Ostatni wspólny plan należy do tej karty. localStorage dzielą wszystkie karty,
  // więc służy tylko jako punkt startu, czytany razem z planem.
  const synced = useRef<string | null>(null)
  // Przepisy z planu, których nie ma także po odświeżeniu listy, czyli usunięte.
  const missing = useRef(new Set<number>())

  useEffect(() => {
    synced.current = localStorage.getItem(syncedKey)
  }, [syncedKey])

  const sync = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    const markSynced = (value: string) => {
      synced.current = value
      localStorage.setItem(syncedKey, value)
    }
    try {
      const server = toPlanEntries(await fetchPlan())
      let known = latest.current.recipes
      const unknown = unknownIds(server, known).filter((id) => !missing.current.has(id))
      if (unknown.length > 0) {
        // Przepis mógł powstać na innym urządzeniu, gdy ta strona była otwarta.
        known = await latest.current.refreshRecipes()
        missing.current = new Set(unknownIds(server, known))
      }
      // Plan mógł się zmienić w trakcie pobierania, dlatego bierzemy najnowszy.
      const local = latest.current
      const decision = decideSync(local.signature, planSignature(server), synced.current)
      if (decision === 'push') {
        await savePlan(toPlanEntries(local.planner))
        markSynced(local.signature)
      } else if (decision === 'pull') {
        const plan = planFromEntries(server, known)
        const pulled = planSignature(plan)
        markSynced(pulled)
        if (pulled !== local.signature) local.onPull(plan)
      } else {
        markSynced(local.signature)
      }
      setChecked(true)
    } catch {
      // Plan zostaje w przeglądarce. Następna próba za minutę albo po powrocie do karty.
      console.log('[KitchenOS] Plan sync failed')
    } finally {
      busy.current = false
    }
  }, [syncedKey])

  useEffect(() => {
    if (!ready) return
    const check = () => {
      if (document.visibilityState === 'visible') void sync()
    }
    check()
    const timer = window.setInterval(check, CHECK_INTERVAL_MS)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [ready, sync])

  useEffect(() => {
    if (!ready || !checked || synced.current === signature) return
    const timer = window.setTimeout(() => void sync(), SAVE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [checked, ready, signature, sync, syncedKey])
}
