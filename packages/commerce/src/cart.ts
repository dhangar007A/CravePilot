import { isDeepStrictEqual } from 'node:util'
import {
  constraints, dish, profile, seedRestaurant, type Profile, type Input, type Cart, type Constraints,
} from '../../contracts/src/index.js'
import type { DB } from './db.js'
import type { Quote } from './checkout.js'
import { blocked, budget, CommerceError, requireRule, tighten, travelMinutes } from './policy.js'

export type User = Profile & { owner_id: string, revision: number }
export async function readUser(db: DB, owner: string, lock = false): Promise<User> {
  const row = (await db.query(`SELECT * FROM profiles WHERE owner_id=$1 ${lock ? 'FOR UPDATE' : ''}`, [owner])).rows[0]
  requireRule(row, 'UNAUTHORIZED', 'Sign in to continue.')
  const { owner_id, revision, ...details } = row
  return { ...profile.parse(details), owner_id, revision }
}

export async function revoke(db: DB, owner: string) {
  await db.query("UPDATE challenges SET state='revoked' WHERE owner_id=$1 AND state='active'", [owner])
}

export async function clearCart(db: DB, owner: string) {
  await db.query('DELETE FROM group_servings WHERE owner_id=$1',[owner])
  await db.query('DELETE FROM group_invites WHERE owner_id=$1',[owner])
  await db.query('DELETE FROM cart_items WHERE owner_id=$1', [owner])
  await db.query("UPDATE carts SET revision=revision+1,restaurant_id=NULL,constraints='{}' WHERE owner_id=$1", [owner])
}

function applyEdit(lines: Map<string, number>, edit: Input<'add_to_cart'>) {
  const id = edit.dish_id
  switch (edit.action) {
    case 'remove':
      requireRule(lines.delete(id), 'NOT_FOUND', 'This dish is not in the cart.')
      return
    case 'set':
      requireRule(lines.has(id), 'NOT_FOUND', 'This dish is not in the cart.')
      lines.set(id, edit.quantity!)
      break
    case 'replace': {
      const old = edit.replace_dish_id!
      requireRule(lines.has(old), 'NOT_FOUND', 'Choose a cart line to replace.')
      const qty = edit.quantity ?? lines.get(old)!
      lines.delete(old)
      lines.set(id, (lines.get(id) ?? 0) + qty)
      break
    }
    default: lines.set(id, (lines.get(id) ?? 0) + (edit.quantity ?? 1))
  }
  requireRule(lines.get(id)! <= 1000, 'INVALID_INPUT', 'Reduce the quantity.')
}

type Change = { edit?: Input<'add_to_cart'>, preview?: Input<'preview_order'>, placing?: boolean }

export async function basket(db: DB, user: User, change: Change = {}) {
  const owner = user.owner_id
  const { edit, preview, placing } = change
  const row = (await db.query('SELECT * FROM carts WHERE owner_id=$1 FOR UPDATE', [owner])).rows[0]
  const request = edit ?? preview
  requireRule(request?.expected_revision === undefined || request.expected_revision === row.revision,
    'STALE_CART', 'Refresh the cart before editing.')
  const stored = await db.query('SELECT dish_id, quantity FROM cart_items WHERE owner_id=$1', [owner])
  const quantities = new Map<string, number>(stored.rows.map(r => [r.dish_id, r.quantity]))
  if (edit) {
    applyEdit(quantities, edit)
    for (const item of edit.additional_items ?? []) applyEdit(quantities, item)
  }
  const previous = constraints.parse(row.constraints)
  const rules: Constraints = quantities.size ? tighten(previous, request?.constraints ?? {}) : {}
  const updated = !!edit || !isDeepStrictEqual(previous, rules)
  const cart: Cart = {
    revision: row.revision + Number(updated), restaurant_id: null, constraints: rules,
    lines: [], total: 0, eta_minutes: 0, warnings: [], effective_budget: budget(user, rules),
  }
  const strict = Boolean((edit && edit.action !== 'remove') || preview || placing)
  if (strict) requireRule(quantities.size, 'EMPTY_CART', 'Choose a dish first.')
  if (quantities.size) {
    const warnings: CommerceError['code'][] = []
    const result = await db.query(`SELECT to_jsonb(d) AS dish, to_jsonb(r) AS shop
      FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id
      WHERE d.id=ANY($1::text[]) ORDER BY r.id,d.id FOR SHARE OF r,d`, [[...quantities.keys()]])
    requireRule(result.rowCount === quantities.size, 'NOT_FOUND', 'Unknown dish.')
    const shop = seedRestaurant.parse(result.rows[0].shop)
    cart.restaurant_id = shop.id
    const travel = travelMinutes(user, shop)
    if (!shop.is_open) warnings.push('CLOSED')
    if (shop.city !== user.city) warnings.push('CITY_MISMATCH')
    for (const record of result.rows) {
      const d = dish.parse(record.dish)
      requireRule(d.restaurant_id === shop.id, 'RESTAURANT_MISMATCH', 'Choose dishes from the same restaurant.')
      const eta = d.prep_minutes + travel
      const violation = blocked(user, rules, d, eta)
      if (violation) warnings.push(violation)
      const quantity = quantities.get(d.id)!
      const subtotal = quantity * d.price
      cart.lines.push({ dish_id: d.id, name: d.name, unit_price: d.price, quantity, subtotal })
      cart.total += subtotal
      cart.eta_minutes = Math.max(cart.eta_minutes, eta)
    }
    if (cart.total > cart.effective_budget) warnings.push('BUDGET_EXCEEDED')
    cart.warnings = [...new Set(warnings)]
    if (strict && warnings.length) {
      const code = warnings[0]!
      throw new CommerceError(code, code === 'BUDGET_EXCEEDED'
        ? `Cart total ₹${cart.total} exceeds ₹${cart.effective_budget}. Reduce the quantity or revise the budget.`
        : `Cart blocked by ${code}. Review the cart and choose a compatible dish.`)
    }
  }
  if (updated) {
    // Host reductions undo the newest guest servings first. Extra units and
    // replacements made by the host belong to the host.
    await db.query(`DELETE FROM group_servings WHERE seq IN (
      SELECT seq FROM (
        SELECT seq,dish_id,row_number() OVER (PARTITION BY dish_id ORDER BY seq) AS n
        FROM group_servings WHERE owner_id=$1
      ) contributions WHERE n > COALESCE(($2::jsonb ->> dish_id)::int,0)
    )`, [owner,JSON.stringify(Object.fromEntries(quantities))])
    if (row.restaurant_id !== cart.restaurant_id) await db.query('DELETE FROM group_invites WHERE owner_id=$1',[owner])
    await revoke(db, owner)
    await db.query('DELETE FROM cart_items WHERE owner_id=$1', [owner])
    await db.query('UPDATE carts SET revision=$2,restaurant_id=$3,constraints=$4 WHERE owner_id=$1',
      [owner, cart.revision, cart.restaurant_id, rules])
    await db.query(`INSERT INTO cart_items(owner_id,restaurant_id,dish_id,quantity)
      SELECT $1,$2,dish_id,quantity FROM jsonb_to_recordset($3::jsonb) AS line(dish_id text,quantity int)`,
      [owner, cart.restaurant_id, JSON.stringify(cart.lines)])
  }
  const quote: Quote = {
    cartId: row.id, cartRevision: cart.revision, profileRevision: user.revision,
    constraintsRevision: cart.revision, restaurantId: cart.restaurant_id ?? '', destinationId: user.address,
    etaMinutes: cart.eta_minutes, lines: cart.lines.map(l => ({ dishId: l.dish_id, quantity: l.quantity, unitPrice: l.unit_price })),
  }
  return { cart, quote }
}
