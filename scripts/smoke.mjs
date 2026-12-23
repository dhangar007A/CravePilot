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
async function user() {
  const response = await request('/api/eval/token', { diet:'veg', allergens:['peanut'], city:'Bengaluru', budget:500 })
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
  return async (name, args = {}, reject = '') => {
    const result = await client.callTool({ name, arguments:args })
    if (reject) {
      assert.ok(result.isError && JSON.stringify(result.content).includes(reject), name + ' expected ' + reject)
      return
    }
    assert.ok(!result.isError, name + ' failed')
    return outputs[name].parse(result.structuredContent)
  }
}
try {
  assert.equal((await (await request('/health')).json()).ready, true)
  assert.equal((await request('/')).status, 200)
  assert.equal((await request('/mcp', {})).status, 401)
  assert.equal((await request('/api/eval/token', {}, 'https://untrusted.invalid')).status, 403)
  const a = await user()
  const b = await user()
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
  console.log(url.origin, 'PASS • readiness, auth, origin, eight MCP schemas, diet, allergens, closure, isolation, checkout, replay and cancellation')
} finally {
  await Promise.allSettled(clients.map(client => client.close()))
}
