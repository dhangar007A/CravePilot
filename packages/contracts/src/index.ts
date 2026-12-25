import { z } from 'zod'

export const city = z.enum(['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'])
export const diet = z.enum(['veg', 'jain', 'eggetarian', 'nonveg'])
export const allergen = z.enum(['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'])
const allergens = z.array(allergen)
const profileAllergens = z.array(z.preprocess(value => {
  if (typeof value !== 'string') return value
  const normalized = value.trim().toLowerCase().replace(/[ -]+/g, '_')
  switch (normalized) {
    case 'peanuts': return 'peanut'
    case 'tree_nuts': return 'tree_nut'
    case 'eggs': return 'egg'
    case 'milk': return 'dairy'
    case 'soya': return 'soy'
    default: return normalized
  }
}, allergen)).transform(values => [...new Set(values)])
export const restaurantId = z.string().regex(/^R[0-9]{3}$/)
export const dishId = z.string().regex(/^D[0-9]{4}$/)
const price = z.int().positive().max(2_147_483_647)
const spice = z.int().min(0).max(5)
const rating = z.number().min(0).max(5)
const revision = z.int().nonnegative()
const text = z.string().trim().min(1).max(200)
export const coordinates = {
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
}
export const evalProfile = z.strictObject({ city, diet, allergens: profileAllergens, budget: price.default(500) })
export const profile = evalProfile.extend({ address: text, ...coordinates })
export type Profile = z.infer<typeof profile>
export const restaurant = z.strictObject({
  id: restaurantId, name: text, city, cuisine: text, rating, is_open: z.boolean(),
  price_band: z.int().min(1).max(4), open_hours: text,
})
export const seedRestaurant = restaurant.extend({ description: z.string(), ...coordinates })
export const dish = z.strictObject({
  id: dishId, restaurant_id: restaurantId, name: text,
  veg_type: z.enum(['veg', 'egg', 'nonveg']), jain_friendly: z.boolean(),
  spice_level: spice, allergens, price, prep_minutes: z.int().positive(), rating,
})
export type Dish = z.infer<typeof dish>
export type Restaurant = z.infer<typeof seedRestaurant>
const timedDish = dish.extend({ eta_minutes: price, previous_orders: price.optional() })
export const meal = z.enum(['breakfast','lunch','snack','dinner','late night'])
export type Meal = z.infer<typeof meal>
export function mealAt(ms:number): Meal {
  const hour = new Date(ms + 330*60000).getUTCHours()
  if (hour < 6 || hour >= 23) return 'late night'
  if (hour < 11) return 'breakfast'
  if (hour < 16) return 'lunch'
  return hour < 19 ? 'snack' : 'dinner'
}
const filters = {
  min_spice: spice.optional(), max_spice: spice.optional(), max_eta_minutes: price.optional(),
  exclude_allergens: allergens.optional(), diet: diet.optional(),
}
export const constraints = z.strictObject({ ...filters, max_total: price.optional() })
export type Constraints = z.infer<typeof constraints>
const menuFilters = {
  ...filters, max_price: price.optional(), veg: z.boolean().optional(), query: text.optional(),
}
const edit = { expected_revision: revision.optional(), constraints: constraints.optional() }
const quantity = z.int().positive().max(1000)
export const inputs = {
  search_restaurants: z.strictObject({
    ...menuFilters, city: city.optional(), cuisine: text.optional(), min_rating: rating.optional(),
    dish_queries: z.array(z.string().trim().min(1).max(80)).min(2).max(6).optional()
      .describe('Require every dish at one restaurant. Returns the lowest priced eligible match per term, in order.'),
    sort_by: z.enum(['price','eta','rating']).optional().describe('Lowest INR price, shortest ETA in minutes, or highest dish rating first.'),
    preference: z.enum(['usual','last','now',...meal.options]).optional()
      .describe('usual and last restrict to your delivered dishes. now ranks by India time. Named meals prefer suitable dishes.'),
    limit: z.int().min(1).max(20).optional(), cursor: z.string().regex(/^[0-9]{1,4}$/).optional(),
  }),
  get_menu: z.strictObject({ restaurant_id: restaurantId, ...menuFilters }),
  add_to_cart: z.strictObject({
    ...edit, dish_id: dishId, quantity: quantity.optional(), replace_dish_id: dishId.optional(),
    additional_items: z.array(z.strictObject({dish_id:dishId,quantity})).min(1).max(5).optional()
      .describe('Add these servings together with dish_id in a single transaction. Only valid for add.'),
    action: z.enum(['add', 'remove', 'set', 'replace']).optional(),
  }).refine(v => (v.action === 'replace') === (v.replace_dish_id !== undefined)
    && (!v.additional_items || (v.action ?? 'add') === 'add')
    && v.replace_dish_id !== v.dish_id && (v.action !== 'set' || v.quantity !== undefined)
    && (v.action !== 'remove' || (v.quantity === undefined && v.constraints === undefined)),
  'Replace needs a distinct old dish ID. Set needs a quantity. Remove takes only the dish ID and revision.'),
  view_cart: z.strictObject({}),
  preview_order: z.strictObject(edit),
  place_order: z.strictObject({ confirmation_id: z.string().min(1).max(256) }),
  track_order: z.strictObject({ order_id: z.uuid().optional(), preview_ref: z.uuid().optional() })
    .refine(v => Boolean(v.order_id) !== Boolean(v.preview_ref), 'Supply either order_id or preview_ref'),
  cancel_order: z.strictObject({ order_id: z.uuid() }),
}
export type Tool = keyof typeof inputs
export type Input<K extends Tool> = z.infer<(typeof inputs)[K]>
const menu = z.strictObject({ restaurant, dishes: z.array(timedDish) })
const line = z.strictObject({ dish_id: dishId, name: text, quantity, unit_price: price, subtotal: price })
const basket = {
  restaurant_id: restaurantId.nullable(), lines: z.array(line),
  total: z.int().nonnegative(), eta_minutes: z.int().nonnegative(),
}
export const cart = z.strictObject({
  ...basket, revision, constraints, effective_budget: price, warnings: z.array(z.string()),
})
export type Cart = z.infer<typeof cart>
const confirmation = {
  preview_ref: z.uuid(), confirmation_id: z.string().min(1),
  expires_at: z.iso.datetime(), cart, destination: text,
}
export const statuses = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const
const orderStatus = z.enum([...statuses, 'CANCELLED'])
const event = z.strictObject({ status: orderStatus, at: z.iso.datetime() })
const order = z.strictObject({
  ...basket, order_id: z.uuid(), status: orderStatus, history: z.array(event),
})
export const outputs = {
  search_restaurants: z.strictObject({ restaurants: z.array(menu), next_cursor: z.string().nullable() }),
  get_menu: menu,
  add_to_cart: cart,
  view_cart: cart,
  preview_order: z.strictObject({ ...confirmation, requires_extra_confirmation: z.boolean() }),
  place_order: z.strictObject({
    status: z.enum(['PLACED', 'NEEDS_SECOND_CONFIRMATION']),
    order: order.optional(), approval: z.strictObject(confirmation).optional(),
  }).refine(v => v.status === 'PLACED'
    ? v.order?.status === 'PLACED' && !v.approval : !!v.approval && !v.order),
  track_order: order,
  cancel_order: order,
}
export const errorCode = z.enum([
  'INVALID_INPUT', 'DIET_CONFLICT', 'ALLERGEN_CONFLICT', 'CLOSED', 'BUDGET_EXCEEDED',
  'STALE_CART', 'INVALID_CONFIRMATION', 'EXPIRED_CONFIRMATION', 'NOT_FOUND',
  'INELIGIBLE_CART', 'NO_RECEIPT_YET', 'TOO_LATE', 'CITY_MISMATCH', 'RESTAURANT_MISMATCH',
  'CONSTRAINT_CONFLICT', 'EMPTY_CART', 'UNAUTHORIZED', 'EMAIL_IN_USE',
])
export const failure = z.strictObject({ code: errorCode, message: z.string() })
