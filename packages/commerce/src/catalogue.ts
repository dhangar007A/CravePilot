import { dish, mealAt, restaurant, seedRestaurant, type Input, type Meal } from '../../contracts/src/index.js'
import type { User } from './cart.js'
import type { DB } from './db.js'
import { blocked, budget, requireRule, tighten, travelMinutes } from './policy.js'

type Search = Input<'search_restaurants'>

const fits:Record<Meal,RegExp> = {
  breakfast:/dosa|idli|upma|medu vada|paratha/i,
  lunch:/rice|thali|biryani|salad|bowl|chole/i,
  snack:/chaat|puri|pav|dabeli|roll|brownie|vada/i,
  dinner:/paneer|curry|makhani|butter chicken|rogan josh|biryani|thali/i,
  'late night':/khichdi|idli|noodles|roll|soup|upma/i,
}

export async function catalogue(db: DB, user: User, filters: Search, id?: string, clock=Date.now) {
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
  const pref = filters.preference === 'now' ? mealAt(clock()) : filters.preference
  const repeats = pref === 'last' || pref === 'usual'
  const history = new Map<string,{count:number,recent:number}>()
  if (pref) {
    const orders = await db.query(`WITH recent AS (
      SELECT id,placed_at FROM orders WHERE owner_id=$1 AND status='DELIVERED'
      ORDER BY placed_at DESC,id LIMIT $2
    ) SELECT dish_id,count(*)::int AS count,max(placed_at) AS latest
      FROM recent JOIN order_items ON order_items.order_id=recent.id GROUP BY dish_id`,
      [user.owner_id,pref==='last'?1:30])
    for (const row of orders.rows) history.set(row.dish_id,{count:row.count,recent:row.latest.getTime()})
  }
  const max = Math.min(filters.max_price ?? Infinity, budget(user, rules))
  const results = shops.rows.map(row => {
    const shop = seedRestaurant.parse(row)
    const travel = travelMinutes(user, shop)
    const matches = (byShop.get(shop.id) ?? [])
      .map(d => ({ ...d, eta_minutes: d.prep_minutes + travel,
        ...(history.has(d.id) ? {previous_orders:history.get(d.id)!.count} : {}) }))
      .filter(d => (!repeats || history.has(d.id)) && d.price <= max && (!filters.veg || d.veg_type === 'veg')
        && !blocked(user, rules, d, d.eta_minutes)
        && [d.name, shop.name, shop.cuisine].some(s => s.toLowerCase().includes(term)))
    const { description: _description, lat: _lat, lng: _lng, ...publicFields } = shop
    const sorted = matches.sort(rank)
    if (filters.dish_queries) {
      const picks: typeof sorted = []
      for (const term of filters.dish_queries) {
        const pick = sorted.filter(d=>d.name.toLowerCase().includes(term.toLowerCase()))
          .sort((a,b)=>a.price-b.price)[0]
        if (!pick) return {restaurant:restaurant.parse(publicFields), dishes:[]}
        picks.push(pick)
      }
      return {restaurant:restaurant.parse(publicFields), dishes:picks}
    }
    return { restaurant: restaurant.parse(publicFields), dishes: sorted }
  })
  function rank(a: { name: string, rating: number, eta_minutes: number, price: number, id: string }, b: typeof a) {
    const primary=filters.sort_by==='price'?a.price-b.price:filters.sort_by==='eta'?a.eta_minutes-b.eta_minutes:
      filters.sort_by==='rating'?b.rating-a.rating:0
    if (primary) return primary
    const window = pref && pref !== 'usual' && pref !== 'last' ? fits[pref] : null
    const ah=history.get(a.id), bh=history.get(b.id)
    return Number(b.name.toLowerCase() === term) - Number(a.name.toLowerCase() === term)
      || (window ? Number(window.test(b.name)) - Number(window.test(a.name)) : 0)
      || (bh?.count ?? 0) - (ah?.count ?? 0)
      || (bh?.recent ?? 0) - (ah?.recent ?? 0)
      || b.rating - a.rating || a.eta_minutes - b.eta_minutes || a.price - b.price || a.id.localeCompare(b.id)
  }
  if (id) return results[0]!
  const eligible = results.filter(r => r.dishes.length)
    .sort((a, b) => rank(a.dishes[0]!, b.dishes[0]!))
  const start = Number(filters.cursor ?? 0)
  const end = start + (filters.limit ?? 10)
  return {
    restaurants: eligible.slice(start, end).map(m => ({ ...m, dishes: m.dishes.slice(0, filters.dish_queries?.length ?? 3) })),
    next_cursor: end < eligible.length ? String(end) : null,
  }
}
