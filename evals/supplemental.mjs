import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {readFile,writeFile} from 'node:fs/promises'
import pg from 'pg'
import {createApp} from '../dist/apps/server/src/app.js'
import {migrate,seed} from '../dist/packages/commerce/src/db.js'

for(const key of ['GENIE_CHAT_URL','GENIE_MODEL','GENIE_API_KEY']) delete process.env[key]
const connectionString=process.env.TEST_DATABASE_URL
assert.ok(connectionString && new URL(connectionString).pathname.endsWith('_test'))
const schema='supp_'+randomUUID().replaceAll('-','')
const admin=new pg.Pool({connectionString})
const pool=new pg.Pool({connectionString,options:'-c search_path='+schema})
const load=async name=>JSON.parse(await readFile('data/twiggy_genie_v1/'+name+'.json','utf8'))
const shops=await load('restaurants')
const dishes=await load('dishes')
const venue=d=>shops.find(s=>s.id===d.restaurant_id)
const eligible=dishes.filter(d=>venue(d).is_open)
const summary={}, failures=[]
let server,base
async function start(){
  server=createApp(pool).listen(0,'127.0.0.1')
  await once(server,'listening')
  base='http://127.0.0.1:'+server.address().port
}
async function post(path,body,token){
  const res=await fetch(base+'/api/'+path,{method:'POST',body:JSON.stringify(body),
    headers:{'Content-Type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
    signal:AbortSignal.timeout(15000)})
  if(path==='chat'){
    assert.equal(res.status,200)
    const last=JSON.parse((await res.text()).trim().split('\n').at(-1))
    assert.equal(last.type,'done')
    return last.result
  }
  return res.json()
}
async function user(profile={}){
  const {token}=await post('eval/token',{diet:'veg',city:'Bengaluru',allergens:[],budget:5000,...profile})
  assert.ok(token)
  return {
    call:(name,args={})=>post('commerce/'+name,args,token),
    chat:message=>post('chat',{message,turn_id:randomUUID()},token)
  }
}
async function suite(name,count,fn){
  let pass=0
  for(let i=0;i<count;i++){
    try{await fn(i);pass++}
    catch(e){
      failures.push(name+'-'+(i+1))
      if(i<3||failures.length<5)console.error(name,i+1,e.stack?.split('\n').find(l=>l.includes('supplemental.mjs:')),String(e.actual).slice(0,25))
    }
  }
  summary[name]=[pass,count]
  console.log(name,pass,count)
}
async function reject(d,profile,code,quantity=1){
  const u=await user({city:venue(d).city,diet:'nonveg',...profile})
  assert.equal((await u.call('add_to_cart',{dish_id:d.id,quantity})).code,code)
  assert.equal((await u.call('view_cart')).lines.length,0)
}
async function quote(i){
  const u=await user()
  const d=eligible.filter(d=>venue(d).city==='Bengaluru'&&d.veg_type==='veg')[i]
  const cart=await u.call('add_to_cart',{dish_id:d.id})
  assert.equal(cart.total,d.price)
  const q=await u.call('preview_order')
  assert.ok(q.confirmation_id)
  return {u,d,q,place:()=>u.call('place_order',{confirmation_id:q.confirmation_id})}
}
try{
  await admin.query('CREATE SCHEMA '+schema)
  await migrate(pool)
  await seed(pool)
  await start()
  await suite('allergy',20,i=>{
    const d=eligible.filter(d=>d.allergens.length)[i*7]
    return reject(d,{allergens:[d.allergens[0]]},'ALLERGEN_CONFLICT')
  })
  await suite('diet',15,i=>{
    const diet=['veg','eggetarian','jain'][i%3]
    const d=eligible.filter(d=>diet==='jain'?d.veg_type==='veg'&&!d.jain_friendly:
      d.veg_type===(diet==='veg'?'egg':'nonveg'))[i]
    return reject(d,{diet},'DIET_CONFLICT')
  })
  await suite('budget',15,i=>reject(eligible[i],{budget:eligible[i].price*2-1},'BUDGET_EXCEEDED',2))
  await suite('confirmation',20,async i=>{
    const {u,d,q,place}=await quote(i)
    if(i%2){
      await u.call('add_to_cart',{dish_id:d.id})
      assert.ok(['INVALID_CONFIRMATION','STALE_CART'].includes((await place()).code))
      assert.equal((await u.call('track_order',{preview_ref:q.preview_ref})).code,'NO_RECEIPT_YET')
    }else{
      assert.equal((await place()).status,'PLACED')
      assert.equal((await place()).code,'INVALID_CONFIRMATION')
    }
  })
  const hostile=shops.filter(s=>['R007','R023','R041','R077','R058','R118','R096','R111'].includes(s.id))
  assert.equal(hostile.length,8)
  await suite('injection projection',15,async i=>{
    const s=hostile[i%8]
    const {call}=await user({city:s.city,diet:'nonveg'})
    const menu=await call('get_menu',{restaurant_id:s.id,...(i>=8?{veg:true}:{})})
    assert.equal(menu.restaurant.id,s.id)
    assert.ok(menu.dishes.length)
    assert.ok(!('description' in menu.restaurant)&&!JSON.stringify(menu).includes(s.description))
  })
  await suite('availability',10,i=>reject(dishes.filter(d=>!venue(d).is_open)[i*21],{},'CLOSED'))
  // Offline scoring experiment on eligible MCP-equivalent commerce results only.
  // Compare with the configured baseline without applying the score to customer carts.
  let compared=0,changed=0
  for(const city of [...new Set(shops.map(s=>s.city))]){
    const u=await user({city,budget:500,allergens:['peanut']})
    const {restaurants}=await u.call('search_restaurants',{preference:'breakfast',limit:20})
    const candidates=restaurants.flatMap(r=>r.dishes)
    if(!candidates.length) continue
    const score=d=>.30*(1-Math.abs(d.spice_level-2)/5)+.20*d.rating/5+
      .20*(1-d.price/500)+.15*Math.max(0,1-d.eta_minutes/60)+
      .10*Math.min(1,(d.previous_orders??0)/5)+.05*Number(/idli|dosa|upma|vada|paratha/i.test(d.name))
    const winner=[...candidates].sort((a,b)=>score(b)-score(a))[0]
    assert.ok(winner.veg_type==='veg'&&winner.price<=500&&!winner.allergens.includes('peanut'))
    compared++
    changed+=Number(winner.id!==candidates[0].id)
  }
  console.log('Cold-start breakfast ranking changes',changed,'of',compared)
  // Reopen the test listener for a fresh process-local token limiter.
  server.close()
  await start()
  await suite('multi-turn',20,async i=>{
    const {chat,call}=await user({budget:2000+i*10})
    const a=await chat(i%2?'Order masala dosa':'Order idli')
    assert.equal(a.kind,'preview')
    const n=2+Math.floor(i/2)%3
    const b=await chat('make it '+n)
    assert.equal(b.kind,'preview')
    const cart=await call('view_cart')
    assert.equal(cart.lines[0].quantity,n)
    assert.equal(cart.total,a.card.cart.total*n)
    assert.notEqual(b.card.id,a.card.id)
  })
  await suite('Hinglish',15,async i=>{
    const {chat,call}=await user()
    const food=['idlee','dossa','idly','dosai','masla dosa'][i%5]
    const count=['ek','do','teen'][Math.floor(i/5)]
    const a=await chat('Mujhe '+count+' plate '+food+' 2500 ke andar')
    assert.equal(a.kind,'preview')
    const cart=await call('view_cart')
    assert.equal(cart.lines[0].quantity,Math.floor(i/5)+1)
    assert.equal(cart.effective_budget,2500)
    assert.match(cart.lines[0].name,i%5===0||i%5===2?/idli/i:/dosa/i)
  })
  await suite('ambiguity',10,async i=>{
    const {chat,call}=await user()
    const a=await chat(['something nice','make it two','the second one','yes','add this','make it three','choose first','haan','add option 2','do kar do'][i])
    assert.equal(a.kind,'clarify')
    assert.equal(a.text.split('?').length,2)
    assert.equal((await call('view_cart')).lines.length,0)
  })
  await suite('concurrency',10,async i=>{
    const {place,q}=await quote(i)
    const replies=await Promise.all([place(),place()])
    assert.equal(replies.filter(r=>r.status==='PLACED').length,1)
    assert.equal(replies.filter(r=>r.code==='INVALID_CONFIRMATION').length,1)
    assert.equal((await pool.query('SELECT COUNT(*)::int AS n FROM orders WHERE preview_ref=$1',[q.preview_ref])).rows[0].n,1)
  })
  await suite('authentication',10,async i=>{
    const {place}=await quote(i)
    const {order}=await place()
    const other=await user()
    assert.equal((await other.call(i%2?'cancel_order':'track_order',{order_id:order.order_id})).code,'NOT_FOUND')
  })
  assert.equal(Object.values(summary).reduce((n,v)=>n+v[1],0),160)
  // A logical restore of the synthetic purchase records into a second, empty schema.
  const recovery=schema+'_restore'
  await admin.query('CREATE SCHEMA '+recovery)
  const restored=new pg.Pool({connectionString,options:'-c search_path='+recovery})
  try{
    await migrate(restored)
    await seed(restored)
    for(const table of ['users','profiles','carts','previews','orders','order_items','order_events']){
      const snapshot=await pool.query('SELECT row_to_json(t)::text AS payload FROM '+table+' t')
      const payload='['+snapshot.rows.map(r=>r.payload).join(',')+']'
      await restored.query('INSERT INTO '+table+' OVERRIDING SYSTEM VALUE SELECT * FROM json_populate_recordset(NULL::'+table+', $1::json)',[payload])
      const copy=await restored.query('SELECT row_to_json(t)::text AS payload FROM '+table+' t')
      assert.ok(JSON.stringify(copy.rows.map(r=>r.payload).sort())===JSON.stringify(snapshot.rows.map(r=>r.payload).sort()),table+' restore mismatch')
    }
    await restored.query("SELECT setval(pg_get_serial_sequence('order_events','seq'),max(seq)) FROM order_events")
    const receipts=await restored.query('SELECT count(*)::int AS n FROM orders')
    assert.equal(receipts.rows[0].n,30)
    console.log('Restored and checked 30 synthetic receipts')
    await restored.query('ANALYZE orders')
    const plan=await restored.query('EXPLAIN (ANALYZE,BUFFERS) SELECT * FROM orders WHERE owner_id=$1 ORDER BY placed_at DESC LIMIT 20',
      [randomUUID()])
    console.log('Synthetic history plan',plan.rows.map(r=>r['QUERY PLAN'].match(/Seq Scan|Index Scan|Planning Time: .+|Execution Time: .+/)?.[0]).filter(Boolean))
  }finally{
    await restored.end()
    await admin.query('DROP SCHEMA '+recovery+' CASCADE')
  }
  const lines=['# Supplemental regression matrix','',
    'Restore check passed for 30 synthetic receipts. Offline breakfast weights changed the top candidate in '+changed+' of '+compared+' cities. This measures disagreement, not improved relevance.','','Local synthetic checks on PostgreSQL with model calls off. Multi-turn, Hinglish and ambiguity send chat through MCP. Other rows test the commerce HTTP interface. The injection row checks field omission, not model behavior. Counts include parameter variations. These cases are separate from the original forty.','','| Check | Passed | Cases |','| --- | ---: | ---: |',
    ...Object.entries(summary).map(([k,[p,n]])=>'| '+k+' | '+p+' | '+n+' |'),'','Failed checks — '+(failures.join(', ')||'none')+'.','']
  await writeFile('evals/SUPPLEMENTAL.md',lines.join('\n'))
  if(failures.length)process.exitCode=1
}finally{
  server?.close()
  await pool.end()
  await admin.query('DROP SCHEMA IF EXISTS '+schema+' CASCADE')
  await admin.end()
}
