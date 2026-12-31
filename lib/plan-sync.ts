import type { PlannerRecipe, Recipe } from '@/lib/api'

/** Tyle z planu trafia na serwer. Resztę przepisu serwer już ma. */
export interface PlanEntry {
  id: number
  assignedDays: string[]
  shopping_multiplier: number
}

const toEntry = (value: unknown): PlanEntry | null => {
  if (!value || typeof value !== 'object') return null
  const item = value as Partial<PlannerRecipe>
  if (typeof item.id !== 'number') return null
  const days = Array.isArray(item.assignedDays) ? item.assignedDays : item.assignedDay ? [item.assignedDay] : []
  const multiplier = Math.round(Number(item.shopping_multiplier ?? 1))
  return {
    id: item.id,
    assignedDays: Array.from(new Set(days.map(String))).sort(),
    shopping_multiplier: multiplier >= 1 ? multiplier : 1,
  }
}

export const toPlanEntries = (plan: unknown): PlanEntry[] =>
  (Array.isArray(plan) ? plan : [])
    .map(toEntry)
    .filter((entry): entry is PlanEntry => entry !== null)
    .sort((a, b) => a.id - b.id)

export const planSignature = (plan: unknown) => JSON.stringify(toPlanEntries(plan))

const EMPTY = planSignature([])

/**
 * Porównuje plan w przeglądarce, plan na serwerze i ostatni plan, który był w obu miejscach.
 * Urządzenie bez własnych zmian przyjmuje plan z serwera, więc stary plan nie nadpisze nowszego.
 */
export const decideSync = (local: string, server: string, synced: string | null): 'same' | 'pull' | 'push' => {
  if (local === server) return 'same'
  if (synced === null) return server === EMPTY ? 'push' : 'pull'
  return local === synced ? 'pull' : 'push'
}

export const unknownIds = (entries: PlanEntry[], recipes: Recipe[]) => {
  const known = new Set(recipes.map((recipe) => recipe.id))
  return entries.map((entry) => entry.id).filter((id) => !known.has(id))
}

export const planFromEntries = (entries: PlanEntry[], recipes: Recipe[]): PlannerRecipe[] => {
  const byId = new Map(recipes.map((recipe) => [recipe.id, recipe]))
  return entries.flatMap((entry) => {
    const recipe = byId.get(entry.id)
    if (!recipe) return []
    return [
      {
        ...recipe,
        portions: Math.max(1, Math.round(recipe.base_portions ?? 1)),
        shopping_multiplier: entry.shopping_multiplier,
        assignedDays: entry.assignedDays,
      },
    ]
  })
}
