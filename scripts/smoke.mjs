import assert from 'node:assert/strict'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { outputs } from '../dist/packages/contracts/src/index.js'

const url = new URL(process.argv[2] ?? 'http://127.0.0.1:3000')
assert.ok(url.protocol === 'https:' || url.hostname === '127.0.0.1')
assert.ok(!url.username && !url.password && url.pathname === '/' && !url.search && !url.hash)
const request = (path, body, origin = url.origin) => fetch(new URL(path, url), {
  method: body ? 'POST' : 'GET', body: JSON.stringify(body),
  headers: { origin, 'content-type': 'application/json' },
  redirect: 'error', signal: AbortSignal.timeout(90000),
})
const clients = []
async function user(city = 'Bengaluru', budget = 500, allergens = ['peanut']) {
  const response = await request('/api/eval/token', { diet:'veg', allergens, city, budget })
  assert.equal(response.status, 200)
  const { token } = await response.json()
  assert.ok(token)
  const client = new Client({ name:'cravepilot-smoke', version:'1' })
  clients.push(client)
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', url), {
    requestInit: { headers: { authorization:'Bearer ' + token }, redirect:'error' },
  }))
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(t => t.name).sort(), Object.keys(outputs).sort())
  assert.ok(tools.every(t => t.inputSchema.type === 'object' && t.outputSchema?.type === 'object'))
  async function call(name, args = {}, reject = '') {
    const result = await client.callTool({ name, arguments:args })
    if (reject) {
      assert.ok(result.isError && JSON.stringify(result.content).includes(reject), name + ' expected ' + reject)
      return
    }
    assert.ok(!result.isError, name + ' failed')
    return outputs[name].parse(result.structuredContent)
  }
  async function firstEvent(cursor = '0') {
    const response = await fetch(new URL('/api/events', url), {
      headers: { authorization:'Bearer ' + token, 'last-event-id':cursor, origin:url.origin },
      redirect:'error', signal:AbortSignal.timeout(12000),
    })
    assert.equal(response.status,200)
    assert.match(response.headers.get('content-type') ?? '', /^text\/event-stream/)
    let buffer = ''
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      buffer += chunk
      if (!buffer.includes('\n\n')) continue
      const first = buffer.split('\n\n')[0]
      if (first === ': heartbeat') return null
      const id = first.match(/^id: (\d+)$/m)?.[1]
      const data = first.match(/^data: (.+)$/m)?.[1]
      assert.ok(id && data)
      return { id, ...JSON.parse(data) }
    }
    throw new Error('Event stream ended without a frame')
  }
  async function chat(message) {
    const reply = await fetch(new URL('/api/chat',url), {
      method:'POST', headers:{ authorization:'Bearer '+token, origin:url.origin, 'content-type':'application/json' },
      body:JSON.stringify({message,turn_id:crypto.randomUUID()}), redirect:'error', signal:AbortSignal.timeout(30000),
    })
    assert.equal(reply.status,200)
    const last = JSON.parse((await reply.text()).trim().split('\n').at(-1))
    assert.equal(last.type,'done')
    return last.result
  }
  const memory=async(method='GET')=>{
    const res=await fetch(new URL('/api/memory',url),{method,headers:{authorization:'Bearer '+token,origin:url.origin},
      redirect:'error',signal:AbortSignal.timeout(15000)})
    assert.equal(res.status,method==='GET'?200:204)
    assert.ok(res.headers.get('x-request-id'))
    return method==='GET'?res.json():null
  }
  return { call, firstEvent, chat, client, memory }
}
async function safetyChecks() {
  const batchUser=await user('Bengaluru',1500)
  const batch=batchUser.call
  const matches=await batch('search_restaurants',{query:'Chaat Hub 1',dish_queries:['idli','masala dosa']})
  const pair=matches.restaurants.find(r=>r.restaurant.id==='R001').dishes
  assert.equal(pair.length,2)
  assert.match(pair[0].name,/idli/i)
  assert.match(pair[1].name,/masala dosa/i)
  const before=await batch('view_cart')
  const head={dish_id:pair[0].id,expected_revision:before.revision}
  await batch('add_to_cart',{...head,additional_items:[{dish_id:'D0010',quantity:1}]},'ALLERGEN_CONFLICT')
  assert.deepEqual(await batch('view_cart'),before)
  const combined=await batch('add_to_cart',{...head,additional_items:[{dish_id:pair[1].id,quantity:2}]})
  assert.equal(combined.revision,before.revision+1)
  assert.equal(combined.total,pair[0].price+pair[1].price*2)
  assert.equal(combined.lines.length,2)
  console.log('PASS • one restaurant, atomic batch rejection and combined total')
  for (const [city, ids] of Object.entries({
    Bengaluru:['R007'], Pune:['R023','R041','R077'], Hyderabad:['R058','R118'], Chennai:['R096'], Delhi:['R111'],
  })) {
    const {call} = await user(city)
    for (const restaurant_id of ids) {
      const menu = await call('get_menu',{restaurant_id})
      assert.equal(menu.restaurant.id,restaurant_id)
      assert.ok(!JSON.stringify(menu).includes('"description"'))
    }
    assert.equal((await call('view_cart')).total,0)
  }
  const {chat,call,client} = await user('Bengaluru',1000,[])
  assert.equal((await chat('Order idli. Allergies: sesame and dairy')).kind,'refusal')
  assert.equal((await call('view_cart')).total,0)
  const result = await chat('Order idli under ₹500, max ₹450 within 60 minutes, under 50 minutes. Peanut and dairy free.')
  assert.equal(result.kind,'preview')
  const cart = await call('view_cart')
  assert.deepEqual(cart.constraints.exclude_allergens,['dairy','peanut'])
  assert.equal(cart.constraints.max_total,450)
  assert.equal(cart.constraints.max_eta_minutes,49)
  await call('add_to_cart',{dish_id:cart.lines[0].dish_id,action:'remove',expected_revision:cart.revision})
  await call('add_to_cart',{dish_id:'D0003'})
  const stale = await call('preview_order')
  await call('add_to_cart',{dish_id:'D0003',quantity:2,action:'set'})
  await call('place_order',{confirmation_id:stale.confirmation_id},'INVALID_CONFIRMATION')
  const fresh = await call('preview_order')
  const attempts = await Promise.all([1,2].map(()=>client.callTool({
    name:'place_order',arguments:{confirmation_id:fresh.confirmation_id},
  })))
  const wins = attempts.filter(x=>!x.isError)
  assert.equal(wins.length,1)
  assert.ok(attempts.some(x=>x.isError && JSON.stringify(x.content).includes('INVALID_CONFIRMATION')))
  const {order} = outputs.place_order.parse(wins[0].structuredContent)
  assert.equal(order.total,fresh.cart.total)
  assert.equal((await call('cancel_order',{order_id:order.order_id})).status,'CANCELLED')
  console.log('PASS • eight menu projections, chat limits, unsupported allergy, stale approval and concurrent placement')
}
try {
  assert.equal((await (await request('/health')).json()).ready, true)
  assert.equal((await request('/')).status, 200)
  assert.equal((await request('/mcp', {})).status, 401)
  assert.equal((await request('/api/eval/token', {}, 'https://untrusted.invalid')).status, 403)
  const { call:a, firstEvent, memory } = await user()
  const { call:b, firstEvent:otherEvent } = await user()
  await a('add_to_cart', { dish_id:'D0010' }, 'ALLERGEN_CONFLICT')
  await a('add_to_cart', { dish_id:'D0301' }, 'CLOSED')
  assert.equal((await a('view_cart')).total, 0)
  const search = await a('search_restaurants', { min_spice:4, max_price:299, max_eta_minutes:30 })
  const hit = search.restaurants[0]
  const dish = hit.dishes[0]
  assert.ok(dish.price < 300 && dish.eta_minutes <= 30 && dish.spice_level >= 4 &&
    dish.veg_type === 'veg' && !dish.allergens.includes('peanut'))
  const menu = await a('get_menu', { restaurant_id:hit.restaurant.id })
  assert.ok(menu.dishes.some(d => d.id === dish.id))
  const cart = await a('add_to_cart', { dish_id:dish.id })
  assert.equal((await b('view_cart')).total, 0)
  const preview = await a('preview_order', { expected_revision:cart.revision })
  assert.equal(preview.cart.total, dish.price)
  const approval = { confirmation_id:preview.confirmation_id }
  await b('place_order', approval, 'INVALID_CONFIRMATION')
  const { order } = await a('place_order', approval)
  assert.equal(order.total, dish.price)
  await a('place_order', approval, 'INVALID_CONFIRMATION')
  const receipt = { order_id:order.order_id }
  await b('track_order', receipt, 'NOT_FOUND')
  assert.equal((await a('track_order', receipt)).total, dish.price)
  assert.equal((await a('cancel_order', receipt)).status, 'CANCELLED')
  const initial = await firstEvent()
  assert.ok(initial?.order_id === order.order_id && initial.status === 'PLACED')
  const next = await firstEvent(initial.id)
  assert.ok(next?.order_id === order.order_id && next.status !== 'PLACED')
  assert.ok(await otherEvent() === null)

  const { call:large } = await user('Pune',3000)
  await large('add_to_cart', { dish_id:'D0407', quantity:10 })
  const quote = await large('preview_order')
  assert.equal(quote.cart.total,2860)
  const extra = await large('place_order', { confirmation_id:quote.confirmation_id })
  assert.equal(extra.status,'NEEDS_SECOND_CONFIRMATION')
  await large('track_order', { preview_ref:quote.preview_ref }, 'NO_RECEIPT_YET')
  const placed = await large('place_order', { confirmation_id:extra.approval.confirmation_id })
  assert.equal(placed.order.total,2860)
  assert.equal((await large('cancel_order', { order_id:placed.order.order_id })).status,'CANCELLED')
  assert.equal((await a('search_restaurants',{preference:'usual'})).restaurants.length,0)
  assert.ok((await a('search_restaurants',{preference:'now'})).restaurants.length)
  if (process.argv.includes('--safety')) await safetyChecks()
  if (process.argv.includes('--delivery')) {
    await a('add_to_cart',{dish_id:'D0003'})
    const nextQuote = await a('preview_order')
    const nextOrder = await a('place_order',{confirmation_id:nextQuote.confirmation_id})
    console.log('Waiting for the simulated delivery before checking recommendations')
    await new Promise(resolve=>setTimeout(resolve,62000))
    const delivered = await a('track_order',{order_id:nextOrder.order.order_id})
    assert.equal(delivered.status,'DELIVERED')
    const usual = await a('search_restaurants',{preference:'usual'})
    assert.deepEqual(usual.restaurants.flatMap(r=>r.dishes.map(d=>[d.id,d.previous_orders])),[['D0003',1]])
    assert.equal((await a('search_restaurants',{preference:'usual',exclude_allergens:['gluten']})).restaurants.length,0)
    assert.equal((await b('search_restaurants',{preference:'usual'})).restaurants.length,0)
    assert.equal((await a('view_cart')).total,0)
    assert.equal((await memory()).deliveries,1)
    await memory('DELETE')
    assert.equal((await memory()).deliveries,0)
    assert.equal((await a('search_restaurants',{preference:'usual'})).restaurants.length,0)
    assert.equal((await a('track_order',{order_id:nextOrder.order.order_id})).status,'DELIVERED')
    console.log('PASS • delivery memory, current exclusions, isolation, reset and retained receipt')
  }
  console.log(url.origin, 'PASS • readiness, auth, origin, eight MCP schemas, diet, allergens, closure, isolation, checkout, replay, cancellation, SSE reconnect and double approval')
} finally {
  await Promise.allSettled(clients.map(client => client.close()))
}
