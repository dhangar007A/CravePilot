import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createApp } from '../dist/apps/server/src/app.js'
import { configuredOpenAI } from '../dist/apps/server/src/genie/openai.js'
import { connect } from '../dist/packages/commerce/src/db.js'

if (!configuredOpenAI() || process.env.GENIE_MODEL !== 'gpt-4.1-mini' || process.env.ALLOW_PAID_EVAL !== 'yes')
  throw new Error('Requires the official GPT-4.1 mini configuration and ALLOW_PAID_EVAL=yes')
process.env.GENIE_MAX_CALLS = '3'
process.env.GENIE_ROUTING = 'full'
const pool = connect()
const app = createApp(pool).listen(0,'127.0.0.1')
try {
  await once(app,'listening')
  const post = async (path,body,token) => {
    const res = await fetch('http://127.0.0.1:'+app.address().port+'/api/'+path,{
      method:'POST', headers:{'content-type':'application/json',...(token && {authorization:'Bearer '+token})},
      body:JSON.stringify(body),signal:AbortSignal.timeout(25000),redirect:'error',
    })
    assert.equal(res.status,200)
    return res
  }
  const {token} = await (await post('eval/token',{city:'Bengaluru',diet:'veg',budget:700,allergens:['peanut']})).json()
  const chat = async (message,reply_to_card_id) => {
    const res = await post('chat',{message,reply_to_card_id,turn_id:randomUUID()},token)
    const result = JSON.parse((await res.text()).trim().split('\n').at(-1)).result
    console.log(result.kind,result.usage ?? 'controller',result.calls.map(c=>c.name))
    return result
  }
  const suggestion = await chat('Could you recommend a dosai for me?')
  assert.equal(suggestion.usage?.outcome,'search')
  assert.equal(suggestion.kind,'status')
  assert.equal(suggestion.cart.total,0)
  const preview = await chat('add this')
  assert.match(preview.card.cart.lines[0].name,/dosa/i)
  const two = await chat('make it two')
  assert.equal(two.card.cart.lines[0].quantity,2)
  const cart = await chat('How much is in my basket right now?')
  assert.equal(cart.usage?.outcome,'view_cart')
  assert.equal(cart.cart.total,two.card.cart.total)
  assert.equal((await chat('yes',two.card.id)).kind,'clarify')
  const current = await chat('review cart')
  const placed = await chat('yes',current.card.id)
  assert.ok(placed.order && !placed.usage)
  const tracked = await chat('Has the kitchen started preparing my food yet?')
  assert.equal(tracked.usage?.outcome,'track_order')
  assert.equal(tracked.order.order_id,placed.order.order_id)
  assert.equal((await chat('cancel my order')).kind,'cancelled')
} finally {
  app.close()
  await pool.end()
}
