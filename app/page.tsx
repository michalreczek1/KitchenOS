'use client'

import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import useSWR from 'swr'
import { Navigation } from '@/components/navigation'
import { ToastProvider, useToast } from '@/components/toast-provider'
import { AuthProvider, useAuth } from '@/components/auth-provider'
import { LoginScreen } from '@/components/login-screen'
import { LandingPage } from '@/components/landing-page'
import { DashboardView } from '@/components/views/dashboard-view'
import { RecipesView } from '@/components/views/recipes-view'
import { AddRecipeView } from '@/components/views/add-recipe-view'
import { PlannerView } from '@/components/views/planner-view'
import { ShoppingView } from '@/components/views/shopping-view'
import { AdminView } from '@/components/views/admin-view'
import { InspirationsView } from '@/components/views/inspirations-view'
import {
  fetchRecipes,
  fetchStats,
  generateShoppingList,
  deleteRecipe,
  setRecipeRating,
  type Recipe,
  type Stats,
  type PlannerRecipe,
  type ShoppingList,
  type AuthUser,
} from '@/lib/api'
import { removeCustomRecipeCategory } from '@/lib/custom-recipe-categories'
import { usePlanSync } from '@/hooks/use-plan-sync'

const SHOPPING_LIST_STORAGE_KEY = 'kitchenOS_shopping_list'
const SHOPPING_META_STORAGE_KEY = 'kitchenOS_shopping_meta'
const PLANNER_STORAGE_KEY = 'kitchenOS_planner'
const PLANNER_MIN_PORTIONS = 1
const PLANNER_MAX_PORTIONS = 500

const clampPortions = (value: number, fallback = PLANNER_MIN_PORTIONS) => {
  if (!Number.isFinite(value)) return fallback
  const normalized = Math.round(value)
  if (normalized < PLANNER_MIN_PORTIONS) return fallback
  return Math.min(PLANNER_MAX_PORTIONS, normalized)
}

const getBasePortions = (recipe: Pick<Recipe, 'base_portions'> | Pick<PlannerRecipe, 'base_portions'>) =>
  clampPortions(recipe.base_portions ?? PLANNER_MIN_PORTIONS)

const getMaxShoppingMultiplier = (basePortions: number) => {
  const normalizedBase = clampPortions(basePortions)
  return Math.max(1, Math.floor(PLANNER_MAX_PORTIONS / normalizedBase))
}

const clampShoppingMultiplier = (value: number, basePortions: number, fallback = 1) => {
  if (!Number.isFinite(value)) return fallback
  const normalized = Math.round(value)
  if (normalized < 1) return fallback
  return Math.min(getMaxShoppingMultiplier(basePortions), normalized)
}


type ShoppingListMeta = {
  signature: string
  generatedAt: string
  isStale: boolean
}

const normalizeAssignedDays = (recipe: PlannerRecipe) => {
  const days = Array.isArray(recipe.assignedDays)
    ? recipe.assignedDays
    : recipe.assignedDay
      ? [recipe.assignedDay]
      : []
  return Array.from(new Set(days)).sort()
}

const buildPlannerSignature = (recipes: PlannerRecipe[]) => {
  if (!recipes.length) return ''
  const payload = recipes
    .map((recipe) => ({
      id: recipe.id,
      shoppingMultiplier: clampShoppingMultiplier(recipe.shopping_multiplier ?? 1, getBasePortions(recipe)),
      days: normalizeAssignedDays(recipe),
    }))
    .sort((a, b) => a.id - b.id)
  return JSON.stringify(payload)
}

const reconcilePlannerRecipes = (
  planner: PlannerRecipe[],
  recipes: Recipe[]
): { next: PlannerRecipe[]; removedCount: number; changed: boolean } => {
  if (planner.length === 0) {
    return { next: planner, removedCount: 0, changed: false }
  }
  const recipeById = new Map(recipes.map((recipe) => [recipe.id, recipe]))
  const next: PlannerRecipe[] = []
  let removedCount = 0
  let changed = false
  for (const planned of planner) {
    const liveRecipe = recipeById.get(planned.id)
    if (!liveRecipe) {
      removedCount += 1
      changed = true
      continue
    }
    const assignedDays = normalizeAssignedDays(planned)
    const basePortions = getBasePortions(liveRecipe)
    const legacyPortions = clampPortions(planned.portions ?? basePortions, basePortions)
    const inferredMultiplier = clampShoppingMultiplier(
      Math.round(legacyPortions / basePortions),
      basePortions
    )
    const shoppingMultiplier = clampShoppingMultiplier(
      planned.shopping_multiplier ?? inferredMultiplier,
      basePortions
    )
    const merged: PlannerRecipe = {
      ...liveRecipe,
      portions: basePortions,
      shopping_multiplier: shoppingMultiplier,
      assignedDays,
    }
    if (
      planned.title !== merged.title ||
      planned.image_url !== merged.image_url ||
      planned.source_url !== merged.source_url ||
      planned.category !== merged.category ||
      planned.rating !== merged.rating ||
      planned.portions !== merged.portions ||
      planned.shopping_multiplier !== merged.shopping_multiplier ||
      JSON.stringify(normalizeAssignedDays(planned)) !== JSON.stringify(assignedDays)
    ) {
      changed = true
    }
    next.push(merged)
  }
  if (!changed && next.length !== planner.length) {
    changed = true
  }

  return { next, removedCount, changed }
}

type View = 'dashboard' | 'recipes' | 'add' | 'planner' | 'shopping' | 'inspiracje' | 'admin'

function KitchenOSApp({ user, onLogout }: { user: AuthUser; onLogout: () => void }) {
  const [currentView, setCurrentView] = useState<View>('dashboard')
  const [plannerRecipes, setPlannerRecipes] = useState<PlannerRecipe[]>([])
  const [isPlannerLoaded, setIsPlannerLoaded] = useState(false)
  const [shoppingList, setShoppingList] = useState<ShoppingList | null>(null)
  const [shoppingListMeta, setShoppingListMeta] = useState<ShoppingListMeta | null>(null)
  const [isGeneratingList, setIsGeneratingList] = useState(false)
  const [nextAutoRetryAt, setNextAutoRetryAt] = useState<number | null>(null)
  const lastAutoRequestSignature = useRef<string | null>(null)
  const { showToast } = useToast()
  const plannerStorageKey = `${PLANNER_STORAGE_KEY}_${user.id}`
  const shoppingListStorageKey = `${SHOPPING_LIST_STORAGE_KEY}_${user.id}`
  const shoppingMetaStorageKey = `${SHOPPING_META_STORAGE_KEY}_${user.id}`

  // Fetch recipes
  const {
    data: recipes = [],
    isLoading: isLoadingRecipes,
    mutate: mutateRecipes,
    error: recipesError,
  } = useSWR(user ? 'recipes' : null, fetchRecipes, {
    onError: () => showToast('Nie udało się pobrać przepisów', 'error'),
    revalidateOnFocus: false,
  })

  useEffect(() => {
    const handleCategoriesUpdate = () => mutateRecipes()
    window.addEventListener('kitchenos:categories', handleCategoriesUpdate)
    return () => window.removeEventListener('kitchenos:categories', handleCategoriesUpdate)
  }, [mutateRecipes])

  // Fetch stats
  const {
    data: stats,
    isLoading: isLoadingStats,
    mutate: mutateStats,
  } = useSWR<Stats>(user ? 'stats' : null, fetchStats, {
    onError: () => console.log('[v0] Failed to fetch stats'),
    revalidateOnFocus: false,
  })

  // Load planner from localStorage on mount
  useEffect(() => {
    const savedPlanner = localStorage.getItem(plannerStorageKey)
    if (savedPlanner) {
      try {
        const parsed = JSON.parse(savedPlanner) as PlannerRecipe[]
        if (Array.isArray(parsed)) {
          const normalized = parsed.map((recipe) => {
            const assignedDays =
              Array.isArray(recipe.assignedDays) && recipe.assignedDays.length > 0
                ? recipe.assignedDays
                : recipe.assignedDay
                  ? [recipe.assignedDay]
                  : []
            const basePortions = getBasePortions(recipe)
            const legacyPortions = clampPortions(recipe.portions ?? basePortions, basePortions)
            const inferredMultiplier = clampShoppingMultiplier(
              Math.round(legacyPortions / basePortions),
              basePortions
            )
            const shoppingMultiplier = clampShoppingMultiplier(
              recipe.shopping_multiplier ?? inferredMultiplier,
              basePortions
            )
            return {
              ...recipe,
              portions: basePortions,
              shopping_multiplier: shoppingMultiplier,
              assignedDays,
            }
          })
          setPlannerRecipes(normalized)
        }
      } catch {
        console.log('[v0] Failed to load planner from localStorage')
      }
    }
    setIsPlannerLoaded(true)
  }, [plannerStorageKey])

  useEffect(() => {
    if (isLoadingRecipes || recipesError || plannerRecipes.length === 0) return
    const { next, removedCount, changed } = reconcilePlannerRecipes(plannerRecipes, recipes)
    if (!changed) return
    setPlannerRecipes(next)
    if (removedCount > 0) {
      showToast(
        `Usunieto ${removedCount} niedostepnych ${removedCount === 1 ? 'przepis' : 'przepisow'} z planera`,
        'info'
      )
    }
  }, [isLoadingRecipes, plannerRecipes, recipes, recipesError, showToast])

  useEffect(() => {
    const savedList = localStorage.getItem(shoppingListStorageKey)
    const savedMeta = localStorage.getItem(shoppingMetaStorageKey)
    if (!savedList || !savedMeta) return
    try {
      const parsedList = JSON.parse(savedList) as ShoppingList
      const parsedMeta = JSON.parse(savedMeta) as { signature: string; generatedAt: string }
      if (parsedList && parsedMeta?.signature) {
        setShoppingList(parsedList)
        setShoppingListMeta({
          signature: parsedMeta.signature,
          generatedAt: parsedMeta.generatedAt,
          isStale: false,
        })
      }
    } catch {
      console.log('[v0] Failed to load shopping list from localStorage')
    }
  }, [shoppingListStorageKey, shoppingMetaStorageKey])

  // Save planner to localStorage when it changes
  useEffect(() => {
    // Before the first load the state is empty and would erase the saved plan.
    if (!isPlannerLoaded) return
    localStorage.setItem(plannerStorageKey, JSON.stringify(plannerRecipes))
  }, [isPlannerLoaded, plannerRecipes, plannerStorageKey])

  usePlanSync({
    userId: user.id,
    planner: plannerRecipes,
    recipes,
    ready: isPlannerLoaded && !isLoadingRecipes && !recipesError,
    refreshRecipes: async () => {
      const fresh = await fetchRecipes()
      await mutateRecipes(fresh, { revalidate: false })
      return fresh
    },
    onPull: setPlannerRecipes,
  })

  useEffect(() => {
    if (shoppingList && shoppingListMeta) {
      localStorage.setItem(shoppingListStorageKey, JSON.stringify(shoppingList))
      localStorage.setItem(
        shoppingMetaStorageKey,
        JSON.stringify({
          signature: shoppingListMeta.signature,
          generatedAt: shoppingListMeta.generatedAt,
        })
      )
      return
    }
    localStorage.removeItem(shoppingListStorageKey)
    localStorage.removeItem(shoppingMetaStorageKey)
  }, [shoppingList, shoppingListMeta, shoppingListStorageKey, shoppingMetaStorageKey])

  // Add recipe to planner
  const handleAddToPlanner = useCallback((recipe: Recipe) => {
    setPlannerRecipes((prev) => {
      if (prev.find((r) => r.id === recipe.id)) {
        return prev
      }
      const basePortions = getBasePortions(recipe)
      return [...prev, { ...recipe, portions: basePortions, shopping_multiplier: 1, assignedDays: [] }]
    })
    showToast('Dodano do planera!', 'success')
  }, [showToast])

  // Update shopping multiplier
  const handleUpdateShoppingMultiplier = useCallback((id: number, shoppingMultiplier: number) => {
    setPlannerRecipes((prev) =>
      prev.map((recipe) => {
        if (recipe.id !== id) return recipe
        const basePortions = getBasePortions(recipe)
        return {
          ...recipe,
          portions: basePortions,
          shopping_multiplier: clampShoppingMultiplier(shoppingMultiplier, basePortions),
        }
      })
    )
  }, [])

  // Remove from planner
  const handleRemoveFromPlanner = useCallback((id: number, day?: string) => {
    setPlannerRecipes((prev) =>
      prev.flatMap((recipe) => {
        if (recipe.id !== id) return [recipe]
        if (!day) {
          return []
        }
        const currentDays =
          Array.isArray(recipe.assignedDays) && recipe.assignedDays.length > 0
            ? recipe.assignedDays
            : recipe.assignedDay
              ? [recipe.assignedDay]
              : []
        const nextDays = currentDays.filter((value) => value !== day)
        if (nextDays.length === 0) {
          return []
        }
        return [{ ...recipe, assignedDays: nextDays }]
      })
    )
    showToast(day ? `Usunięto z dnia: ${day}` : 'Usunięto z planera', 'info')
  }, [showToast])

  // Assign recipe to a day
  const handleAssignDay = useCallback((recipeId: number, day: string) => {
    let action: 'add' | 'remove' = 'add'
    setPlannerRecipes((prev) =>
      prev.map((r) => {
        if (r.id !== recipeId) return r
        const currentDays =
          Array.isArray(r.assignedDays) && r.assignedDays.length > 0
            ? r.assignedDays
            : r.assignedDay
              ? [r.assignedDay]
              : []
        const exists = currentDays.includes(day)
        const nextDays = exists
          ? currentDays.filter((d) => d !== day)
          : [...currentDays, day]
        action = exists ? 'remove' : 'add'
        return { ...r, assignedDays: nextDays }
      })
    )
    showToast(
      action === 'add' ? `Dodano do dnia: ${day}` : `Usunięto z dnia: ${day}`,
      'success'
    )
  }, [showToast])

  // Delete recipe
  const handleDeleteRecipe = useCallback(async (id: number) => {
    try {
      await deleteRecipe(id)
      removeCustomRecipeCategory(id)
      mutateRecipes()
      mutateStats()
      setPlannerRecipes((prev) => prev.filter((r) => r.id !== id))
      showToast('Przepis usunięty', 'success')
    } catch {
      showToast('Nie udało się usunąć przepisu', 'error')
    }
  }, [mutateRecipes, mutateStats, showToast])

  // Handle recipe added
  const handleRecipeAdded = useCallback((recipe: Recipe) => {
    mutateRecipes(
      (prev) => {
        if (!prev) return [recipe]
        const withoutDuplicate = prev.filter((item) => item.id !== recipe.id)
        return [recipe, ...withoutDuplicate]
      },
      { revalidate: true }
    )
    mutateStats()
    console.log('[v0] Recipe added:', recipe.title)
  }, [mutateRecipes, mutateStats])

  const handleRecipeUpdated = useCallback((updatedRecipe: Recipe) => {
    mutateRecipes(
      (prev) =>
        prev
          ? prev.map((recipe) =>
              recipe.id === updatedRecipe.id
                ? { ...recipe, ...updatedRecipe, category: updatedRecipe.category ?? recipe.category }
                : recipe
            )
          : prev,
      { revalidate: false }
    )
    setPlannerRecipes((prev) =>
      prev.map((recipe) =>
        recipe.id === updatedRecipe.id
          ? {
              ...recipe,
              ...updatedRecipe,
              category: updatedRecipe.category ?? recipe.category,
              assignedDays: recipe.assignedDays,
              assignedDay: recipe.assignedDay,
              shopping_multiplier: recipe.shopping_multiplier,
              portions: recipe.portions,
            }
          : recipe
      )
    )
  }, [mutateRecipes])

  const handleRateRecipe = useCallback(
    async (id: number, rating: number) => {
      try {
        await setRecipeRating(id, rating)
        mutateRecipes(
          (prev) => (prev ? prev.map((recipe) => (recipe.id === id ? { ...recipe, rating } : recipe)) : prev),
          { revalidate: false }
        )
        showToast('Ocena zapisana', 'success')
      } catch {
        showToast('Nie udało się zapisać oceny', 'error')
      }
    },
    [mutateRecipes, showToast]
  )

  const plannerSignature = useMemo(
    () => buildPlannerSignature(plannerRecipes),
    [plannerRecipes]
  )

  // Generate shopping list
  const handleGenerateShoppingList = useCallback(async (options?: { silent?: boolean }) => {
    if (plannerRecipes.length === 0) return
    setIsGeneratingList(true)
    try {
      const servings = plannerRecipes.reduce((acc, recipe) => {
        const dayCount = recipe.assignedDays && recipe.assignedDays.length > 0 ? recipe.assignedDays.length : 1
        const basePortions = getBasePortions(recipe)
        const shoppingMultiplier = clampShoppingMultiplier(recipe.shopping_multiplier ?? 1, basePortions)
        const requestedPortions = basePortions * shoppingMultiplier * dayCount
        acc[recipe.id] = (acc[recipe.id] ?? 0) + requestedPortions
        return acc
      }, {} as Record<number, number>)
      const recipeIds = Object.keys(servings).map((id) => Number(id))
      const result = await generateShoppingList(recipeIds, servings)
      setShoppingList(result.shoppingList)
      const generatedAt = result.generatedAt || new Date().toISOString()
      const signature = buildPlannerSignature(plannerRecipes)
      setShoppingListMeta({ signature, generatedAt, isStale: false })
      setNextAutoRetryAt(null)
      if (!options?.silent) {
        setCurrentView('shopping')
        if (result.generationMode === 'fallback') {
          showToast(
            result.warning || 'Lista zakupow wygenerowana w trybie awaryjnym (bez AI), sprawdz ilosci.',
            'info'
          )
        } else {
          showToast('Lista zakupow wygenerowana!', 'success')
        }
      }
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Nie udalo sie wygenerowac listy'
      if (message.includes('Nie znaleziono przepis')) {
        mutateRecipes()
      }
      if (options?.silent) {
        lastAutoRequestSignature.current = null
        setNextAutoRetryAt(Date.now() + 5000)
      }
      if (!options?.silent) {
        showToast(message, 'error')
      }
    } finally {
      setIsGeneratingList(false)
    }
  }, [mutateRecipes, plannerRecipes, showToast])

  useEffect(() => {
    if (plannerRecipes.length === 0) {
      if (shoppingList) {
        setShoppingList(null)
        setShoppingListMeta(null)
      }
      lastAutoRequestSignature.current = null
      return
    }

    if (!plannerSignature) return

    if (nextAutoRetryAt && nextAutoRetryAt > Date.now()) {
      const retryTimeout = setTimeout(() => {
        setNextAutoRetryAt(null)
      }, Math.max(1, nextAutoRetryAt - Date.now()))
      return () => clearTimeout(retryTimeout)
    }

    const isUpToDate =
      !!shoppingList &&
      shoppingListMeta?.signature === plannerSignature &&
      shoppingListMeta?.isStale === false

    if (isUpToDate) return

    if (shoppingList && shoppingListMeta?.signature !== plannerSignature && !shoppingListMeta?.isStale) {
      setShoppingListMeta((prev) =>
        prev ? { ...prev, isStale: true } : prev
      )
    }

    if (isGeneratingList) return

    if (lastAutoRequestSignature.current === plannerSignature) return
    lastAutoRequestSignature.current = plannerSignature

    const timeout = setTimeout(() => {
      handleGenerateShoppingList({ silent: true })
    }, 600)

    return () => clearTimeout(timeout)
  }, [
    plannerSignature,
    plannerRecipes.length,
    shoppingList,
    shoppingListMeta?.signature,
    shoppingListMeta?.isStale,
    nextAutoRetryAt,
    isGeneratingList,
    handleGenerateShoppingList,
  ])

  useEffect(() => {
    if (
      shoppingListMeta?.isStale &&
      shoppingListMeta.signature === plannerSignature
    ) {
      setShoppingListMeta((prev) => (prev ? { ...prev, isStale: false } : prev))
    }
  }, [plannerSignature, shoppingListMeta?.isStale, shoppingListMeta?.signature])

  const plannerRecipeIds = plannerRecipes.map((r) => r.id)

  // Dashboard counters should update immediately based on current in-app state
  // (planner is localStorage-backed; shopping list is generated on demand / auto-refresh).
  const plannedMealsCount = useMemo(() => {
    return plannerRecipes.reduce((acc, recipe) => {
      const dayCount = recipe.assignedDays && recipe.assignedDays.length > 0 ? recipe.assignedDays.length : 1
      return acc + dayCount
    }, 0)
  }, [plannerRecipes])

  const shoppingItemsCount = useMemo(() => {
    if (!shoppingList) return 0
    return Object.values(shoppingList).reduce((acc, items) => {
      return acc + items.filter((item) => !item.checked).length
    }, 0)
  }, [shoppingList])

  const dashboardStats = useMemo<Stats>(() => {
    return {
      total_recipes: stats?.total_recipes ?? recipes.length,
      planned_meals: plannedMealsCount,
      shopping_items: shoppingItemsCount,
    }
  }, [plannedMealsCount, shoppingItemsCount, recipes.length, stats?.total_recipes])

  const recentRecipes = useMemo(() => {
    const sorted = [...recipes].sort((a, b) => {
      if (a.created_at && b.created_at) {
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      }
      return (b.id ?? 0) - (a.id ?? 0)
    })
    return sorted.slice(0, 6)
  }, [recipes])

  useEffect(() => {
    if (currentView === 'admin' && !user.is_admin) {
      setCurrentView('dashboard')
    }
  }, [currentView, user.is_admin])

  return (
    <div className="min-h-screen bg-background">
      <Navigation
        currentView={currentView}
        onViewChange={setCurrentView}
        plannerCount={plannerRecipes.length}
        isAdmin={user.is_admin}
        userEmail={user.email}
        onLogout={onLogout}
      />

      <main className="pb-24 md:ml-64 md:pb-8">
        <div
          className={`mx-auto p-4 pt-6 md:p-8 ${
            currentView === 'planner' ? 'max-w-[1600px]' : 'max-w-6xl'
          }`}
        >
          {currentView === 'dashboard' && (
            <DashboardView
              stats={dashboardStats}
              recentRecipes={recentRecipes}
              isLoading={isLoadingStats || isLoadingRecipes}
              onViewRecipes={() => setCurrentView('recipes')}
              onRecipeAdded={handleRecipeAdded}
              onAddToPlanner={handleAddToPlanner}
              onDeleteRecipe={handleDeleteRecipe}
              plannerRecipeIds={plannerRecipeIds}
              onRecipeUpdated={handleRecipeUpdated}
            />
          )}

          {currentView === 'recipes' && (
            <RecipesView
              recipes={recipes}
              isLoading={isLoadingRecipes}
              plannerRecipeIds={plannerRecipeIds}
              onAddToPlanner={handleAddToPlanner}
              onDeleteRecipe={handleDeleteRecipe}
              onRateRecipe={handleRateRecipe}
              onRecipeUpdated={handleRecipeUpdated}
            />
          )}

          {currentView === 'add' && (
            <AddRecipeView onRecipeAdded={handleRecipeAdded} />
          )}

          {currentView === 'planner' && (
            <PlannerView
              plannerRecipes={plannerRecipes}
              onUpdateShoppingMultiplier={handleUpdateShoppingMultiplier}
              onRemoveFromPlanner={handleRemoveFromPlanner}
              onGenerateShoppingList={handleGenerateShoppingList}
              isGenerating={isGeneratingList}
              onAssignDay={handleAssignDay}
            />
          )}

          {currentView === 'shopping' && (
            <ShoppingView
              shoppingList={shoppingList}
              onRefresh={handleGenerateShoppingList}
              isLoading={isGeneratingList}
              listSignature={shoppingListMeta?.signature ?? null}
              isStale={shoppingListMeta?.isStale ?? false}
              userId={user.id}
            />
          )}

          {currentView === 'inspiracje' && (
            <InspirationsView onRecipeSaved={handleRecipeAdded} />
          )}

          {currentView === 'admin' && user.is_admin && <AdminView />}
        </div>
      </main>
    </div>
  )
}

function AppWithAuth() {
  const { user, isLoading, logout } = useAuth()
  const [showLogin, setShowLogin] = useState(false)

  useEffect(() => {
    setShowLogin(new URLSearchParams(window.location.search).has('login'))
  }, [])

  if (isLoading) {
    return <LandingPage />
  }

  if (!user) {
    return showLogin ? <LoginScreen /> : <LandingPage />
  }

  return <KitchenOSApp key={user.id} user={user} onLogout={logout} />
}

export default function Home() {
  return (
    <AuthProvider>
      <ToastProvider>
        <AppWithAuth />
      </ToastProvider>
    </AuthProvider>
  )
}
