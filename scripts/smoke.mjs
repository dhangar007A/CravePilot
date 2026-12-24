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
async function user(city = 'Bengaluru', budget = 500) {
  const response = await request('/api/eval/token', { diet:'veg', allergens:['peanut'], city, budget })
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
  return { call, firstEvent }
}
try {
  assert.equal((await (await request('/health')).json()).ready, true)
  assert.equal((await request('/')).status, 200)
  assert.equal((await request('/mcp', {})).status, 401)
  assert.equal((await request('/api/eval/token', {}, 'https://untrusted.invalid')).status, 403)
  const { call:a, firstEvent } = await user()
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
    console.log('PASS • delivery memory, current exclusions, isolation and unchanged cart')
  }
  console.log(url.origin, 'PASS • readiness, auth, origin, eight MCP schemas, diet, allergens, closure, isolation, checkout, replay, cancellation, SSE reconnect and double approval')
} finally {
  await Promise.allSettled(clients.map(client => client.close()))
}
