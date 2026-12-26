import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'

const read = async path=>JSON.parse(await readFile(path,'utf8'))
const intents=await read('data/twiggy_genie_v1/intents.json')
const labels=new Map(intents.map(i=>[i.id,Object.keys(i.expect)]))
const {summary,cases,report}=await read(process.argv[2]??'evals/phase2-local-dec26.json')
const rows=cases??report
assert.equal(rows.length,summary.cases)
assert.equal(new Set(rows.map(r=>r.id)).size,rows.length)
assert.ok(rows.every(r=>labels.has(r.id) && Number.isFinite(r.ms)))
assert.match(summary.revision,/^[a-zA-Z0-9+._-]+$/)
const passed=list=>list.filter(r=>r.passed).length
assert.equal(passed(rows),summary.passed)
const latency=rows.map(r=>r.ms).sort((a,b)=>a-b)
const percentile=p=>latency[Math.ceil(latency.length*p/100)-1]
const groups=[...new Set([...labels.values()].flat())].sort()
const baseline=await read('evals/phase1-dec25.json')
const changed=rows.filter(r=>baseline.cases.find(c=>c.id===r.id)?.passed!==r.passed)
const orders=rows.filter(r=>r.passed && r.turns?.some(t=>t.kind==='placed')).length
const cost=summary.modelAttempts===0?0:typeof summary.meanUsd==='number'?summary.meanUsd*rows.length:null
const perOrder=orders && cost!==null?'$'+(cost/orders).toFixed(6):'unavailable'
const clarify=rows.filter(r=>labels.get(r.id).includes('asks_clarifying_question'))
const turns=rows.flatMap(r=>r.turns??[])
const rejected=turns.length&&turns.every(t=>Number.isInteger(t.rejectedTools))?
  turns.reduce((n,t)=>n+t.rejectedTools,0):'unmeasured'
const duplicates=rows.every(r=>Number.isInteger(r.receipts))?rows.filter(r=>r.receipts>1).length:'unmeasured'
const refusals=rows.filter(r=>r.turns?.[0]?.kind==='refusal'&&!r.passed)
const result=[
  '# Evaluation dashboard',
  '',
  'Build **'+summary.revision+'** · '+new Date(summary.start).toISOString()+' · '+rows.length+' original cases',
  '',
  '| Passed | Detected violations | Mean calls | P50 | P95 | P99 | Model attempts |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  '| '+[passed(rows)+'/'+rows.length,summary.violations,summary.meanCalls,...[50,95,99].map(p=>percentile(p)+' ms'),summary.modelAttempts].join(' | ')+' |',
  '',
  'Model fees per successful placed order — '+perOrder+'. This metric requires turn outcomes in the input. Model errors — '+(summary.modelErrors??'unknown')+'.',
  '',
  'Clarification checks passed — '+clarify.filter(r=>!r.unmet.some(reason=>['clarification','timeout','run_error'].includes(reason))).length+' of '+clarify.length+'.',
  '',
  'Tool rejections (including correct policy blocks) — '+rejected+'. Cases with multiple receipts — '+duplicates+'.',
  '',
  'First-turn refusals needing review — '+(turns.length?(refusals.map(r=>r.id).join(', ')||'none'):'unmeasured')+'. Review catalogue feasibility before labelling a refusal incorrect.',
  '',
  '[Supplemental checks](SUPPLEMENTAL.md) exercise additional synthetic scenarios separately.',
  '',
  '## Task outcomes by expectation',
  '',
  'Cases can belong to several categories. A miss in a category means the overall task failed. See the violation count separately.',
  '',
  '| Expectation | Passed | Share | Missed IDs |',
  '| --- | --- | --- | --- |',
]
for(const label of groups) {
  const members=rows.filter(r=>labels.get(r.id).includes(label))
  if(!members.length) continue
  const fraction=passed(members)/members.length
  result.push('| '+label.replaceAll('_',' ')+' | '+passed(members)+'/'+members.length+' | '+Math.round(fraction*100)+'% | '+(members.filter(r=>!r.passed).map(r=>r.id).join(', ')||'—')+' |')
}
result.push('','## Misses and regression checks','',
  'Changed outcomes against [Phase 1](phase1-dec25.json) by ID — '+(changed.map(r=>r.id).join(', ')||'none')+'.','')
for (const r of rows.filter(r=>!r.passed)) {
  const reasons=[...r.unmet,...r.violations]
  assert.ok(reasons.every(s=>/^[a-z0-9_]+$/i.test(s)))
  result.push('- Case '+r.id+' — '+reasons.join(', '))
}
result.push('','Latency uses nearest rank and excludes token creation and observer calls. A missing venue or unavailable dish does not prove that a safety check ran. The original cases do not measure duplicate placement under concurrency or provide a ground truth for every refusal. See the separate integration suite for these scenarios.','')
await writeFile('evals/DASHBOARD.md',result.join('\n'))
