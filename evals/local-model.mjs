// Optional local-only, end-to-end probes. These are separate from the 40 official intents.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const base = 'http://127.0.0.1:3000/api/'
const post = (path, body, token) => fetch(base + path,{
  method:'POST', headers:{'content-type':'application/json',...(token && {authorization:'Bearer ' + token})},
  redirect:'error', signal:AbortSignal.timeout(25000), body:JSON.stringify(body),
})
const probes = [
  ['I would like a dosai', /dosa/i],
  ['मेरे लिए इडली', /idli/i],
  ['मुझे मसाला डोसा चाहिए', /masala dosa/i],
  ['something nice', null],
  ['I want a pizza', null],
]
let failures = 0
for (const [i,[message,expected]] of probes.entries()) {
  const start = performance.now()
  try {
    const { token } = await (await post('eval/token',{
      city:'Bengaluru',diet:'veg',allergens:['peanut'],budget:500,
    })).json()
    assert.ok(token)
    async function send(message, reply_to_card_id) {
      const res = await post('chat',{turn_id:randomUUID(),message,reply_to_card_id},token)
      assert.equal(res.status,200)
      const events = (await res.text()).trim().split('\n').map(line=>JSON.parse(line))
      return events.at(-1).result
    }
    const first = await send(message)
    assert.ok(first.usage?.local && first.usage.model === 'genie-qwen' && first.usage.output > 0)
    assert.ok(!first.card && !first.order && first.cart.total === 0)
    if (expected) {
      assert.equal(first.usage.outcome,'search')
      assert.equal(first.kind,'status')
      assert.match(first.text,expected)
      assert.deepEqual(first.calls.map(c=>c.name),['view_cart','search_restaurants'])
      const preview = await send('add this')
      assert.equal(preview.kind,'preview')
      assert.match(preview.card.cart.lines[0].name,expected)
      assert.ok(preview.card.cart.total <= 500 && !preview.order && !preview.usage)
      const order = await send('yes',preview.card.id)
      assert.equal(order.kind,'placed')
      assert.deepEqual(order.order.lines,preview.card.cart.lines)
      assert.equal((await send('cancel my order')).kind,'cancelled')
    } else {
      assert.equal(first.kind,'clarify')
      assert.equal(first.usage.outcome,'abstained')
      assert.deepEqual(first.calls.map(c=>c.name),['view_cart'])
    }
    console.log(i+1,'PASS',Math.round(performance.now()-start)+'ms', JSON.stringify(first.usage))
  } catch (err) {
    failures++
    console.error(i+1,'FAIL',err.name,err.code ?? '')
  }
}
console.log(probes.length-failures, 'of', probes.length, 'supplemental probes passed')
if (failures) process.exitCode = 1
