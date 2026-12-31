import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchPlan, savePlan, type PlannerRecipe, type Recipe } from '@/lib/api'
import { decideSync, planFromEntries, planSignature, toPlanEntries } from '@/lib/plan-sync'

const SAVE_DELAY_MS = 800
const CHECK_INTERVAL_MS = 60_000

interface PlanSyncOptions {
  userId: number
  planner: PlannerRecipe[]
  recipes: Recipe[]
  /** Przepisy i plan z przeglądarki są już wczytane. */
  ready: boolean
  onPull: (plan: PlannerRecipe[]) => void
}

/** Trzyma plan tygodnia także na serwerze, żeby widziały go inne urządzenia i ekran domowy. */
export function usePlanSync({ userId, planner, recipes, ready, onPull }: PlanSyncOptions) {
  const syncedKey = `kitchenOS_planner_synced_${userId}`
  const [checked, setChecked] = useState(false)
  const signature = planSignature(planner)
  const latest = useRef({ planner, recipes, signature, onPull })
  latest.current = { planner, recipes, signature, onPull }
  const busy = useRef(false)

  const sync = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const server = toPlanEntries(await fetchPlan())
      // Plan mógł się zmienić w trakcie pobierania, dlatego bierzemy najnowszy.
      const local = latest.current
      const decision = decideSync(local.signature, planSignature(server), localStorage.getItem(syncedKey))
      if (decision === 'push') {
        await savePlan(toPlanEntries(local.planner))
        localStorage.setItem(syncedKey, local.signature)
      } else if (decision === 'pull') {
        const plan = planFromEntries(server, local.recipes)
        const pulled = planSignature(plan)
        localStorage.setItem(syncedKey, pulled)
        if (pulled !== local.signature) local.onPull(plan)
      } else {
        localStorage.setItem(syncedKey, local.signature)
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
    if (!ready || !checked || localStorage.getItem(syncedKey) === signature) return
    const timer = window.setTimeout(() => void sync(), SAVE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [checked, ready, signature, sync, syncedKey])
}
