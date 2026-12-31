import type { PlanEntry } from '@/lib/plan-sync'
import { getCustomRecipeCategoryMap } from '@/lib/custom-recipe-categories'

// Use environment variable, or fallback to same origin for reverse-proxied deployments.
const getApiBaseUrl = () => {
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL
  }
  if (typeof window !== 'undefined') {
    return window.location.origin
  }
  // Server-side fallback
  return 'http://127.0.0.1:8000'
}

const API_BASE_URL = getApiBaseUrl()
const isHttpUrl = (value?: string) => typeof value === 'string' && /^https?:\/\//i.test(value)
const AUTH_TOKEN_KEY = 'kitchenOS_token'

export const getAuthToken = () => {
  if (typeof window === 'undefined') return null
  return localStorage.getItem(AUTH_TOKEN_KEY)
}

export const setAuthToken = (token: string | null) => {
  if (typeof window === 'undefined') return
  if (token) {
    localStorage.setItem(AUTH_TOKEN_KEY, token)
  } else {
    localStorage.removeItem(AUTH_TOKEN_KEY)
  }
}

const emitLogoutEvent = () => {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('kitchenos:logout'))
}

const apiFetch = async (path: string, options: RequestInit = {}) => {
  const headers = new Headers(options.headers ?? {})
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const token = getAuthToken()
  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  })
  if (response.status === 401) {
    setAuthToken(null)
    emitLogoutEvent()
  }
  return response
}

export type RecipeCategory =
  | 'obiady'
  | 'sniadania'
  | 'lunchbox'
  | 'salatki'
  | 'pieczywo'
  | 'desery'
  | 'do_sprawdzenia'
  | 'inne'
export type ServingsUnit = 'servings' | 'people'

export const RECIPE_CATEGORIES: { value: RecipeCategory; label: string }[] = [
  { value: 'obiady', label: 'Obiady' },
  { value: 'sniadania', label: 'Śniadania' },
  { value: 'lunchbox', label: 'Lunchbox' },
  { value: 'salatki', label: 'Sałatki' },
  { value: 'pieczywo', label: 'Pieczywo' },
  { value: 'desery', label: 'Desery' },
  { value: 'do_sprawdzenia', label: 'Do sprawdzenia' },
  { value: 'inne', label: 'Inne' },
]

export interface Recipe {
  id: number
  title: string
  image_url: string
  source_url: string
  base_portions?: number
  servings_unit?: ServingsUnit
  declared_category?: RecipeCategory | null
  yield_display_label?: string | null
  yield_assumption_reason?: string | null
  portion_adjusted_auto?: boolean | null
  portion_adjustment_code?: string | null
  portion_profile?: 'soup' | 'main' | 'dessert_baked' | 'dessert_dense' | 'breakfast_sweet' | 'default' | null
  process_class?: 'batter' | 'hydrate' | 'roast' | 'reduce' | 'unknown' | null
  raw_weight_g?: number | null
  final_weight_estimation_source?: 'deterministic' | 'ai' | 'mixed' | null
  final_weight_confidence?: number | null
  target_portion_weight_g?: number | null
  original_base_portions?: number | null
  total_weight_g?: number | null
  portion_weight_g?: number | null
  piece_weight_g?: number | null
  pan_diameter_min_cm?: number | null
  pan_diameter_max_cm?: number | null
  nutrition_protein_g?: number | null
  nutrition_carbs_g?: number | null
  nutrition_fat_g?: number | null
  nutrition_fiber_g?: number | null
  nutrition_glycemic_load?: number | null
  nutrition_calories_kcal?: number | null
  nutrition_source?: 'page_100g' | 'ai' | 'mixed' | 'fallback' | 'mixed_fallback' | null
  nutrition_confidence_score?: number | null
  nutrition_failure_reason?: string | null
  nutrition_generation_mode?: 'ai' | 'fallback' | 'mixed' | null
  ingredients_customized?: boolean
  category?: RecipeCategory
  rating?: number
  created_at?: string
}

export interface RecipeDetails extends Recipe {
  ingredients: string[]
  instructions: string[]
  servings: number
  prep_time?: string
  cook_time?: string
}

export interface InspireIngredient {
  item: string
  amount?: string
  is_extra?: boolean
}

export interface RecipeIngredientPayload {
  item: string
  amount?: string
}

export interface InspireRecipe {
  title: string
  description?: string
  difficulty?: string
  prep_time?: string
  ingredients: InspireIngredient[]
  instructions: string[]
  tips?: string
}

export interface Stats {
  total_recipes: number
  planned_meals: number
  shopping_items: number
}

export interface AuthUser {
  id: number
  first_name?: string | null
  last_name?: string | null
  email: string
  is_admin: boolean
  is_active: boolean
  created_at: string
  last_login_at?: string | null
}

export interface AuthTokenResponse {
  access_token: string
  token_type: string
  expires_in_days: number
}

export interface GoogleStatus {
  connected: boolean
  calendar_id?: string | null
  calendar_summary?: string | null
}

export interface GoogleAuthUrlResponse {
  url: string
}

export interface GoogleCalendarItem {
  id: string
  summary: string
  primary?: boolean
}

export interface GoogleCalendarListResponse {
  calendars: GoogleCalendarItem[]
}

export interface GoogleSyncEvent {
  recipe_id: number
  date: string
  portions: number
}

export interface GoogleSyncResponse {
  created: number
  deleted: number
  calendar_id: string
}

export interface AdminUserCreateResponse {
  user: AuthUser
  temporary_password?: string | null
}

export interface ParseLogEntry {
  id: number
  owner_id: number
  url: string
  domain?: string | null
  status: string
  error_message?: string | null
  created_at: string
}

export interface DomainStat {
  domain: string
  count: number
}

export interface AdminStatsResponse {
  total_users: number
  active_users_dau: number
  active_users_mau: number
  total_recipes: number
  recipes_with_images: number
  top_domains: DomainStat[]
}

export interface ShoppingItem {
  name: string
  amount: string
  checked?: boolean
}

export interface ShoppingList {
  [category: string]: ShoppingItem[]
}

export interface ShoppingCategory {
  category: string
  items: string[]
}

export interface ShoppingListResponse {
  shopping_list: ShoppingCategory[]
  total_recipes: number
  generated_at: string
  generation_mode?: 'ai' | 'fallback'
  warning?: string | null
}

export interface ShoppingListResult {
  shoppingList: ShoppingList
  generationMode: 'ai' | 'fallback'
  warning: string | null
  generatedAt: string
}

const parseShoppingItem = (item: string): ShoppingItem => {
  const trimmed = item.trim()
  const match = trimmed.match(/^(.*)\(([^)]+)\)\s*$/)
  if (match) {
    return { name: match[1].trim(), amount: match[2].trim() }
  }
  return { name: trimmed, amount: '' }
}

const normalizeShoppingList = (response: ShoppingListResponse): ShoppingList => {
  const list: ShoppingList = {}
  for (const category of response.shopping_list ?? []) {
    if (!category || !category.category) continue
    list[category.category] = (category.items ?? []).map(parseShoppingItem)
  }
  return list
}

export interface PlannerRecipe extends Recipe {
  portions: number
  shopping_multiplier?: number
  assignedDays?: string[]
  assignedDay?: string
}

export async function fetchRecipes(): Promise<Recipe[]> {
  const response = await apiFetch('/api/recipes/available')
  if (!response.ok) {
    throw new Error('Failed to fetch recipes')
  }
  const data = (await response.json()) as Recipe[]
  if (typeof window === 'undefined') return data

  const categoryMap = getCustomRecipeCategoryMap()
  if (!categoryMap || Object.keys(categoryMap).length === 0) return data

  return data.map((recipe) => {
    if (recipe.category) return recipe
    const storedCategory = categoryMap[recipe.id]
    return storedCategory ? { ...recipe, category: storedCategory } : recipe
  })
}

export async function fetchRecipeDetails(id: number): Promise<RecipeDetails> {
  const response = await apiFetch(`/api/recipes/${id}`)
  if (!response.ok) {
    throw new Error('Failed to fetch recipe details')
  }
  return response.json()
}

export async function recalculateRecipeNutrition(id: number): Promise<RecipeDetails> {
  const response = await apiFetch(`/api/recipes/${id}/nutrition/recalculate`, {
    method: 'POST',
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.detail || 'Failed to recalculate recipe nutrition')
  }
  return response.json()
}

export async function updateRecipeIngredients(
  recipeId: number,
  ingredients: RecipeIngredientPayload[]
): Promise<RecipeDetails> {
  const response = await apiFetch(`/api/recipes/${recipeId}`, {
    method: 'PUT',
    body: JSON.stringify({ ingredients }),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.detail || 'Failed to update recipe ingredients')
  }
  return response.json()
}

export async function setRecipeRating(recipeId: number, rating: number): Promise<number> {
  const response = await apiFetch(`/api/recipes/${recipeId}/rating`, {
    method: 'PUT',
    body: JSON.stringify({ rating }),
  })
  if (!response.ok) {
    throw new Error('Failed to update recipe rating')
  }
  const data = (await response.json()) as { rating: number }
  return data.rating
}

export async function fetchStats(): Promise<Stats> {
  const response = await apiFetch('/api/stats')
  if (!response.ok) {
    throw new Error('Failed to fetch stats')
  }
  return response.json()
}

export async function parseRecipe(url: string, declaredCategory?: RecipeCategory): Promise<Recipe> {
  const response = await apiFetch('/api/parse-recipe', {
    method: 'POST',
    body: JSON.stringify({
      url,
      ...(declaredCategory ? { declared_category: declaredCategory } : {}),
    }),
  })
  if (!response.ok) {
    throw new Error('Failed to parse recipe')
  }
  return response.json()
}

export async function fetchPlan(): Promise<unknown> {
  const response = await apiFetch('/api/plan/load')
  if (!response.ok) {
    throw new Error('Failed to load plan')
  }
  return ((await response.json()) as { plan: unknown }).plan
}

export async function savePlan(selections: PlanEntry[]): Promise<void> {
  const response = await apiFetch('/api/plan/save', {
    method: 'POST',
    body: JSON.stringify({ selections }),
  })
  if (!response.ok) {
    throw new Error('Failed to save plan')
  }
}

export async function generateShoppingList(
  recipeIds: number[],
  servings: Record<number, number>
): Promise<ShoppingListResult> {
  const response = await apiFetch('/api/planner/generate', {
    method: 'POST',
    body: JSON.stringify({
      selections: recipeIds.map((id) => ({
        id,
        portions: servings[id] ?? 1,
      })),
    }),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.detail || 'Failed to generate shopping list')
  }
  const data = (await response.json()) as ShoppingListResponse
  return {
    shoppingList: normalizeShoppingList(data),
    generationMode: data.generation_mode === 'fallback' ? 'fallback' : 'ai',
    warning: data.warning ?? null,
    generatedAt: data.generated_at,
  }
}

export async function fetchGoogleStatus(): Promise<GoogleStatus> {
  const response = await apiFetch('/api/google/status')
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(`${response.status}: ${data?.detail || 'Failed to fetch Google status'}`)
  }
  return response.json()
}

export async function fetchGoogleAuthUrl(): Promise<GoogleAuthUrlResponse> {
  const response = await apiFetch('/api/google/oauth/start')
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(`${response.status}: ${data?.detail || 'Failed to start Google OAuth'}`)
  }
  return response.json()
}

export async function fetchGoogleCalendars(): Promise<GoogleCalendarItem[]> {
  const response = await apiFetch('/api/google/calendars')
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(`${response.status}: ${data?.detail || 'Failed to fetch Google calendars'}`)
  }
  const data = (await response.json()) as GoogleCalendarListResponse
  return data.calendars ?? []
}

export async function selectGoogleCalendar(calendar_id: string): Promise<GoogleStatus> {
  const response = await apiFetch('/api/google/calendar/select', {
    method: 'POST',
    body: JSON.stringify({ calendar_id }),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(`${response.status}: ${data?.detail || 'Failed to select Google calendar'}`)
  }
  return response.json()
}

export async function syncGooglePlan(
  calendar_id: string | null,
  events: GoogleSyncEvent[]
): Promise<GoogleSyncResponse> {
  const response = await apiFetch('/api/google/plan/sync', {
    method: 'POST',
    body: JSON.stringify({ calendar_id, events }),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(`${response.status}: ${data?.detail || 'Failed to sync Google Calendar'}`)
  }
  return response.json()
}

export async function deleteRecipe(id: number): Promise<void> {
  const response = await apiFetch(`/api/recipes/${id}`, {
    method: 'DELETE',
  })
  if (!response.ok) {
    throw new Error('Failed to delete recipe')
  }
}

export interface ManualRecipeData {
  content: string
  declared_category?: RecipeCategory
}

export async function addManualRecipe(data: ManualRecipeData): Promise<Recipe> {
  const response = await apiFetch('/api/recipes/custom', {
    method: 'POST',
    body: JSON.stringify({
      content: data.content,
      ...(data.declared_category ? { declared_category: data.declared_category } : {}),
    }),
  })
  if (!response.ok) {
    throw new Error('Failed to add manual recipe')
  }
  return response.json()
}

export async function inspireRecipe(ingredients: string[]): Promise<InspireRecipe> {
  const response = await apiFetch('/api/ai/inspire', {
    method: 'POST',
    body: JSON.stringify(ingredients),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.detail || 'Failed to inspire recipe')
  }
  return response.json()
}

export async function saveInspiredRecipe(
  recipe: InspireRecipe,
  declaredCategory?: RecipeCategory
): Promise<Recipe> {
  const response = await apiFetch('/api/recipes', {
    method: 'POST',
    body: JSON.stringify({
      title: recipe.title,
      ingredients: recipe.ingredients,
      instructions: recipe.instructions,
      description: recipe.description,
      prep_time: recipe.prep_time,
      difficulty: recipe.difficulty,
      base_portions: 1,
      ...(declaredCategory ? { declared_category: declaredCategory } : {}),
    }),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.detail || 'Failed to save recipe')
  }
  return response.json()
}

export async function login(email: string, password: string): Promise<AuthTokenResponse> {
  const response = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.detail || 'Failed to login')
  }
  return response.json()
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  const response = await apiFetch('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({
      current_password: currentPassword,
      new_password: newPassword,
    }),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.detail || 'Failed to change password')
  }
}

export async function deleteAccount(password: string): Promise<void> {
  const response = await apiFetch('/api/auth/delete-account', {
    method: 'POST',
    body: JSON.stringify({ password }),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.detail || 'Failed to delete account')
  }
}

export async function registerAccount(payload: {
  first_name: string
  last_name: string
  email: string
  password: string
}): Promise<AuthUser> {
  const response = await apiFetch('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.detail || 'Failed to register')
  }
  return response.json()
}

export async function fetchMe(): Promise<AuthUser> {
  const response = await apiFetch('/api/auth/me')
  if (!response.ok) {
    throw new Error('Failed to fetch user')
  }
  return response.json()
}

export async function bootstrapAdmin(email: string, password: string, token?: string): Promise<AuthUser> {
  const response = await apiFetch('/api/auth/bootstrap', {
    method: 'POST',
    body: JSON.stringify({ email, password, token }),
  })
  if (!response.ok) {
    throw new Error('Failed to bootstrap admin')
  }
  return response.json()
}

export async function fetchAdminUsers(): Promise<AuthUser[]> {
  const response = await apiFetch('/api/admin/users')
  if (!response.ok) {
    throw new Error('Failed to fetch users')
  }
  return response.json()
}

export async function createAdminUser(payload: {
  email: string
  password?: string
  is_admin?: boolean
}): Promise<AdminUserCreateResponse> {
  const response = await apiFetch('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    throw new Error('Failed to create user')
  }
  return response.json()
}

export async function updateAdminUser(
  userId: number,
  payload: { is_active?: boolean; is_admin?: boolean }
): Promise<AuthUser> {
  const response = await apiFetch(`/api/admin/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    throw new Error('Failed to update user')
  }
  return response.json()
}

export async function resetAdminUserPassword(userId: number): Promise<{ user_id: number; temporary_password: string }> {
  const response = await apiFetch(`/api/admin/users/${userId}/reset-password`, {
    method: 'POST',
  })
  if (!response.ok) {
    throw new Error('Failed to reset password')
  }
  return response.json()
}

export async function deleteAdminUser(userId: number): Promise<void> {
  const response = await apiFetch(`/api/admin/users/${userId}`, {
    method: 'DELETE',
  })
  if (!response.ok) {
    throw new Error('Failed to delete user')
  }
}

export async function fetchAdminStats(): Promise<AdminStatsResponse> {
  const response = await apiFetch('/api/admin/stats')
  if (!response.ok) {
    throw new Error('Failed to fetch admin stats')
  }
  return response.json()
}

export async function fetchParseLogs(limit = 100): Promise<ParseLogEntry[]> {
  const response = await apiFetch(`/api/admin/parse-logs?limit=${limit}`)
  if (!response.ok) {
    throw new Error('Failed to fetch parse logs')
  }
  return response.json()
}
