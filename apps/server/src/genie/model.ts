import { z } from 'zod'
import type { Reply } from '../../../../packages/contracts/src/chat.js'
import { names } from './intent.js'

const proposal = z.strictObject({ query: z.string().trim().min(2).max(60).regex(/^[\p{L}][\p{L} '-]*$/u) })
const tokenCount = (value: unknown) => z.int().nonnegative().safeParse(value).data ?? null
const terms = ['unclear', ...new Set(names)]

// Small local models can emit plain text instead of a function call. Constrain decoding to a search term.
function localRequest(text: string) {
  return {
    max_tokens: 32,
    messages: [
      { role:'system', content:'Translate the food request to a single English dish name for a menu search. Choose unclear for vague, unspecified or unavailable dishes. Use only these terms: ' + terms.join(', ') },
      { role:'user', content:text },
    ],
    response_format: { type:'json_schema', json_schema:{ name:'search_restaurants', strict:true, schema:{
      type:'object', properties:{query:{type:'string',enum:terms}}, required:['query'], additionalProperties:false,
    } } },
  }
}

// A model's guess for vague English must never become a food recommendation.
function relevant(text: string, query: string) {
  if (!terms.includes(query) || query === 'unclear') return false
  if (/\p{Script=Devanagari}/u.test(text)) {
    // Only offer translations with a recognisable dish anchor. Never treat Hindi restrictions as a dish.
    if (/बिना|एलर्जी|नहीं|मत |ना |छोड़/.test(text)) return false
    const anchors = [
      ['डोसा','dosa'], ['इडली','idli'], ['गुलाब जामुन','gulab jamun'], ['पनीर','paneer'],
      ['बिरयानी','biryani'], ['पराठा','paratha'], ['खिचड़ी','khichdi'], ['दाल','dal'],
      ['चावल','rice'], ['समोसा','samosa'], ['पाव','pav'], ['चाट','chaat'], ['रसमलाई','rasmalai'],
    ] as const
    return anchors.some(([word, term]) => text.includes(word) && query.includes(term))
  }
  const simplify = (s:string) => s.toLowerCase().replace(/([aeiou])\1+/g,'$1')
  const words = simplify(text).split(/[^a-z]+/)
  return simplify(query).split(' ').some(word => word.length >= 3 &&
    words.some(w => w.startsWith(word) || (w.length >= 4 && word.startsWith(w))))
}

// One read-only tool. Profile, history, catalogue, session and approval data stay outside the prompt.
export async function modelSearch(text: string) {
  const { GENIE_MODEL: model, GENIE_API_KEY: key, GENIE_CHAT_URL: endpoint } = process.env
  if (!model || !endpoint) return null
  // Hosted requests may only use the budgeted OpenAI adapter.
  if (process.env.RENDER === 'true' || process.env.NODE_ENV === 'production') return null
  const usage: NonNullable<Reply['usage']> = { model, input:null, output:null, local:false, outcome:'failed' }
  try {
    const url = new URL(endpoint)
    usage.local = url.hostname === '127.0.0.1' && url.protocol === 'http:' && !key
    if (!usage.local && (url.protocol !== 'https:' || !key)) return null
    const structured = usage.local && model === 'genie-qwen'
    const request = structured ? localRequest(text) : {
      max_tokens:128, tool_choice:'auto',
      messages: [
        { role:'system', content:'Extract a single specific Indian dish or cuisine as an English catalogue search term. Use search_restaurants only for an unambiguous food request. Otherwise do not call a tool. No substitutions.' },
        { role:'user', content:text },
      ],
      tools:[{ type:'function', function:{
        name:'search_restaurants', description:'Find compatible meals by dish or cuisine name.',
        parameters:z.toJSONSchema(proposal, { io:'input' }),
      } }],
    }
    const response = await fetch(url, {
      method:'POST', signal:AbortSignal.timeout(structured ? 15000 : 8000), redirect:'error',
      headers: { ...(key && { Authorization:'Bearer ' + key }), 'Content-Type':'application/json' },
      body:JSON.stringify({ model, temperature:0, ...request }),
    })
    if (!response.ok) return { usage }
    const result = await response.json()
    usage.input = tokenCount(result.usage?.prompt_tokens)
    usage.output = tokenCount(result.usage?.completion_tokens)
    const message = result.choices?.[0]?.message
    if (!message || result.choices[0].finish_reason === 'length') return { usage }
    if (structured) {
      if (message.tool_calls?.length) return { usage }
      const { query } = proposal.parse(JSON.parse(message.content))
      if (!relevant(text, query)) {
        usage.outcome = 'abstained'
        return { usage }
      }
      usage.outcome = 'search'
      return { usage, query }
    }
    const calls = message.tool_calls ?? []
    if (!calls.length) {
      usage.outcome = 'abstained'
      return { usage }
    }
    if (calls.length !== 1 || calls[0]?.function?.name !== 'search_restaurants') return { usage }
    const { query } = proposal.parse(JSON.parse(calls[0].function.arguments))
    usage.outcome = 'search'
    return { usage, query }
  } catch {
    return { usage }
  }
}
