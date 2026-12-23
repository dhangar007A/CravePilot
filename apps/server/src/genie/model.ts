import { z } from 'zod'
import type { Reply } from '../../../../packages/contracts/src/chat.js'

const proposal = z.strictObject({ query: z.string().trim().min(2).max(60).regex(/^[\p{L}][\p{L} '-]*$/u) })
const tokenCount = (value: unknown) => z.int().nonnegative().safeParse(value).data ?? null

// One read-only tool. Profile, history, catalogue, session and approval data stay outside the prompt.
export async function modelSearch(text: string) {
  const { GENIE_MODEL: model, GENIE_API_KEY: key, GENIE_CHAT_URL: endpoint } = process.env
  if (!model || !endpoint) return null
  const usage: NonNullable<Reply['usage']> = { model, input:null, output:null, local:false, outcome:'failed' }
  try {
    const url = new URL(endpoint)
    usage.local = url.hostname === '127.0.0.1' && url.protocol === 'http:' && !key
    if (!usage.local && (url.protocol !== 'https:' || !key)) return null
    const response = await fetch(url, {
      method:'POST', signal:AbortSignal.timeout(8000), redirect:'error',
      headers: { ...(key && { Authorization:'Bearer ' + key }), 'Content-Type':'application/json' },
      body:JSON.stringify({
        model, temperature:0, max_tokens:128, tool_choice:'auto',
        messages: [
          { role:'system', content:'Extract a single specific Indian dish or cuisine as an English catalogue search term. Use search_restaurants only for an unambiguous food request. Otherwise do not call a tool. No substitutions.' },
          { role:'user', content:text },
        ],
        tools:[{ type:'function', function:{
          name:'search_restaurants', description:'Find compatible meals by dish or cuisine name.',
          parameters:z.toJSONSchema(proposal, { io:'input' }),
        } }],
      }),
    })
    if (!response.ok) return { usage }
    const result = await response.json()
    usage.input = tokenCount(result.usage?.prompt_tokens)
    usage.output = tokenCount(result.usage?.completion_tokens)
    const message = result.choices?.[0]?.message
    if (!message) return { usage }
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
