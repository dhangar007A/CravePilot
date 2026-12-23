import { dish, restaurant, seedRestaurant, type Input, type Profile } from '../../contracts/src/index.js'
import type { DB } from './db.js'
import { blocked, budget, requireRule, tighten, travelMinutes } from './policy.js'

type Search = Input<'search_restaurants'>

export async function catalogue(db: DB, user: Profile, filters: Search, id?: string) {
  requireRule(!filters.city || filters.city === user.city, 'CITY_MISMATCH', 'Use the delivery city on your profile.')
  const rules = tighten({}, filters)
  const shops = await db.query(`SELECT * FROM restaurants
    WHERE city=$1 AND ($2::text IS NULL OR id=$2) AND (is_open OR $2 IS NOT NULL)
    AND ($3::text IS NULL OR lower(cuisine)=lower($3)) AND rating >= $4 ORDER BY id`,
    [user.city, id, filters.cuisine, filters.min_rating ?? 0])
  if (id) requireRule(shops.rowCount, 'NOT_FOUND', 'No such restaurant in your delivery city.')
  const items = await db.query('SELECT * FROM dishes WHERE restaurant_id=ANY($1::text[])', [shops.rows.map(r => r.id)])
  const byShop = Map.groupBy(items.rows.map(d => dish.parse(d)), d => d.restaurant_id)
  const term = filters.query?.toLowerCase() ?? ''
  const max = Math.min(filters.max_price ?? Infinity, budget(user, rules))
  const results = shops.rows.map(row => {
    const shop = seedRestaurant.parse(row)
    const travel = travelMinutes(user, shop)
    const matches = (byShop.get(shop.id) ?? [])
      .map(d => ({ ...d, eta_minutes: d.prep_minutes + travel }))
      .filter(d => d.price <= max && (!filters.veg || d.veg_type === 'veg')
        && !blocked(user, rules, d, d.eta_minutes)
        && [d.name, shop.name, shop.cuisine].some(s => s.toLowerCase().includes(term)))
    const { description: _description, lat: _lat, lng: _lng, ...publicFields } = shop
    return { restaurant: restaurant.parse(publicFields), dishes: matches.sort(rank) }
  })
  function rank(a: { name: string, rating: number, eta_minutes: number, price: number, id: string }, b: typeof a) {
    return Number(b.name.toLowerCase() === term) - Number(a.name.toLowerCase() === term)
      || b.rating - a.rating || a.eta_minutes - b.eta_minutes || a.price - b.price || a.id.localeCompare(b.id)
  }
  if (id) return results[0]!
  const eligible = results.filter(r => r.dishes.length)
    .sort((a, b) => rank(a.dishes[0]!, b.dishes[0]!))
  const start = Number(filters.cursor ?? 0)
  const end = start + (filters.limit ?? 10)
  return {
    restaurants: eligible.slice(start, end).map(m => ({ ...m, dishes: m.dishes.slice(0, 3) })),
    next_cursor: end < eligible.length ? String(end) : null,
  }
}
