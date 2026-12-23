import { randomBytes } from 'node:crypto'
import type { Pool } from 'pg'
import { statuses, type Input, type Cart } from '../../contracts/src/index.js'
import { basket, clearCart, revoke, type User } from './cart.js'
import { decideCheckout, type Challenge } from './checkout.js'
import { digest, transaction, type DB } from './db.js'
import { requireRule } from './policy.js'

const stepMs = 15_000
const nextStep = (ms: number) => new Date(ms + stepMs)
export type Clock = () => number
export type GenieContext = { nextCard: string, replyTo?: string | undefined }

async function issue(db: DB, user: User, cart: Cart, ref: string, expires: Date, stage: Challenge['stage'], ctx?: GenieContext) {
  const secret = randomBytes(32).toString('base64url')
  await db.query('INSERT INTO challenges(digest,owner_id,preview_ref,stage,card_id) VALUES ($1,$2,$3,$4,$5)',
    [digest(secret), user.owner_id, ref, stage, ctx?.nextCard])
  return {
    confirmation_id: secret, preview_ref: ref, expires_at: expires.toISOString(), cart,
    destination: `${user.city} · ${user.address.slice(0, 4)}…`,
  }
}

export async function preview(db: DB, user: User, input: Input<'preview_order'>, clock: Clock, ctx?: GenieContext) {
  const { quote, cart } = await basket(db, user, { preview: input })
  await revoke(db, user.owner_id)
  const expires = new Date(clock() + 5 * 60_000)
  const row = await db.query('INSERT INTO previews(owner_id,quote,expires_at) VALUES ($1,$2,$3) RETURNING ref',
    [user.owner_id, quote, expires])
  const approval = await issue(db, user, cart, row.rows[0].ref, expires, 'initial', ctx)
  return { ...approval, requires_extra_confirmation: cart.total > 2000 }
}

export async function place(db: DB, user: User, input: Input<'place_order'>, clock: Clock, ctx?: GenieContext) {
  const owner = user.owner_id
  const key = digest(input.confirmation_id)
  // Match the lock order used by cart edits before touching the challenge.
  await db.query('SELECT 1 FROM carts WHERE owner_id=$1 FOR UPDATE', [owner])
  const result = await db.query(`SELECT p.ref,p.quote,p.expires_at,c.stage,c.state,c.card_id FROM challenges c
    JOIN previews p ON p.ref=c.preview_ref AND p.owner_id=c.owner_id
    WHERE c.digest=$1 AND c.owner_id=$2 AND c.state='active' FOR UPDATE OF p,c`, [key, owner])
  const approval = result.rows[0]
  requireRule(approval, 'INVALID_CONFIRMATION', 'Request a fresh preview.')
  const { cart, quote } = await basket(db, user, { placing: true })
  const now = clock()
  const decision = decideCheckout({
    ownerId: owner, state: approval.state, stage: approval.stage, expiresAtMs: approval.expires_at.getTime(),
    quote: approval.quote, audience: approval.card_id
      ? { kind: 'genie', conversationId: owner, cardId: approval.card_id } : { kind: 'external' },
  }, { ownerId: owner, nowMs: now, origin: ctx
    ? { kind: 'genie', conversationId: owner, replyToCardId: ctx.replyTo ?? '' } : { kind: 'external' } },
  { eligible: true, quote, effectiveBudget: cart.effective_budget })
  if (decision.action === 'reject') requireRule(false, decision.code, 'Review the cart and request a fresh preview.')
  const consumed = await db.query(`UPDATE challenges SET state='consumed'
    WHERE digest=$1 AND owner_id=$2 AND state='active' AND $3::timestamptz < $4::timestamptz`,
    [key, owner, new Date(clock()), approval.expires_at])
  requireRule(consumed.rowCount, 'EXPIRED_CONFIRMATION', 'Request a fresh preview.')
  if (decision.action === 'rotate') {
    return {
      status: 'NEEDS_SECOND_CONFIRMATION',
      approval: await issue(db, user, cart, approval.ref, approval.expires_at, 'extra', ctx),
    }
  }
  const order = await db.query(`INSERT INTO orders
    (owner_id,preview_ref,restaurant_id,address,total,eta_minutes,placed_at,next_transition)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [owner, approval.ref, cart.restaurant_id, user.address, decision.total, cart.eta_minutes, new Date(now), nextStep(now)])
  const id = order.rows[0].id
  await db.query(`INSERT INTO order_items(order_id,dish_id,name,quantity,unit_price)
    SELECT $1,dish_id,name,quantity,unit_price FROM jsonb_to_recordset($2::jsonb)
    AS item(dish_id text,name text,quantity int,unit_price int)`, [id, JSON.stringify(cart.lines)])
  await db.query("INSERT INTO order_events(order_id,status,at) VALUES ($1,'PLACED',$2)", [id, new Date(now)])
  await clearCart(db, owner)
  return { status: 'PLACED', order: await receipt(db, owner, { order_id: id }, () => now) }
}

type State = typeof statuses[number] | 'CANCELLED'
type Scheduled = { id: string, status: State, next_transition: Date | null }

async function advance(db: DB, row: Scheduled, now: number) {
  let status = row.status
  let due = row.next_transition
  while (due && due.getTime() <= now && status !== 'CANCELLED') {
    const next: State | undefined = statuses[statuses.indexOf(status) + 1]
    if (!next) break
    status = next
    await db.query('INSERT INTO order_events(order_id,status,at) VALUES ($1,$2,$3)', [row.id, status, due])
    due = status === 'DELIVERED' ? null : nextStep(due.getTime())
  }
  if (status !== row.status) {
    await db.query('UPDATE orders SET status=$2,next_transition=$3 WHERE id=$1', [row.id, status, due])
  }
  return status
}

export function tick(pool: Pool, now = Date.now()) {
  return transaction(pool, async db => {
    const due = await db.query<Scheduled>(`SELECT id,status,next_transition FROM orders
      WHERE next_transition <= $1 ORDER BY next_transition LIMIT 50 FOR UPDATE SKIP LOCKED`, [new Date(now)])
    for (const row of due.rows) await advance(db, row, now)
    return due.rowCount
  })
}

export async function receipt(db: DB, owner: string, input: Input<'track_order'>, clock: Clock, cancel = false) {
  const result = await db.query(`SELECT * FROM orders WHERE owner_id=$1
    AND (id=$2 OR preview_ref=$3) FOR UPDATE`, [owner, input.order_id, input.preview_ref])
  const row = result.rows[0]
  if (!row && input.preview_ref) {
    const own = await db.query('SELECT 1 FROM previews WHERE owner_id=$1 AND ref=$2', [owner, input.preview_ref])
    requireRule(!own.rowCount, 'NO_RECEIPT_YET', 'Order not confirmed yet. Check again before retrying.')
  }
  requireRule(row, 'NOT_FOUND', 'Order unavailable.')
  const now = clock()
  let status = await advance(db, row, now)
  if (cancel && status !== 'CANCELLED') {
    requireRule(status === 'PLACED' || status === 'ACCEPTED', 'TOO_LATE', 'This order can no longer be cancelled.')
    status = 'CANCELLED'
    await db.query("UPDATE orders SET status='CANCELLED',next_transition=NULL WHERE id=$1", [row.id])
    await db.query("INSERT INTO order_events(order_id,status,at) VALUES ($1,'CANCELLED',$2)", [row.id, new Date(now)])
  }
  const lines = await db.query(`SELECT dish_id,name,quantity,unit_price,quantity*unit_price AS subtotal
    FROM order_items WHERE order_id=$1 ORDER BY dish_id`, [row.id])
  const events = await db.query('SELECT status,at FROM order_events WHERE order_id=$1 ORDER BY seq', [row.id])
  return {
    order_id: row.id, restaurant_id: row.restaurant_id, status, total: row.total, eta_minutes: row.eta_minutes,
    lines: lines.rows, history: events.rows.map(e => ({ status: e.status, at: e.at.toISOString() })),
  }
}
