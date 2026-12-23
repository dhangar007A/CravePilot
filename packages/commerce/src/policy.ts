import type { z } from 'zod'
import { errorCode, type Constraints, type Dish, type Profile, type Restaurant } from '../../contracts/src/index.js'

type Code = z.infer<typeof errorCode>
export class CommerceError extends Error {
  constructor(readonly code: Code, message: string) { super(message) }
}

export function requireRule(ok: unknown, code: Code, message: string): asserts ok {
  if (!ok) throw new CommerceError(code, message)
}

export function travelMinutes(from: Pick<Profile, 'lat' | 'lng'>, to: Pick<Restaurant, 'lat' | 'lng'>) {
  const radians = Math.PI / 180
  const a = Math.sin((to.lat - from.lat) * radians / 2) ** 2
    + Math.cos(from.lat * radians) * Math.cos(to.lat * radians)
    * Math.sin((to.lng - from.lng) * radians / 2) ** 2
  const km = 2 * 6371 * Math.asin(Math.sqrt(Math.min(a, 1)))
  return Math.ceil(km * 60 / 20)
}

const diets = ['jain', 'veg', 'eggetarian', 'nonveg'] as const
export function tighten(previous: Constraints, request: Constraints): Constraints {
  const result: Constraints = { ...previous }
  if (request.diet && (!previous.diet || diets.indexOf(request.diet) < diets.indexOf(previous.diet))) {
    result.diet = request.diet
  }
  if (request.exclude_allergens) {
    result.exclude_allergens = [...new Set([...(previous.exclude_allergens ?? []), ...request.exclude_allergens])].sort()
  }
  if (request.min_spice !== undefined) result.min_spice = Math.max(previous.min_spice ?? 0, request.min_spice)
  for (const field of ['max_spice', 'max_eta_minutes', 'max_total'] as const) {
    if (request[field] !== undefined) result[field] = Math.min(previous[field] ?? Infinity, request[field])
  }
  requireRule((result.min_spice ?? 0) <= (result.max_spice ?? 5), 'CONSTRAINT_CONFLICT', 'Spice range has no overlap.')
  return result
}

export function budget(user: Profile, rules: Constraints) {
  return Math.min(user.budget, rules.max_total ?? Infinity)
}

function permits(diet: Profile['diet'], dish: Dish) {
  switch (diet) {
    case 'jain': return dish.veg_type === 'veg' && dish.jain_friendly
    case 'veg': return dish.veg_type === 'veg'
    case 'eggetarian': return dish.veg_type === 'veg' || dish.veg_type === 'egg'
    case 'nonveg': return ['veg', 'egg', 'nonveg'].includes(dish.veg_type)
    default: return false
  }
}

export function blocked(user: Profile, rules: Constraints, dish: Dish, eta: number): Code | null {
  if (!Array.isArray(dish.allergens) || !Array.isArray(user.allergens)
    || dish.allergens.some(a => user.allergens.includes(a) || rules.exclude_allergens?.includes(a))) {
    return 'ALLERGEN_CONFLICT'
  }
  if (!permits(user.diet, dish) || (rules.diet && !permits(rules.diet, dish))) return 'DIET_CONFLICT'
  if (eta > (rules.max_eta_minutes ?? Infinity) || dish.spice_level < (rules.min_spice ?? 0)
    || dish.spice_level > (rules.max_spice ?? 5)) return 'CONSTRAINT_CONFLICT'
  return null
}
