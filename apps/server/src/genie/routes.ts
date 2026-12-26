import { randomUUID } from 'node:crypto'
import type { Express, Request } from 'express'
import type { Pool } from 'pg'
import { turn, type ChatEvent, type Reply, type Trace } from '../../../../packages/contracts/src/chat.js'
import { readUser } from '../../../../packages/commerce/src/cart.js'
import { transaction } from '../../../../packages/commerce/src/db.js'
import { requireRule } from '../../../../packages/commerce/src/policy.js'
import { authenticate } from '../auth.js'
import { controller, type State } from './controller.js'
import { createBridge } from './client.js'

function port(req: Request) {
  if (!req.socket.localPort) throw new Error('No local HTTP listener')
  return req.socket.localPort
}

export function genie(app: Express, pool: Pool, clock=Date.now) {
  const bridge = createBridge()
  const respond = controller(pool,clock)
  app.get('/api/chat', async (req, res) => {
    const { owner } = await authenticate(pool, req)
    const history = await pool.query(`SELECT message,result FROM chat_turns WHERE owner_id=$1 AND result IS NOT NULL
      ORDER BY seq DESC LIMIT 30`, [owner])
    const cart = await bridge.withClient(port(req), owner, { nextCard: randomUUID() }, () => {}, call => call('view_cart', {}))
    res.json({ history: history.rows.reverse(), cart })
  })
  app.delete('/api/chat', async (req, res) => {
    const { owner } = await authenticate(pool, req)
    await transaction(pool, async db => {
      const chat = await db.query('SELECT busy_until>now() AS busy FROM conversations WHERE owner_id=$1 FOR UPDATE', [owner])
      requireRule(!chat.rows[0]?.busy, 'STALE_CART', 'Wait for your last request.')
      // Retain turn keys for idempotency but discard the previous transcript.
      await db.query("UPDATE chat_turns SET result=NULL,message='' WHERE owner_id=$1", [owner])
      await db.query("UPDATE conversations SET state=state-'pending'-'focus'-'lastQuestion'-'suggestion'-'awaitingDish' WHERE owner_id=$1", [owner])
    })
    res.sendStatus(204)
  })
  app.post('/api/chat', async (req, res) => {
    const { owner } = await authenticate(pool, req)
    const body = turn.parse(req.body)
    const session = await transaction(pool, async db => {
      await db.query('INSERT INTO conversations(owner_id) VALUES ($1) ON CONFLICT DO NOTHING', [owner])
      const row = (await db.query('SELECT state,busy_until>now() AS busy FROM conversations WHERE owner_id=$1 FOR UPDATE', [owner])).rows[0]
      const prior = await db.query('SELECT result FROM chat_turns WHERE owner_id=$1 AND turn_id=$2', [owner, body.turn_id])
      if (prior.rows[0]?.result) return { replay: prior.rows[0].result as Reply }
      requireRule(!row.busy && !prior.rowCount, 'STALE_CART', 'Reload the conversation before trying again.')
      await db.query('INSERT INTO chat_turns(owner_id,turn_id,message) VALUES ($1,$2,$3)', [owner, body.turn_id, body.message])
      await db.query(`UPDATE conversations SET busy_until=now()+interval '90 seconds',active_turn=$2
        WHERE owner_id=$1`, [owner, body.turn_id])
      return { state: row.state as State, profile: await readUser(db, owner) }
    })
    res.set({ 'Content-Type': 'application/x-ndjson', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    const calls: Trace[] = []
    function emit(event: ChatEvent) {
      if (event.type === 'trace') {
        calls.push(event.call)
        if(process.env.LOG_REQUESTS==='1') console.info(JSON.stringify({
          id:res.getHeader('X-Request-ID'),tool:event.call.name,ms:event.call.ms,ok:event.call.detail==='OK'
        }))
      }
      if (!res.destroyed) res.write(JSON.stringify(event) + '\n')
    }
    if (session.replay) {
      emit({ type: 'done', result: session.replay })
      res.end()
      return
    }
    const ctx = { nextCard: randomUUID(), replyTo: body.reply_to_card_id }
    const result: Reply = await bridge.withClient(port(req), owner, ctx, emit,
      call => respond(call, emit, session.state, body, session.profile, ctx.nextCard, owner))
      .catch(() => ({ text: 'I couldn’t connect to the ordering service. Please try again.', calls, kind: 'error' as const }))
    result.calls = calls
    await transaction(pool, async db => {
      const saved = await db.query(`UPDATE conversations SET busy_until=NULL,active_turn=NULL,state=$3
        WHERE owner_id=$1 AND active_turn=$2`, [owner, body.turn_id, session.state])
      requireRule(saved.rowCount, 'STALE_CART', 'Please refresh this chat.')
      await db.query('UPDATE chat_turns SET result=$3 WHERE owner_id=$1 AND turn_id=$2', [owner, body.turn_id, result])
    })
    for (const part of result.text.match(/(?:\S+\s*){1,4}/g) ?? []) {
      emit({ type: 'delta', text: part })
    }
    emit({ type: 'done', result })
    res.end()
  })
  app.get('/api/memory', async(req,res)=>{
    const {owner}=await authenticate(pool,req)
    const stats=await pool.query(`WITH recent AS (
        SELECT o.id,o.total,r.cuisine,r.name,o.placed_at
        FROM orders o JOIN restaurants r ON o.restaurant_id=r.id
        WHERE o.owner_id=$1 AND o.status='DELIVERED'
        AND NOT EXISTS (SELECT 1 FROM forgotten_orders f WHERE f.order_id=o.id)
        ORDER BY o.placed_at DESC,o.id LIMIT 30
      ) SELECT count(*)::int AS deliveries,round(avg(total))::int AS spend,
        (SELECT mode() WITHIN GROUP (ORDER BY oi.name) FROM recent JOIN order_items oi ON oi.order_id=recent.id) AS dish,
        mode() WITHIN GROUP (ORDER BY extract(hour from placed_at AT TIME ZONE 'Asia/Kolkata')::int) AS hour,
        (SELECT coalesce(jsonb_array_length(state->'skipped'),0) FROM conversations WHERE owner_id=$1) AS skipped,
        mode() WITHIN GROUP (ORDER BY cuisine) AS cuisine,
        mode() WITHIN GROUP (ORDER BY name) AS restaurant,
        (SELECT round(avg(d.spice_level),1)::float FROM recent
          JOIN order_items oi ON oi.order_id=recent.id JOIN dishes d ON d.id=oi.dish_id) AS spice FROM recent`,[owner])
    res.json(stats.rows[0])
  })
  app.delete('/api/memory', async(req,res)=>{
    const {owner}=await authenticate(pool,req)
    await transaction(pool,async db=>{
      const chat=await db.query('SELECT busy_until>now() AS busy FROM conversations WHERE owner_id=$1 FOR UPDATE',[owner])
      requireRule(!chat.rows[0]?.busy,'STALE_CART','Wait for the current turn to finish.')
      await db.query(`INSERT INTO forgotten_orders(order_id)
        SELECT id FROM orders WHERE owner_id=$1 AND status='DELIVERED' ON CONFLICT DO NOTHING`,[owner])
      await db.query("UPDATE conversations SET state=state-'suggestion'-'skipped' WHERE owner_id=$1",[owner])
    })
    res.sendStatus(204)
  })
  app.get('/api/orders', async (req, res) => {
    const { owner } = await authenticate(pool, req)
    const rows = await pool.query(`SELECT o.id AS order_id,o.status,o.total,o.placed_at,r.name AS restaurant
      FROM orders o JOIN restaurants r ON r.id=o.restaurant_id
      WHERE owner_id=$1 ORDER BY placed_at DESC LIMIT 20`, [owner])
    res.json(rows.rows)
  })
  app.get('/api/events', async (req, res) => {
    const { owner, key } = await authenticate(pool, req)
    let cursor = /^\d{1,18}$/.test(req.get('last-event-id') ?? '') ? req.get('last-event-id') : '0'
    res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    async function poll() {
      try {
        const events = await pool.query(`SELECT e.seq,e.status,e.order_id,e.at FROM order_events e
          JOIN orders o ON e.order_id=o.id JOIN credentials c ON c.owner_id=o.owner_id
          WHERE o.owner_id=$1 AND c.digest=$2 AND NOT c.revoked AND c.expires_at>now()
          AND e.seq>$3 ORDER BY e.seq LIMIT 100`, [owner, key, cursor])
        for (const row of events.rows) {
          res.write(`id: ${row.seq}\ndata: ${JSON.stringify(row)}\n\n`)
          cursor = row.seq
        }
        if (!events.rowCount) res.write(': heartbeat\n\n')
      } catch { res.end() }
      if (!res.destroyed && !res.writableEnded) setTimeout(poll, 2000).unref()
    }
    await poll()
  })
  return bridge
}
