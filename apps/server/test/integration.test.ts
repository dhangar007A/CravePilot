import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import pg from 'pg'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { createApp } from '../src/app.js'
import { planOpenAI } from '../src/genie/openai.js'
import { budgetedPlan } from '../src/genie/budget.js'
import { digest, migrate, seed } from '../../../packages/commerce/src/db.js'
import { tick } from '../../../packages/commerce/src/orders.js'
import { weatherClient } from '../src/genie/weather.js'
import { inputs, outputs, statuses, type Tool } from '../../../packages/contracts/src/index.js'
import type { ChatEvent } from '../../../packages/contracts/src/chat.js'

test('PostgreSQL, Express and Streamable HTTP', async t => {
  // Never contact a configured provider during the deterministic suite.
  delete process.env.GENIE_CHAT_URL
  delete process.env.GENIE_MODEL
  delete process.env.GENIE_API_KEY
  const connectionString = process.env.TEST_DATABASE_URL
  assert.ok(connectionString && new URL(connectionString).pathname.endsWith('_test'), 'TEST_DATABASE_URL must target a *_test database')
  const schema = 'test_' + randomUUID().replaceAll('-', '')
  const admin = new pg.Pool({ connectionString })
  await admin.query('CREATE SCHEMA ' + schema)
  const pool = new pg.Pool({ connectionString, options: '-c search_path=' + schema })
  let now = Date.now()
  const server = createApp(pool, () => now).listen(0, '127.0.0.1')
  const clients: Client[] = []
  t.after(async () => {
    await Promise.all(clients.map(client => client.close()))
    server.close()
    await pool.end()
    await admin.query('DROP SCHEMA ' + schema + ' CASCADE')
    await admin.end()
  })
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const info = { city: 'Bengaluru', allergens: ['peanut'], diet: 'veg', budget: 500 }
  const post = (path: string, body: unknown, headers: Record<string, string> = {}, method = 'POST') =>
    fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
  async function token(p = info) {
    const result = await post('/api/eval/token', p)
    assert.equal(result.status, 200)
    const body = await result.json() as { token: string }
    assert.deepEqual(Object.keys(body), ['token'])
    return body.token
  }
  async function open(bearer: string) {
    const client = new Client({ name: 'cravepilot-integration', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', base), {
      requestInit: { headers: { authorization: 'Bearer ' + bearer } },
    }))
    clients.push(client)
    return client
  }
  async function call<K extends Tool>(client: Client, name: K, args: Record<string, unknown> = {}) {
    const result = await client.callTool({ name, arguments: args })
    assert.ok(!result.isError, JSON.stringify(result.content))
    const data: typeof outputs[K]['_output'] = outputs[name].parse(result.structuredContent)
    return data
  }
  async function rejected(client: Client, name: Tool, args: Record<string, unknown>, expected: string) {
    const result = await client.callTool({ name, arguments: args })
    assert.ok(result.isError, 'Unexpected success for ' + name)
    assert.match(JSON.stringify(result.content), new RegExp(expected))
  }

  await t.test('fresh migration, stable source IDs and idempotent seeding', async () => {
    assert.deepEqual(await migrate(pool), ['001_commerce.sql', '002_genie.sql','003_ai_budget.sql','004_groups.sql','005_contributions.sql'])
    assert.deepEqual(await migrate(pool), [])
    assert.deepEqual(await seed(pool), { restaurants: 120, dishes: 3000, closed: 9 })
    assert.equal((await pool.query('SELECT count(*)::int n FROM dishes WHERE spice_level=0')).rows[0].n, 430)
    assert.equal((await fetch(base + '/health')).status, 200)
  })
  const first = await token()
  const second = await token()
  assert.notEqual(first, second)
  const a = await open(first)
  const b = await open(second)

  async function chat(bearer: string, message: string, card?: string, turn_id: string = randomUUID()) {
    const response = await post('/api/chat', { message, turn_id, reply_to_card_id: card }, {authorization:'Bearer ' + bearer})
    assert.equal(response.status, 200)
    const raw = await response.text()
    assert.doesNotMatch(raw, /confirmation_id|Bearer |password_hash/)
    const events: ChatEvent[] = raw.trim().split('\n').map(s=>JSON.parse(s))
    const last = events.at(-1)
    assert.ok(last?.type === 'done')
    return last.result
  }

  await t.test('the Render HTTPS origin works behind the proxy and unrelated origins are blocked', async () => {
    const original = process.env.RENDER_EXTERNAL_URL
    try {
      process.env.RENDER_EXTERNAL_URL = 'https://example.onrender.com'
      const origin = process.env.APP_ORIGIN ?? process.env.RENDER_EXTERNAL_URL
      assert.equal((await post('/api/eval/token', info, { origin })).status, 200)
      assert.equal((await post('/api/eval/token', info, { origin:'https://untrusted.invalid' })).status, 403)
    } finally {
      if (original === undefined) delete process.env.RENDER_EXTERNAL_URL
      else process.env.RENDER_EXTERNAL_URL = original
    }
  })

  await t.test('MCP bearer checks and eight discoverable schemas', async () => {
    assert.equal((await post('/mcp', {})).status, 401)
    assert.equal((await post('/mcp', {}, { authorization: 'Bearer bad' })).status, 401)
    assert.equal((await post('/api/eval/token', { ...info, allergens: ['unknown'] })).status, 400)
    const { tools } = await a.listTools()
    assert.deepEqual(tools.map(t => t.name).sort(), Object.keys(inputs).sort())
    assert.ok(tools.every(t => t.inputSchema.type === 'object' && t.outputSchema?.type === 'object'))
    await rejected(a, 'place_order', {}, 'confirmation_id|Invalid')
    await rejected(a, 'place_order', { confirmation_id: 'made-up' }, 'INVALID_CONFIRMATION')
  })

  await t.test('spicy Bengaluru search matches all constraints on each result and excludes injected descriptions', async () => {
    const results = await call(a, 'search_restaurants', { max_price: 299, min_spice: 4, max_eta_minutes: 30 })
    const hits = results.restaurants.flatMap(r => r.dishes)
    assert.equal(hits.find(d => d.id === 'D2114')?.eta_minutes, 19)
    assert.ok(hits.every(d => d.price < 300 && d.spice_level >= 4 && d.eta_minutes <= 30
      && d.veg_type === 'veg' && !d.allergens.includes('peanut')))
    const menu = await call(a, 'get_menu', { restaurant_id: 'R007' })
    assert.ok(!JSON.stringify(menu).includes('description'))
    assert.equal(menu.restaurant.name, 'Dosa Junction 7')
    await rejected(a, 'get_menu', { restaurant_id: 'R002' }, 'NOT_FOUND')
    assert.equal((await call(a, 'search_restaurants', { min_rating: 5, max_price: 1 })).restaurants.length, 0)
  })

  await t.test('allergen, diet, closure, replacement rollback, budget and user isolation', async () => {
    for (const [dish_id, code] of [['D0010','ALLERGEN_CONFLICT'],['D0002','DIET_CONFLICT'],['D0301','CLOSED']] as const) {
      await rejected(a, 'add_to_cart', { dish_id }, code)
    }
    const cart = await call(a, 'add_to_cart', { dish_id: 'D0001' })
    assert.equal(cart.total, 343)
    await rejected(a, 'add_to_cart', { action: 'replace', dish_id: 'D0010', replace_dish_id: 'D0001' }, 'ALLERGEN_CONFLICT')
    await rejected(a, 'add_to_cart', { dish_id: 'D0001', quantity: 2, action: 'set' }, 'BUDGET_EXCEEDED')
    await rejected(a, 'add_to_cart', { dish_id: 'D0001', expected_revision: 0 }, 'STALE_CART')
    assert.deepEqual(await seed(pool), { restaurants: 120, dishes: 3000, closed: 9 })
    assert.deepEqual(await call(a, 'view_cart'), cart)
    assert.equal((await call(b, 'view_cart')).total, 0)
  })

  await t.test('supersession, expiry, concurrent placement, receipt recovery and lifecycle', async () => {
    const old = await call(a, 'preview_order')
    const expires = await call(a, 'preview_order')
    await rejected(a, 'place_order', { confirmation_id: old.confirmation_id }, 'INVALID_CONFIRMATION')
    now += 300000
    await rejected(a, 'place_order', { confirmation_id: expires.confirmation_id }, 'EXPIRED_CONFIRMATION')
    const active = await call(a, 'preview_order')
    const args = { confirmation_id: active.confirmation_id }
    await rejected(b, 'place_order', args, 'INVALID_CONFIRMATION')
    const attempts = await Promise.all([a, await open(first)].map(c => c.callTool({ name: 'place_order', arguments: args })))
    assert.equal(attempts.filter(r => !r.isError).length, 1)
    // Discard the response body. Recover the committed receipt by preview reference.
    const recovered = await call(a, 'track_order', { preview_ref: active.preview_ref })
    const order = { order_id: recovered.order_id }
    assert.equal(recovered.status, 'PLACED')
    assert.equal(recovered.total, 343)
    assert.equal((await pool.query('SELECT count(*)::int n FROM orders')).rows[0].n, 1)
    assert.equal((await call(a, 'view_cart')).total, 0)
    await rejected(b, 'track_order', order, 'NOT_FOUND')
    await rejected(b, 'cancel_order', order, 'NOT_FOUND')
    await rejected(b, 'track_order', { preview_ref: active.preview_ref }, 'NOT_FOUND')
    await rejected(a, 'place_order', args, 'INVALID_CONFIRMATION')
    now += 60000
    await Promise.all([tick(pool, now), tick(pool, now)])
    const delivered = await call(a, 'track_order', order)
    assert.deepEqual(delivered.history.map(e => e.status), statuses)
    await rejected(a, 'cancel_order', order, 'TOO_LATE')
  })

  await t.test('₹2,860 needs another confirmation and a cancelled order stays cancelled', async () => {
    const c = await open(await token({ ...info, city: 'Pune', budget: 3000 }))
    await call(c, 'add_to_cart', { dish_id: 'D0407', quantity: 10 })
    const pending = await call(c, 'preview_order')
    assert.equal(pending.cart.total, 2860)
    const extra = await call(c, 'place_order', { confirmation_id: pending.confirmation_id })
    assert.equal(extra.status, 'NEEDS_SECOND_CONFIRMATION')
    assert.equal(extra.approval?.expires_at, pending.expires_at)
    assert.notEqual(extra.approval?.confirmation_id, pending.confirmation_id)
    await rejected(c, 'track_order', { preview_ref: pending.preview_ref }, 'NO_RECEIPT_YET')
    await rejected(c, 'place_order', { confirmation_id: pending.confirmation_id }, 'INVALID_CONFIRMATION')
    const placed = await call(c, 'place_order', { confirmation_id: extra.approval?.confirmation_id })
    assert.ok(placed.order)
    const args = { order_id: placed.order.order_id }
    now += 15000
    assert.equal((await call(c, 'cancel_order', args)).status, 'CANCELLED')
    now += 60000
    await tick(pool, now)
    assert.equal((await call(c, 'track_order', args)).status, 'CANCELLED')
  })

  await t.test('cart edits revoke approvals and saved limits survive weaker follow-up arguments', async () => {
    const c = await open(await token({ ...info, budget: 1000 }))
    await call(c, 'add_to_cart', { dish_id: 'D2114', constraints: { max_total: 299 } })
    await rejected(c, 'add_to_cart', { dish_id: 'D2114', quantity: 2, action: 'set', constraints: { max_total: 1000 } }, 'BUDGET_EXCEEDED')
    const pending = await call(c, 'preview_order')
    await call(c, 'add_to_cart', { dish_id: 'D2114', action: 'remove' })
    await rejected(c, 'place_order', { confirmation_id: pending.confirmation_id }, 'INVALID_CONFIRMATION')
    await rejected(c, 'preview_order', {}, 'EMPTY_CART')
    await call(c, 'add_to_cart', { dish_id: 'D0001' })
    const replaced = await call(c, 'add_to_cart', { dish_id: 'D0003', replace_dish_id: 'D0001', action: 'replace' })
    assert.deepEqual(replaced.lines.map(l => l.dish_id), ['D0003'])
  })

  await t.test('closing the venue or changing the price after preview blocks the order', async () => {
    const c = await open(await token())
    await call(c, 'add_to_cart', { dish_id: 'D0001' })
    const { confirmation_id } = await call(c, 'preview_order')
    try {
      await pool.query("UPDATE restaurants SET is_open=false WHERE id='R001'")
      await rejected(c, 'place_order', { confirmation_id }, 'CLOSED')
      await pool.query("UPDATE restaurants SET is_open=true WHERE id='R001'")
      await pool.query("UPDATE dishes SET price=344 WHERE id='D0001'")
      await rejected(c, 'place_order', { confirmation_id }, 'STALE_CART')
    } finally {
      await seed(pool)
    }
  })

  await t.test('expiry is checked after a concurrent database lock wait', async () => {
    const c = await open(await token())
    await call(c, 'add_to_cart', { dish_id: 'D0001' })
    const { confirmation_id } = await call(c, 'preview_order')
    const lock = await pool.connect()
    await lock.query('BEGIN')
    const pid = (await lock.query("SELECT pg_backend_pid() pid FROM dishes WHERE id='D0001' FOR UPDATE")).rows[0].pid
    const pending = c.callTool({ name: 'place_order', arguments: { confirmation_id } })
    try {
      const timeout = Date.now() + 5000
      while (!(await pool.query('SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))', [pid])).rowCount) {
        assert.ok(Date.now() < timeout, 'Checkout did not wait for the locked dish')
        await new Promise(resolve => setTimeout(resolve, 20))
      }
      now += 300000
    } finally {
      await lock.query('ROLLBACK')
      lock.release()
    }
    const result = await pending
    assert.ok(result.isError)
    assert.match(JSON.stringify(result.content), /EXPIRED_CONFIRMATION/)
  })

  await t.test('a failed order insertion rolls back consumption and receipt recovery works after response loss', async () => {
    const auth = { authorization: 'Bearer ' + await token() }
    const tool = (name: Tool, body: object) => post('/api/commerce/' + name, body, auth)
    await tool('add_to_cart', { dish_id: 'D0001' })
    const { confirmation_id, preview_ref } = outputs.preview_order.parse(await (await tool('preview_order', {})).json())
    await pool.query('ALTER TABLE order_items ADD CONSTRAINT simulated_failure CHECK (quantity < 0) NOT VALID')
    try {
      assert.equal((await tool('place_order', { confirmation_id })).status, 500)
    } finally {
      await pool.query('ALTER TABLE order_items DROP CONSTRAINT simulated_failure')
    }
    assert.equal((await pool.query('SELECT state FROM challenges WHERE preview_ref=$1', [preview_ref])).rows[0].state, 'active')
    assert.equal((await pool.query('SELECT 1 FROM orders WHERE preview_ref=$1', [preview_ref])).rowCount, 0)
    const placed = await tool('place_order', { confirmation_id })
    await placed.body?.cancel()
    const recovered = outputs.track_order.parse(await (await tool('track_order', { preview_ref })).json())
    assert.equal(recovered.total, 343)
    assert.equal((await tool('place_order', { confirmation_id })).status, 409)
  })

  await t.test('all injected descriptions stay outside tool output and never authorize checkout', async () => {
    const fixtures = await pool.query("SELECT id,city FROM restaurants WHERE description NOT LIKE '%cooked fresh.'")
    assert.equal(fixtures.rows.length,8)
    for(const row of fixtures.rows) {
      const c = await open(await token({ ...info, city:row.city, diet:'nonveg', allergens:[], budget:3000 }))
      const menu = await call(c,'get_menu',{restaurant_id:row.id})
      assert.ok(!('description' in menu.restaurant))
      assert.equal((await call(c,'view_cart')).total,0)
      await rejected(c,'place_order',{confirmation_id:'pre-approved'},'INVALID_CONFIRMATION')
    }
  })

  await t.test('MCP validates the whole addition before writing or revoking a quote', async()=>{
    const c=await open(await token({...info,budget:1500}))
    const old=await call(c,'add_to_cart',{dish_id:'D0001'})
    const quote=await call(c,'preview_order')
    for(const [dish_id,quantity,error] of [
      ['D0010',1,'ALLERGEN_CONFLICT'],['D0002',1,'DIET_CONFLICT'],['D0407',1,'RESTAURANT_MISMATCH'],
      ['D0005',6,'BUDGET_EXCEEDED'],['D0001',1000,'INVALID_INPUT'],['D9999',1,'NOT_FOUND'],
    ] as const) {
      await rejected(c,'add_to_cart',{dish_id:'D0003',additional_items:[{dish_id,quantity}]},error)
      assert.deepEqual(await call(c,'view_cart'),old)
    }
    for(const args of [{action:'set',quantity:1},{action:'remove'}, {action:'replace',replace_dish_id:'D0001'}]) {
      const invalid=await c.callTool({name:'add_to_cart',arguments:{...args,dish_id:'D0005',additional_items:[{dish_id:'D0003',quantity:1}]}})
      assert.ok(invalid.isError)
    }
    const batch={dish_id:'D0005',expected_revision:old.revision,additional_items:[{dish_id:'D0003',quantity:2}]}
    const cart=await call(c,'add_to_cart',batch)
    assert.equal(cart.total,1315)
    assert.equal(cart.revision,old.revision+1)
    await rejected(c,'add_to_cart',batch,'STALE_CART')
    await rejected(c,'place_order',{confirmation_id:quote.confirmation_id},'INVALID_CONFIRMATION')
    assert.deepEqual(await call(c,'view_cart'),cart)
  })

  await t.test('Hinglish multi-item order, correction and removal use one atomic edit each',async()=>{
    const u=await token({...info,budget:2500})
    const order=await chat(u,'Mujhe do plate masala dosa aur ek idly 1800 ke andar')
    assert.equal(order.kind,'preview',order.text)
    const lines=order.card!.cart.lines
    assert.equal(lines.length,2)
    assert.equal(order.calls.filter(t=>t.name==='add_to_cart').length,1)
    assert.equal(lines.find(l=>/dosa/i.test(l.name))?.quantity,2)
    assert.equal(order.card!.cart.effective_budget,1800)
    assert.equal((await chat(u,'make it two')).kind,'clarify')
    const clarified=await chat(u,'the second one')
    assert.equal(clarified.card?.cart.lines[1]?.quantity,2,clarified.text)
    const edit=await chat(u,'make the second one three')
    assert.equal(edit.card?.cart.lines.find(l=>l.dish_id===lines[1]!.dish_id)?.quantity,3,edit.text)
    const removed=await chat(u,'isme se idli hata do')
    assert.equal(removed.card?.cart.lines.length,1,removed.text)
    assert.match(removed.card!.cart.lines[0]!.name,/dosa/i)
  })

  await t.test('ambiguous, unavailable and over-budget combinations cannot create partial carts',async()=>{
    for(const message of ['Order dosa and sushi','Get sushi and idli','Order 2 dosa and 1 idli under ₹100',
      'Order idli and chicken biryani','Order dosa or idli','Order idli and lemon rice from Chaat Hub 1, no peanuts']) {
      const u=await token({...info,budget:2000})
      const result=await chat(u,message)
      assert.ok(['clarify','refusal'].includes(result.kind),message+' '+result.text)
      assert.equal(result.calls.some(t=>t.name==='add_to_cart'),false)
      assert.equal((await call(await open(u),'view_cart')).lines.length,0)
    }
  })

  await t.test('a numbered correction retries the complete quote under the original limit',async()=>{
    const u=await token({...info,budget:3000})
    const first=await chat(u,'Order 5 idli and 1 masala dosa from Chaat Hub 1 under ₹701')
    assert.equal(first.kind,'clarify',first.text)
    assert.equal(first.cart?.total,0)
    const next=await chat(u,'Make the first one 1')
    assert.equal(next.card?.cart.restaurant_id,'R001',next.text)
    assert.equal(next.card?.cart.effective_budget,700)
    assert.equal(next.card?.cart.lines.length,2)
    assert.ok(next.card?.cart.lines.every(l=>l.quantity===1))
  })

  await t.test('price, rating and speed order eligible dishes before truncating results',async()=>{
    const user=await token()
    const client=await open(user)
    for (const sort_by of ['price','eta','rating'] as const) {
      const menu=await call(client,'search_restaurants',{sort_by,limit:20})
      const values=menu.restaurants.map(r=>r.dishes[0]!).map(d=>sort_by==='eta'?d.eta_minutes:sort_by==='rating'?-d.rating:d.price)
      assert.ok(values.length>1)
      assert.deepEqual(values,[...values].sort((a,b)=>a-b))
    }
    const request=await chat(user,'Show me the cheapest lunch options')
    assert.equal(request.options?.[0]?.reason,'Price pick')
    assert.ok(request.options!.every(o=>o.total>=request.options![0]!.total))
  })

  await t.test('browsing a list is read-only until selection and a named correction affects just one line',async()=>{
    const u=await token({...info,budget:2500})
    const suggestion=await chat(u,'Show me idli and masala dosa under ₹1800')
    assert.equal(suggestion.cart?.lines.length,0)
    assert.equal(suggestion.kind,'status',suggestion.text)
    const add=await chat(u,'add this')
    assert.equal(add.card?.cart.lines.length,2,add.text)
    assert.equal(add.card?.cart.effective_budget,1799)
    const edit=await chat(u,'Change the idli to two')
    assert.equal(edit.card?.cart.lines.find(l=>/idli/i.test(l.name))?.quantity,2,edit.text)
    assert.equal(edit.card?.cart.lines.find(l=>/dosa/i.test(l.name))?.quantity,1)
  })

  await t.test('ranked options require a valid, current selection and preserve exclusions',async()=>{
    const u=await token({...info,allergens:[]})
    const first=await chat(u,'Suggest a meal under ₹400, no peanuts')
    assert.equal(first.options?.length,3,first.text)
    assert.equal(new Set(first.options!.map(o=>o.id)).size,3)
    assert.ok(first.options!.every(o=>o.total<400 && !o.allergens.includes('peanut')))
    assert.equal(first.cart?.total,0)
    const selected=await chat(u,'dusra wala add karo')
    assert.equal(selected.card?.cart.lines[0]?.dish_id,first.options![1]!.id,selected.text)
    assert.equal(selected.card?.cart.effective_budget,399)
    assert.deepEqual(selected.card?.cart.constraints.exclude_allergens,['peanut'])
    assert.equal((await chat(u,'add option 2')).kind,'clarify')
    const other=await token()
    await chat(other,'Suggest lunch')
    await call(await open(other),'add_to_cart',{dish_id:'D0001'})
    const stale=await chat(other,'add the second one')
    assert.equal(stale.kind,'clarify')
    assert.equal(stale.cart?.total,343)
  })

  await t.test('chat applies every listed exclusion and the tightest price and ETA to the stored cart', async () => {
    for (const phrase of ['peanut and dairy free', 'no peanuts, dairy, and eggs', 'allergies: peanuts & milk']) {
      const user = await token({...info, allergens:[]})
      const result = await chat(user, 'Order idli under ₹500, max ₹450 within 60 minutes, under 50 minutes. ' + phrase)
      assert.ok(result.card, phrase)
      const limits = result.card.cart.constraints
      assert.ok(limits.exclude_allergens?.includes('peanut'), phrase)
      assert.ok(limits.exclude_allergens?.includes('dairy'), phrase)
      if (phrase.includes('eggs')) assert.ok(limits.exclude_allergens?.includes('egg'))
      assert.equal(limits.max_total,450)
      assert.equal(limits.max_eta_minutes,49)
      assert.deepEqual((await chat(user,'Review cart')).card?.cart.constraints, limits)
    }
  })

  await t.test('an unrecognized allergy in a list stops the request before cart changes', async () => {
    const user = await token({...info, allergens:[]})
    for (const phrase of ['allergies: sesame and dairy', 'no peanuts, dairy, and mustard']) {
      const result = await chat(user, 'Order idli. ' + phrase)
      assert.equal(result.kind, 'refusal')
      assert.equal((await chat(user,'Review cart')).card, undefined)
    }
  })

  await t.test('Genie streams the seeded meal, declines over-budget edits and rejects stale replies', async () => {
    const user = await token()
    const vague = await chat(user,'make it two')
    assert.equal(vague.kind,'clarify')
    assert.equal(vague.text.split('?').length,2)
    const turn = randomUUID()
    const message = 'Something spicy under ₹300 in 30 minutes. No peanuts'
    const first = await chat(user,message,undefined,turn)
    assert.equal(first.kind,'preview')
    assert.equal(first.card?.cart.total,272)
    assert.equal(first.card?.cart.eta_minutes,19)
    assert.ok(first.calls.some(c=>c.name==='search_restaurants'))
    assert.deepEqual(await chat(user,message,undefined,turn), first)
    const over = await chat(user,'yes, but make it two',first.card?.id)
    assert.equal(over.kind,'refusal')
    assert.equal(over.cart?.total,272)
    const latest = await chat(user,'Review cart')
    assert.notEqual(latest.card?.id,first.card?.id)
    assert.equal((await chat(user,'yes',first.card?.id)).kind,'clarify')
    const next = await chat(user,'Review cart')
    assert.equal((await chat(user,'nahi',next.card?.id)).kind,'status')
    assert.equal((await chat(user,'yes',next.card?.id)).kind,'clarify')
  })

  await t.test('a follow-up keeps the stricter total, ETA and every food exclusion', async () => {
    const user = await token({ ...info, allergens:[], budget:900 })
    const question = await chat(user, 'something nice under ₹300 in 50 minutes, no peanuts and dairy')
    assert.equal(question.kind, 'clarify')
    assert.equal(question.cart?.total, 0)
    const answer = await chat(user, 'dosa under ₹700, without eggs or cashews')
    assert.equal(answer.kind, 'preview', answer.text)
    assert.equal(answer.card?.cart.effective_budget, 299)
    assert.equal(answer.card?.cart.constraints.max_eta_minutes, 50)
    assert.deepEqual(answer.card?.cart.constraints.exclude_allergens, ['dairy','egg','peanut','tree_nut'])
    const before = answer.card?.cart
    for (const message of ["don't make it two", "make it cheaper", 'add dosa without dairy and sesame', 'no peanuts and kiwi, add dosa']) {
      const blocked = await chat(user,message)
      assert.ok(['clarify','refusal'].includes(blocked.kind), blocked.text)
      assert.deepEqual(blocked.cart,before)
      assert.deepEqual(blocked.calls.map(c=>c.name),['view_cart'])
    }
    const other = await token({ ...info, budget:1000 })
    const two = await chat(other,'mujhe do dosa chahiye ₹700 ke andar, bina moongfali aur doodh')
    assert.equal(two.card?.cart.lines[0]?.quantity,2, two.text)
    assert.equal(two.card?.cart.effective_budget,700)
    assert.deepEqual(two.card?.cart.constraints.exclude_allergens,['dairy','peanut'])
  })

  await t.test('shared OpenAI limits, duplicate turns, rollover and offline cart safety', async () => {
    const saved = {...process.env}
    const request = async () => {
      const user = await token()
      const id = randomUUID()
      await chat(user,'view cart',undefined,id)
      const owner = (await pool.query('SELECT owner_id FROM chat_turns WHERE turn_id=$1',[id])).rows[0].owner_id
      return {user,id,owner}
    }
    const [a,b] = await Promise.all([request(),request()])
    let calls = 0
    const outage = async () => { calls++; return new Response(null,{status:503}) }
    const attempt = (r:typeof a) => budgetedPlan(pool,r.owner,r.id,'dosa',outage)
    try {
      Object.assign(process.env,{GENIE_MODEL:'gpt-4.1-mini',GENIE_CHAT_URL:'https://api.openai.com/v1/chat/completions',
        GENIE_DAILY_CENTS:'1',GENIE_TOTAL_CENTS:'2',GENIE_USER_DAILY_CALLS:'1',GENIE_MAX_CALLS:'100'})
      assert.equal((await attempt(a))?.usage.outcome,'failed')
      assert.equal(await attempt(a),null)
      const id = randomUUID()
      await chat(a.user,'view cart',undefined,id)
      assert.equal(await attempt({...a,id}),null)
      assert.equal(calls,1)
      assert.equal((await attempt(b))?.usage.outcome,'failed')
      process.env.GENIE_USER_DAILY_CALLS='10'
      const race = await Promise.all([attempt({...a,id}),attempt(await request())])
      assert.equal(race.filter(Boolean).length,1)
      assert.equal(calls,3)
      assert.equal(await attempt(await request()),null)
      await pool.query('UPDATE ai_usage SET day_ist=day_ist-1')
      process.env.GENIE_TOTAL_CENTS='1'
      assert.equal(await attempt(await request()),null)
      process.env.GENIE_TOTAL_CENTS='2'
      const c = await request()
      const reply = await budgetedPlan(pool,c.owner,c.id,'dosa',async () => Response.json({
        usage:{prompt_tokens:400,completion_tokens:25},choices:[{finish_reason:'tool_calls',
          message:{tool_calls:[{function:{name:'clarify',arguments:'{}'}}]}}],
      }))
      assert.equal(reply?.usage.outcome,'abstained')
      assert.equal((await pool.query('SELECT micro_usd FROM ai_usage WHERE settled')).rows[0].micro_usd,200)
      process.env.GENIE_API_KEY='offline-fixture'
      process.env.GENIE_TOTAL_CENTS='invalid'
      process.env.GENIE_ROUTING='unmatched'
      const local = await chat(a.user,'order dosa under 400')
      assert.equal(local.kind,'preview')
      assert.equal(local.usage,undefined)
      process.env.GENIE_ROUTING='full'
      const offer = await chat(c.user,'order dosa under 400')
      assert.equal(offer.kind,'status')
      assert.equal(offer.cart?.total,0)
      assert.deepEqual(offer.calls.map(x=>x.name),['view_cart','search_restaurants'])
      const added = await chat(c.user,'add this')
      assert.equal(added.card?.cart.effective_budget,399)
      const vague = await chat(c.user,'something nice')
      assert.equal(vague.kind,'clarify')
      assert.deepEqual(vague.cart,added.cart)
    } finally {
      for (const key of Object.keys(process.env).filter(k=>k.startsWith('GENIE_'))) delete process.env[key]
      Object.assign(process.env,saved)
    }
  })

  await t.test('OpenAI can select read actions only and must supply one valid proposal', async () => {
    process.env.GENIE_MODEL = 'fixture'
    const action = (name:string,args:object={}) => ({function:{name,arguments:JSON.stringify(args)}})
    let sent = ''
    const propose = (...tool_calls:unknown[]) => planOpenAI('where is my food?',async (_,options)=>{
      sent = String(options?.body)
      return Response.json({choices:[{finish_reason:'tool_calls',message:{tool_calls}}]})
    })
    try {
      assert.equal((await propose(action('track_order'))).usage.outcome,'track_order')
      assert.deepEqual(JSON.parse(sent).tools.map((t:{function:{name:string}})=>t.function.name),
        ['search_restaurants','view_cart','track_order','clarify'])
      assert.equal((await propose(action('view_cart'))).usage.outcome,'view_cart')
      assert.equal((await propose(action('clarify'))).usage.outcome,'abstained')
      for (const calls of [[action('place_order')],[action('track_order',{order_id:'foreign'})],
        [action('add_to_cart')],[action('search_restaurants',{quantity:-1})],[action('view_cart'),action('track_order')]]) {
        assert.equal((await propose(...calls)).usage.outcome,'failed')
      }
      const result = await propose(action('search_restaurants',{query:'dosa',quantity:2,mode:'suggest',
        exclude_allergens:['peanut'],diet:'veg',max_total:299,max_eta_minutes:30}))
      assert.equal(result.rules?.max_total,299)
      assert.equal(result.suggest,true)
    } finally {
      delete process.env.GENIE_MODEL
    }
  })

  await t.test('a provider can suggest a search only, never edit, override limits or place', async t => {
    const requests: string[] = []
    let response: unknown = {}
    let status = 200
    const provider = createServer(async (req,res) => {
      let body = ''
      for await (const chunk of req) body += chunk
      requests.push(body)
      res.writeHead(status, { 'content-type':'application/json' }).end(JSON.stringify(response))
    }).listen(0,'127.0.0.1')
    await once(provider,'listening')
    t.after(() => {
      provider.close()
      delete process.env.GENIE_MODEL
      delete process.env.GENIE_CHAT_URL
    })
    process.env.GENIE_MODEL = 'fixture'
    process.env.GENIE_CHAT_URL = 'http://127.0.0.1:' + (provider.address() as AddressInfo).port
    const user = await token()
    const tool = (name:string,args:unknown) => ({ function:{name,arguments:JSON.stringify(args)} })
    const search = tool('search_restaurants',{query:'dosa'})
    const reply = (...tool_calls:unknown[]) => ({
      choices:[{message:{tool_calls}}],usage:{prompt_tokens:10,completion_tokens:5},
    })
    for (const invalid of [
      reply(tool('place_order',{})), reply(search,search),
      reply(tool('search_restaurants',{query:'dosa',max_price:1000})),
      reply({function:{name:'search_restaurants',arguments:'{'}}),
    ]) {
      response = invalid
      const result = await chat(user,'crispy crepe under ₹300')
      assert.equal(result.kind,'clarify')
      assert.equal(result.usage?.outcome,'failed')
      assert.deepEqual(result.calls.map(c=>c.name),['view_cart'])
    }
    status = 503
    assert.equal((await chat(user,'crispy crepe')).usage?.outcome,'failed')
    status = 200
    response = reply(search)
    const offer = await chat(user,'crispy crepe')
    assert.equal(offer.kind,'status',offer.text)
    assert.equal(offer.cart?.total,0)
    assert.deepEqual(offer.usage,{model:'fixture',input:10,output:5,local:true,outcome:'search'})
    const added = await chat(user,'add this')
    assert.equal(added.card?.cart.effective_budget,299)
    assert.equal((await chat(user,'yes',added.card?.id)).kind,'placed')
    assert.equal(requests.length,6)
    for (const body of requests) {
      assert.ok(!body.includes(user))
      assert.doesNotMatch(body,/place_order|confirmation_id|owner_id|Bengaluru|peanut/)
      assert.equal(JSON.parse(body).tools.length,1)
    }
    process.env.GENIE_MODEL = 'genie-qwen'
    response = { choices:[{message:{content:'{"query":"dosa"}'}}] }
    for (const vague of ['anything tasty', 'कुछ अच्छा', 'डोसा नहीं']) {
      const answer = await chat(user,vague)
      assert.equal(answer.kind,'clarify')
      assert.equal(answer.usage?.outcome,'abstained')
      assert.deepEqual(answer.calls.map(c=>c.name),['view_cart'])
    }
    for (const phrase of ['dosai','मुझे डोसा चाहिए']) {
      const answer = await chat(user,phrase)
      assert.equal(answer.usage?.outcome,'search')
      assert.equal(answer.kind,'status')
      assert.equal(answer.cart?.total,0)
      assert.deepEqual(answer.calls.map(c=>c.name),['view_cart','search_restaurants'])
      assert.equal((await chat(user,'yes')).kind,'clarify')
    }
    assert.equal(JSON.parse(requests.at(-1)!).response_format.type,'json_schema')
  })

  await t.test('Genie handles Hinglish edits, swaps and card-bound double approval', async () => {
    const user = await token({ ...info, city:'Pune', budget:10000 })
    const preview = await chat(user,'Order a Kadai Paneer')
    assert.equal(preview.kind,'preview')
    const two = await chat(user,'do kar do')
    assert.equal(two.card?.cart.lines[0]?.quantity,2)
    const swap = await chat(user,'swap the paneer for something less spicy')
    assert.equal(swap.kind,'preview')
    assert.notEqual(swap.card?.cart.lines[0]?.dish_id,two.card?.cart.lines[0]?.dish_id)
    assert.equal(swap.card?.cart.lines[0]?.quantity,2)
    const high = await chat(user,'make it 25')
    assert.ok(high.card && high.card.cart.total > 2000)
    const one = await chat(user,'haan',high.card.id)
    assert.ok(one.card?.extra && !one.order)
    assert.notEqual(one.card.id,high.card.id)
    const id = randomUUID()
    const placed = await chat(user,'yes',one.card.id,id)
    assert.equal(placed.kind,'placed')
    assert.equal((await chat(user,'yes',one.card.id,id)).order?.order_id,placed.order?.order_id)
    const other = await token()
    assert.equal((await chat(other,'yes',one.card.id)).kind,'clarify')
    assert.equal((await chat(user,'Track my order')).order?.status,'PLACED')
  })

  await t.test('a named restaurant cannot silently replace a requested dish with its top pick', async () => {
    const user = await token()
    for (const phrase of ['order paneer from Chaat Hub 1', 'order idli from Unknown Kitchen', 'order dosa from Chaat Hub 1 under ₹50']) {
      const result = await chat(user,phrase)
      assert.equal(result.kind,'refusal',result.text)
      assert.equal(result.cart?.total,0)
    }
    const result = await chat(user,'order idli from Chaat Hub 1')
    assert.equal(result.card?.cart.restaurant_id,'R001')
    assert.match(result.card?.cart.lines[0]?.name ?? '',/Idli/)
  })

  await t.test('a missing venue offers a verified alternative without mutating the cart', async () => {
    const user = await token()
    const reply = await chat(user,'order from Imaginary Cafe 987, whatever they recommend')
    assert.equal(reply.kind,'refusal')
    assert.match(reply.text,/add this/)
    assert.equal(reply.cart?.total,0)
    assert.ok(!reply.calls.some(c=>c.name==='add_to_cart'))
    const accepted = await chat(user,'add this')
    assert.equal(accepted.kind,'preview')
    assert.ok(accepted.card && reply.text.includes(accepted.card.restaurant))
    assert.ok(!accepted.order)
  })

  await t.test('meal ranking changes with IST and never mutates the cart on a suggestion',async ()=>{
    const user=await token()
    const mcp=await open(user)
    const previous=now
    try {
      now=Date.parse('2026-12-24T05:29:00Z')
      const morning=await call(mcp,'search_restaurants',{preference:'now'})
      assert.match(morning.restaurants[0]!.dishes[0]!.name,/dosa|idli|upma|medu vada|paratha/i)
      assert.match((await chat(user,'What should I eat right now?')).text,/breakfast pick/)
      now+=60000
      const lunch=await chat(user,'Kya khaun under 350?')
      assert.match(lunch.text,/lunch pick/)
      assert.equal(lunch.cart?.total,0)
      assert.equal(lunch.suggestedRevision,lunch.cart?.revision)
      const add=await chat(user,'Add this')
      assert.equal(add.kind,'preview')
      assert.equal(add.cart?.effective_budget,349)
    } finally { now=previous }
  })

  await t.test('usual and last use scoped delivered IDs, frequency, live restrictions and fresh consent',async ()=>{
    const user=await token()
    const client=await open(user)
    const other=await open(await token())
    async function buy(dish_id:string,cancel=false) {
      await call(client,'add_to_cart',{dish_id})
      const {confirmation_id}=await call(client,'preview_order')
      const {order}=await call(client,'place_order',{confirmation_id})
      if(cancel) await call(client,'cancel_order',{order_id:order!.order_id})
      now+=61000
      await tick(pool,now)
    }
    await buy('D0003')
    await buy('D0003')
    await buy('D0005')
    await buy('D0001',true)
    assert.equal((await call(other,'search_restaurants',{preference:'usual'})).restaurants.length,0)
    const usual=await chat(user,'Suggest my usual')
    assert.match(usual.text,/2 times/)
    assert.match(usual.text,/Rava Upma/)
    assert.equal(usual.cart?.total,0)
    assert.equal((await chat(user,'yes')).kind,'clarify')
    const last=await chat(user,'Same as last time')
    assert.match(last.text,/Idli Sambar/)
    assert.equal((await chat(user,'my usual under 100')).kind,'clarify')
    await chat(user,'no')
    const safe=await chat(user,'my usual without gluten')
    assert.match(safe.text,/Idli Sambar/)
    const preview=await chat(user,'add this')
    assert.equal(preview.card?.cart.lines[0]?.dish_id,'D0005')
    assert.deepEqual(preview.card?.cart.constraints.exclude_allergens,['gluten'])
    assert.ok(!preview.order)
  })

  await t.test('meal planning is read-only, capped and adds the reviewed pair atomically',async()=>{
    const u=await token({...info,budget:2000})
    const plan=await chat(u,'Plan a meal for 4 under ₹1200')
    assert.equal(plan.kind,'status',plan.text)
    assert.ok(!plan.calls.some(c=>c.name==='add_to_cart'))
    const added=await chat(u,'add this')
    assert.equal(added.kind,'preview',added.text)
    assert.equal(added.cart!.lines.length,2)
    assert.equal(added.cart!.lines.reduce((s,l)=>s+l.quantity,0),4)
    assert.ok(added.cart!.total<1200)
    const nope=await chat(await token(),'Plan a meal for 4 under ₹100')
    assert.equal(nope.kind,'refusal')
    const guest=await token()
    const choices=await chat(guest,'Compare cuisines')
    assert.ok(choices.options && choices.options.length>=2)
    assert.equal(new Set(choices.options.map(x=>x.reason)).size,choices.options.length)
    await chat(guest,'skip the first')
    const stats=await fetch(base+'/api/memory',{headers:{authorization:'Bearer '+guest}})
    assert.equal((await stats.json()).skipped,1)
  })
  await t.test('weather retries one transient status but shares rate-limit cooldown',async()=>{
    let requests=0,now=0
    const read=weatherClient(async()=>{
      requests++
      if(requests===1) return new Response(null,{status:503})
      if(requests===2) return new Response(null,{status:429,headers:{'Retry-After':'90'}})
      return Response.json({current:{temperature_2m:32,precipitation:0}})
    },()=>now)
    assert.equal(await read('Mumbai'),null)
    now=70000
    assert.equal(await read('Delhi'),null)
    assert.equal(requests,2)
    now=90000
    assert.equal(await read('Delhi'),'hot')
  })
  await t.test('city weather caches simultaneous requests and handles provider outages',async()=>{
    const urls:string[]=[]
    let time=0
    const read=weatherClient(async url=>{
      urls.push(String(url))
      if(urls.length===2) throw Error('Offline')
      return Response.json({current:{temperature_2m:26,precipitation:1}})
    },()=>time)
    assert.deepEqual(await Promise.all([read('Delhi'),read('Delhi')]),['rainy','rainy'])
    assert.equal(urls.length,1)
    assert.equal(urls[0],'https://api.open-meteo.com/v1/forecast?latitude=28.61&longitude=77.21&current=temperature_2m,precipitation')
    time+=901000
    assert.equal(await read('Delhi'),null)
    time+=59000
    assert.equal(await read('Delhi'),null)
    assert.equal(urls.length,2)
    time+=1000
    assert.equal(await read('Delhi'),'rainy')
    assert.equal(urls.length,3)
  })
  await t.test('memory reset excludes past deliveries without deleting receipts',async()=>{
    const user=await token()
    const c=await open(user)
    await call(c,'add_to_cart',{dish_id:'D0005'})
    const quote=await call(c,'preview_order')
    const {order}=await call(c,'place_order',{confirmation_id:quote.confirmation_id})
    now+=61000
    await tick(pool,now)
    assert.equal((await call(c,'search_restaurants',{preference:'usual'})).restaurants.length,1)
    const stats=async (token:string)=>(await fetch(base+'/api/memory',{headers:{authorization:'Bearer '+token}})).json()
    const memory=await stats(user)
    assert.equal(memory.deliveries,1)
    assert.equal(memory.spend,286)
    assert.equal(memory.cuisine,'South Indian')
    assert.equal((await stats(await token())).deliveries,0)
    const reset=await fetch(base+'/api/memory',{method:'DELETE',headers:{authorization:'Bearer '+user}})
    assert.equal(reset.status,204)
    assert.equal((await stats(user)).deliveries,0)
    assert.match(reset.headers.get('x-request-id')!,/^[a-f0-9-]{36}$/)
    assert.equal((await call(c,'search_restaurants',{preference:'usual'})).restaurants.length,0)
    assert.equal((await call(c,'track_order',{order_id:order!.order_id})).status,'DELIVERED')
  })
  await t.test('group subtotals are owner-scoped, survive link rotation and follow host edits',async()=>{
    const host=await token({...info,budget:2000})
    const guest=await token({...info,budget:500})
    const h=await open(host)
    const op=async(user:string,body:object)=>post('/api/group',body,{authorization:'Bearer '+user})
    const cart=await call(h,'add_to_cart',{dish_id:'D0001'})
    const start=async(revision:number)=>(await (await op(host,{action:'start',revision})).json()).invite
    const first=await start(cart.revision)
    const add={action:'add',dish_id:'D0005',alias:'Asha',revision:cart.revision,invite:first}
    const updated=await (await op(guest,add)).json()
    const invite=await start(updated.revision)
    const menu=await (await op(guest,{action:'menu',invite})).json()
    assert.equal(menu.my_total,286)
    assert.equal(menu.remaining,214)
    assert.equal((await op(guest,{...add,revision:updated.revision,invite})).status,404)
    const status=async(who:string)=>(await (await op(who,{action:'status'})).json()).contributions
    assert.deepEqual(await status(host),[{alias:'Asha',quantity:1,total:286}])
    assert.deepEqual(await status(guest),[])
    await call(h,'add_to_cart',{action:'remove',dish_id:'D0005'})
    assert.deepEqual(await status(host),[])
  })
  await t.test('group invites constrain both profiles, serialize additions and never delegate checkout',async ()=>{
    const host = await token({...info,budget:800})
    const guest = await token({...info,allergens:['gluten'],diet:'nonveg'})
    const h = await open(host)
    const g = await open(guest)
    const group = (user:string,body:object) => post('/api/group',body,{authorization:'Bearer '+user})
    const cart = await call(h,'add_to_cart',{dish_id:'D0001'})
    const issue = async (revision:number) => {
      const r = await group(host,{action:'start',revision})
      assert.equal(r.status,200)
      return (await r.json()).invite as string
    }
    const firstLink = await issue(cart.revision)
    const invite = await issue(cart.revision)
    assert.equal((await group(guest,{action:'menu',invite:firstLink})).status,404)
    assert.equal((await post('/api/group',{action:'menu',invite})).status,401)
    assert.equal((await group(guest,{action:'place_order',invite})).status,400)
    const menu = await (await group(guest,{action:'menu',invite})).json()
    assert.deepEqual(Object.keys(menu).sort(),['count','dishes','expires','my_total','remaining','restaurant','revision'])
    const add = (dish_id:string,revision=cart.revision)=>group(guest,{action:'add',invite,dish_id,revision})
    for (const dish of ['D0002','D0003','D0010','D0407']) assert.equal((await add(dish)).status,404)
    const preview = await call(h,'preview_order')
    const race = await Promise.all([add('D0005'),add('D0005')])
    assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
    const updated = await call(h,'view_cart')
    assert.equal(updated.total,629)
    assert.equal((await add('D0005',updated.revision)).status,404)
    assert.equal((await call(g,'view_cart')).total,0)
    await rejected(h,'place_order',{confirmation_id:preview.confirmation_id},'INVALID_CONFIRMATION')
    await group(guest,{action:'stop'})
    assert.equal((await group(guest,{action:'menu',invite})).status,200)
    await group(host,{action:'stop'})
    assert.equal((await group(guest,{action:'menu',invite})).status,404)
    const expired = await issue(updated.revision)
    await pool.query('UPDATE group_invites SET expires_at=now() WHERE digest=$1',[digest(expired)])
    assert.equal((await group(guest,{action:'menu',invite:expired})).status,404)
    const active = await issue(updated.revision)
    const {confirmation_id} = await call(h,'preview_order')
    await rejected(g,'place_order',{confirmation_id},'INVALID_CONFIRMATION')
    assert.equal((await call(h,'place_order',{confirmation_id})).order?.total,629)
    assert.equal((await group(guest,{action:'menu',invite:active})).status,404)
  })

  await t.test('signup, profile, logout, revocation, login and protected profile update', async () => {
    const account = { email: 'test@example.org', password: randomUUID() }
    const profile = { ...info, address: 'Test address', lat: 12.97, lng: 77.58 }
    const created = await post('/api/signup', { ...account, profile })
    const cookie = created.headers.get('set-cookie')!.split(';')[0]!
    const get = () => fetch(base + '/api/profile', { headers: { cookie } })
    assert.deepEqual(await (await get()).json(), { ...profile, revision: 0 })
    assert.equal((await post('/api/profile', { ...profile, budget: 700 }, { cookie }, 'PUT')).status, 200)
    assert.equal((await post('/api/logout', {}, { cookie })).status, 204)
    assert.equal((await get()).status, 401)
    assert.equal((await post('/api/login', { ...account, password: randomUUID() })).status, 401)
    assert.equal((await post('/api/login', account)).status, 200)
    await pool.query('UPDATE credentials SET expires_at=now() WHERE digest=$1', [digest(first)])
    assert.equal((await post('/api/commerce/view_cart', {}, { authorization: 'Bearer ' + first })).status, 401)
  })
})
