// Recreate the app (including its in-memory secrets) against one private test schema.
import pg from 'pg'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {createApp} from '../dist/apps/server/src/app.js'
import {migrate,seed} from '../dist/packages/commerce/src/db.js'

for(const key of ['GENIE_CHAT_URL','GENIE_MODEL','GENIE_API_KEY']) delete process.env[key]
const connectionString=process.env.TEST_DATABASE_URL
assert.ok(connectionString && new URL(connectionString).pathname.endsWith('_test'))
const schema='restart_'+randomUUID().replaceAll('-','')
const admin=new pg.Pool({connectionString})
const pool=new pg.Pool({connectionString,options:'-c search_path='+schema})
let server,url,token
async function start(){
  server=createApp(pool).listen(0,'127.0.0.1')
  await once(server,'listening')
  url='http://127.0.0.1:'+server.address().port
}
async function post(path,data){
  const res=await fetch(url+'/api/'+path,{method:'POST',signal:AbortSignal.timeout(15000),
    headers:{'Content-Type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(data)})
  assert.equal(res.status,200)
  return res
}
async function chat(message,reply_to_card_id){
  const res=await post('chat',{message,reply_to_card_id,turn_id:randomUUID()})
  const last=JSON.parse((await res.text()).trim().split('\n').at(-1))
  assert.equal(last.type,'done')
  return last.result
}
try{
  await admin.query('CREATE SCHEMA '+schema)
  await migrate(pool)
  await seed(pool)
  await start()
  token=(await (await post('eval/token',{city:'Bengaluru',diet:'veg',allergens:['peanut'],budget:500})).json()).token
  const initial=await chat('Order idli')
  assert.equal(initial.kind,'preview')
  await new Promise(resolve=>server.close(resolve))
  assert.deepEqual(await migrate(pool),[])
  await seed(pool)
  await start()
  const stale=await chat('yes',initial.card.id)
  assert.equal(stale.kind,'clarify')
  assert.equal((await pool.query('SELECT id FROM orders')).rowCount,0)
  const review=await chat('Review cart')
  assert.deepEqual(review.card.cart.lines,initial.card.cart.lines)
  assert.notEqual(review.card.id,initial.card.id)
  assert.equal((await chat('yes',review.card.id)).kind,'placed')
  assert.equal((await pool.query('SELECT id FROM orders')).rowCount,1)
  console.log('PASS: lost approval rejected, cart retained, fresh review committed once')
}finally{
  server?.close()
  await pool.end()
  await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE')
  await admin.end()
}
