import { z } from 'zod'
import { allergen, constraints, diet, type Constraints } from '../../../../packages/contracts/src/index.js'
import type { Reply } from '../../../../packages/contracts/src/chat.js'

const endpoint = 'https://api.openai.com/v1/chat/completions'
const search = z.strictObject({
  query:z.string().nullable(), quantity:z.int().min(1).max(1000).nullable(),
  max_total:z.int().positive().nullable(), max_eta_minutes:z.int().positive().nullable(),
  diet:diet.nullable(), exclude_allergens:z.array(allergen),
  mode:z.enum(['suggest','order']),
})
const actions = {
  search_restaurants: ['Search by dish or cuisine. Use null for omitted filters and [] for no exclusions.',search],
  view_cart: ['Read the current basket without changing it.',z.strictObject({})],
  track_order: ['Read the latest order status.',z.strictObject({})],
  clarify: ['Ask for a specific dish when vague, unsupported or unsure.',z.strictObject({})],
} as const
const tools = Object.entries(actions).map(([name,[description,schema]]) => ({
  type:'function',function:{name,description,strict:true,
    parameters:z.toJSONSchema(schema,{target:'draft-7',io:'input'})},
}))

type Plan = {
  usage:NonNullable<Reply['usage']>, query?:string | undefined, quantity?:number | undefined,
  rules?:Constraints, suggest?:boolean,
}
export function configuredOpenAI() {
  return process.env.GENIE_CHAT_URL === endpoint && !!process.env.GENIE_MODEL && !!process.env.GENIE_API_KEY
}

// A finite per-process ceiling for opt-in evaluation runs. Reserve before sending, including failed calls.
let attempts = 0
export async function planOpenAI(message:string, transport:typeof fetch = fetch): Promise<Plan> {
  const model = process.env.GENIE_MODEL!
  const usage:Plan['usage'] = {model,local:false,input:null,output:null,outcome:'failed',provider:'openai'}
  const body = JSON.stringify({
    model,temperature:0,store:false,max_completion_tokens:180,parallel_tool_calls:false,
    tool_choice:'required',tools,
    messages:[
      {role:'system',content:'Route a food delivery request. Translate specific named dishes or cuisines to English. Never substitute. Set query to null for meals described by constraints only. Diet, meal time, spice, speed and allergens are never query terms. A cuisine, diet or specific food constraint is enough to select a meal. Use mode order for meal requests, including short phrases without a verb. Use suggest only when explicitly asked to browse, compare or recommend. Clarify requests with no food preference, unsupported exclusions, negation or conflict. Prices are INR totals. Under X means at most X minus one. Never authorize checkout or cancellation.'},
      {role:'user',content:message},
    ],
  })
  const limit = Number(process.env.GENIE_MAX_CALLS ?? 40)
  if (!Number.isSafeInteger(limit) || attempts >= limit || Buffer.byteLength(body)>4600) return {usage}
  attempts++
  try {
    const response = await transport(endpoint,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{Authorization:'Bearer '+process.env.GENIE_API_KEY,'Content-Type':'application/json'},body,
    })
    if (!response.ok) {
      console.warn('OpenAI request failed',response.status)
      return {usage}
    }
    const data = await response.json()
    usage.input = z.int().nonnegative().safeParse(data.usage?.prompt_tokens).data ?? null
    usage.output = z.int().nonnegative().safeParse(data.usage?.completion_tokens).data ?? null
    const choice = data.choices?.[0]
    const calls = choice?.message?.tool_calls
    if (choice?.finish_reason !== 'tool_calls' || calls?.length !== 1) return {usage}
    const fn = calls[0].function
    const args = JSON.parse(fn.arguments)
    if (fn.name === 'search_restaurants') {
      const {query,quantity,mode,...filters} = search.parse(args)
      const rules = constraints.parse(Object.fromEntries(Object.entries(filters).filter(([,v])=>v!==null)))
      const term = query === null ? undefined : z.string().trim().min(2).max(80).parse(query)
      return {usage:{...usage,outcome:'search'},query:term,quantity:quantity??undefined,rules,suggest:mode==='suggest'}
    }
    z.strictObject({}).parse(args)
    if (fn.name === 'view_cart' || fn.name === 'track_order') return {usage:{...usage,outcome:fn.name}}
    if (fn.name === 'clarify') usage.outcome='abstained'
  } catch { /* Discard malformed or incomplete proposals without exposing provider data. */ }
  return {usage}
}
