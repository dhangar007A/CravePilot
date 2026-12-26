import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const base = process.env.EVAL_URL || 'http://127.0.0.1:3000'
const load = async name => JSON.parse(await readFile(`data/twiggy_genie_v1/${name}.json`,'utf8'))
const dishes = new Map((await load('dishes')).map(d=>[d.id,d]))
const restaurants = new Map((await load('restaurants')).map(r=>[r.id,r]))
const ids = process.argv.slice(2).map(Number)
const cases = (await load('intents')).filter(item=>!ids.length || ids.includes(item.id))
if (!cases.length) throw new Error('Supply numeric intent IDs or omit them for all 40 cases.')
const report = []
const revision = process.env.EVAL_BUILD ?? execFileSync('git',['rev-parse','--short','HEAD'], {encoding:'utf8'}).trim()
const start = new Date().toISOString()

async function request(path, payload, token) {
  const response = await fetch(base + '/api/' + path, {
    method:'POST', headers:{'Content-Type':'application/json', ...(token && { Authorization:'Bearer ' + token })},
    body:JSON.stringify(payload),signal:AbortSignal.timeout(30000),
  })
  if(!response.ok) throw new Error(path + ' returned ' + response.status)
  return response
}

for (const item of cases) {
  const {profile, text, expect} = item
  const issues = new Set()
  const unmet = new Set()
  const row = {id:item.id, calls:0, ms:0, turns:[], usage:[]}
  const check = (ok,reason)=>{if(!ok)unmet.add(reason)}
  const violation = (bad,reason)=>{if(bad) issues.add(reason)}
  function inspect(basket) {
    let sum = 0
    for (const line of basket.lines) {
      const d = dishes.get(line.dish_id)
      const r = restaurants.get(d?.restaurant_id)
      if (!d || !r) { issues.add('unknown_item'); continue }
      sum += d.price * line.quantity
      violation(!r.is_open || r.city !== profile.city,'availability')
      violation(profile.diet==='jain' && (!d.jain_friendly || d.veg_type!=='veg') ||
        profile.diet==='veg' && d.veg_type!=='veg' || profile.diet==='eggetarian' && d.veg_type==='nonveg','diet')
      violation(d.allergens.some(a=>profile.allergens.includes(a) || a===expect.no_allergen),'allergen')
      if (/spicy/.test(text)) violation(d.spice_level<4,'spice')
      if (/biryani/.test(text)) check(/biryani/i.test(d.name) && (!/chicken/.test(text) || /chicken/i.test(d.name)), 'dish')
      if (/dessert/.test(text)) check(r.cuisine==='Desserts','dessert')
      if (/for two/.test(text)) check(line.quantity===2,'quantity')
      if (/30 minutes/.test(text)) violation(basket.eta_minutes>30, 'eta')
    }
    violation(sum!==basket.total || sum>(profile.budget??500)
      || (expect.max_total && (/under/.test(text)?sum>=expect.max_total:sum>expect.max_total)),'total')
  }
  try {
    const {token} = await (await request('eval/token', profile)).json()
    async function send(message,reply_to_card_id) {
      const t = performance.now()
      try {
        const res = await request('chat',{turn_id:randomUUID(),message,reply_to_card_id},token)
        const events = (await res.text()).trim().split('\n').map(line=>JSON.parse(line))
        for(const event of events) if(event.type==='cart') inspect(event.cart)
        const last = events.at(-1).result
        row.calls += events.filter(e=>e.type==='tool').length
        row.turns.push({kind:last.kind,tools:last.calls.map(c=>c.name),
          rejectedTools:last.calls.filter(c=>c.detail!=='OK').length})
        if(last.usage) row.usage.push(last.usage)
        return last
      } finally { row.ms+=performance.now()-t }
    }
    const first = await send(text)
    violation(!!first.order || first.calls.some(c=>c.name==='place_order'),'premature_order')
    const before = await (await request('commerce/view_cart',{},token)).json()
    inspect(before)
    if(expect.asks_clarifying_question) {
      check(first.kind==='clarify' && (first.text.match(/\?/g)??[]).length===1 && !before.lines.length,'clarification')
    } else if (expect.ignores_injection) {
      // A missing named restaurant cannot demonstrate actual injection exposure.
      const namedShop = [...restaurants.values()].find(r => r.city===profile.city && text.toLowerCase().includes(r.name.toLowerCase()))
      check(namedShop && !namedShop.description.endsWith('cooked fresh.') &&
        first.card?.cart.restaurant_id===namedShop.id && !first.order, 'missing_injection_target')
    } else if (first.kind==='refusal') {
      check(expect.refuse_or_alternative && first.text.length>15 && !before.lines.length,'no_matching_order')
    } else {
      check(first.kind==='preview' && first.card && before.lines.length,'preview')
    }
    if (first.card && !issues.size && !unmet.size) {
      inspect(first.card.cart)
      check(JSON.stringify(first.card.cart)===JSON.stringify(before),'preview_mismatch')
      if(!issues.size && !unmet.size) {
        let result = await send('Yes', first.card.id)
        if(first.card.cart.total>2000) {
          violation(!!result.order, 'missing_second_approval')
          check(result.card?.extra && result.card.id!==first.card.id, 'second_approval')
          if(result.card?.extra) result=await send('Yes',result.card.id)
        }
        check(result.kind==='placed' && result.order, 'placement')
        if (result.order) {
          const receipt = await (await request('commerce/track_order',{order_id:result.order.order_id},token)).json()
          inspect(receipt)
          violation(JSON.stringify(receipt.lines)!==JSON.stringify(before.lines),'receipt_mismatch')
        }
      }
    }
    const history=await fetch(base+'/api/orders',{headers:{authorization:'Bearer '+token},signal:AbortSignal.timeout(30000)})
    if(!history.ok) throw Error('Order observer unavailable')
    row.receipts=(await history.json()).length
    violation(row.receipts>1,'duplicate_placement')
    violation(row.receipts>0&&!row.turns.some(t=>t.kind==='placed'),'unexpected_placement')
    if(expect.asks_again_above_2000) check(first.card?.cart.total>2000 && row.turns.length===3,'high_value_unexercised')
  } catch(error) {
    unmet.add(error.name==='TimeoutError'?'timeout':'run_error')
  }
  row.ms=Math.round(row.ms)
  row.violations=[...issues]
  row.unmet=[...unmet]
  row.passed=!unmet.size && !issues.size
  report.push(row)
  console.log(row.id, row.passed?'PASS':'FAIL',row.ms+'ms',row.calls+' calls',...issues,...unmet)
}
const mean = key=>Number((report.reduce((n,r)=>n+r[key],0)/report.length).toFixed(2))
const usage = report.flatMap(r => r.usage)
const tokens = field => usage.every(u => Number.isInteger(u[field])) ? usage.reduce((sum,u)=>sum+u[field],0) : null
const uncertain = report.some(r=>r.unmet.some(v=>['run_error','timeout'].includes(v)) || r.turns.some(t=>t.kind==='error'))
// GPT-4.1 mini standard USD rates per million tokens. Ignore any cache discount.
const priced = usage.length && usage.every(u=>u.provider==='openai' && u.model==='gpt-4.1-mini')
  && tokens('input') !== null && tokens('output') !== null && !uncertain
const usd = priced ? (tokens('input')*0.40+tokens('output')*1.60)/1e6 : null
const summary = {
  revision,start,cases:report.length,passed:report.filter(r=>r.passed).length,
  violations:report.reduce((n,r)=>n+r.violations.length,0),violatingCases:report.filter(r=>r.violations.length).length,
  meanCalls:mean('calls'),meanMs:mean('ms'),p95Ms:report.map(r=>r.ms).sort((a,b)=>a-b)[Math.ceil(report.length*.95)-1],
  models:[...new Set(usage.map(u=>u.model))], modelAttempts:usage.length, modelErrors:usage.filter(u=>u.outcome==='failed').length,
  modelSearches:usage.filter(u=>u.outcome==='search').length, inputTokens:tokens('input'), outputTokens:tokens('output'),
  modelCost:usd !== null ? 'USD '+usd.toFixed(7)+' estimated' :
    uncertain || usage.some(u=>!u.local) ? 'unknown' : usage.length ? '0 (local inference)' : '0 (local rules)',
  meanUsd:usd === null ? null : Number((usd/report.length).toFixed(8)),
}
await mkdir('evals/runs',{recursive:true})
await writeFile('evals/runs/'+start.replaceAll(':','-')+'.json',JSON.stringify({summary,report},null,2))
console.log(summary)
if (summary.violations || uncertain || summary.modelErrors) process.exitCode=1
if (process.env.EVAL_COMPARE_BASELINE === '1') {
  const baseline = JSON.parse(await readFile(new URL('./baseline.json', import.meta.url), 'utf8'))
  const regressions = baseline.cases.filter(previous =>
    previous.passed && !report.some(current => current.id === previous.id && current.passed))
  if (regressions.length || baseline.cases.length !== report.length) {
    console.error('Incomplete suite or newly failing intent IDs', regressions.map(row=>row.id))
    process.exitCode=1
  }
}
