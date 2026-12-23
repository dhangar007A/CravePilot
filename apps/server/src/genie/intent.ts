import { z } from 'zod'
import { inputs, type Constraints, type Profile } from '../../../../packages/contracts/src/index.js'

const numbers: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, ek: 1, do: 2, teen: 3 }
export const numberOf = (n?: string) => n ? numbers[n] ?? Number(n) : 1
const names = [
  'mysore masala dosa','masala dosa','dosa','idli','medu vada','chole bhature','lemon rice','jeera rice',
  'paneer biryani','chicken biryani','veg dum biryani','veg biryani','biryani','egg fried rice','fried rice',
  'prawn curry','prawn','chicken','egg','kadai paneer','paneer butter masala','butter chicken','chilli paneer',
  'paneer','noodles','manchurian','gulab jamun','rasmalai','fruit custard','brownie','peanut chikki',
  'pav bhaji','pani puri','chaat','dal makhani','khichdi','dabeli','vada pav','salad','paratha','rice',
  'idli sambar','rava upma','chocolate brownie','kathi roll','sprouts chaat','quinoa salad','pani puri',
  'paneer tikka salad','fish fry','crab masala','veg thali','rogan josh','mutton biryani','egg biryani',
  'chicken kathi roll','veg hakka noodles','kung pao chicken','schezwan fried rice','veg manchurian',
  'masala','chettinad chicken','bhel puri','millet khichdi','grilled chicken bowl',
]
const categories = ['south indian','north indian','street food','chinese','desserts','healthy','seafood']
const allergyTerms: [Profile['allergens'][number], string][] = [
  ['tree_nut','tree[ _-]?nuts?|cashews?|almonds?'],['peanut','peanuts?|groundnuts?|moongfali'],
  ['shellfish','shellfish|prawns?|shrimp'],['egg','eggs?'],['soy','soya?'],['gluten','gluten'],['dairy','dairy|milk'],
]
export function interpret(source: string, user: Profile) {
  const text = source.toLowerCase().replaceAll(',', '').replace(/biryanis/g,'biryani')
    .replace(/dessert\b|sweets?\b|meetha\b/g,'desserts').replace(/(?:teekha|tikha)/g,'spicy')
  const qty = text.match(/\b(?:order|add|bring|get|for|make it|set to|send|^)\s*(\d+|one|two|three|four|five|ten|ek|do|teen)\b(?!\s*(?:min|rs|rupee))/)
    ?? text.match(/^(do|teen|ek|two|three|four|\d+)\b(?!\s*(?:min|rupee))/)
  const quantity = numberOf(qty?.[1])
  const rules: Constraints = {}
  const cap = text.match(/(under|below|less than|within|up to|upto|budget(?: of)?|max(?:imum)?|at most)\s*(?:₹|rs\.?|inr)?\s*(\d+)\b(?!\s*(?:min|hour))/)
  const money = cap?.[2] ?? text.match(/(?:₹|rs\.?)\s*(\d+)|(\d+)\s*(?:rupees|rs|ke andar)/)?.slice(1).find(Boolean)
  if (money) rules.max_total = Number(money) - Number(['under','below','less than'].includes(cap?.[1] ?? ''))
  const eta = text.match(/(\d+)\s*[- ]?(?:min|minute|mins|minutes)\b/)
  if (eta) rules.max_eta_minutes = +eta[1]!
  if (/\b(jain)\b/.test(text)) rules.diet = 'jain'
  else if (/\b(veg|vegetarian|shakahari)\b/.test(text.replace(/non[- ]?veg(?:etarian)?/g,''))) rules.diet = 'veg'
  else if (/eggetarian/.test(text)) rules.diet = 'eggetarian'
  if (/less spicy|not spicy|mild|kam spicy|low spice|light /.test(text)) rules.max_spice = 2
  else if (/spicy|hot and|extra spice/.test(text)) rules.min_spice = 4
  const excluded = allergyTerms.filter(([,term]) =>
    new RegExp(`(?:no |without |avoid |allergic to |exclude |bina )(?:any )?(?:${term})\\b|(?:${term})[- ]?(?:free|allergy|nahi)`).test(text)
  ).map(([key]) => key)
  if (/\b(?:no|without|avoid) nuts?\b|\bnut[- ]free/.test(text)) excluded.push('tree_nut','peanut')
  if (excluded.length) rules.exclude_allergens = [...new Set(excluded)]
  const shop = text.match(/\bfrom\s+([a-z][a-z &'-]*?\s+\d+)\b/)?.[1]
  const cleaned = text.replace(/(?:no |without |allergic to |avoid )eggs?\b|egg[- ]free/g,'')
  const name = names.filter(n => new RegExp(`\\b${n}s?\\b`).test(cleaned)).sort((a,b)=>b.length-a.length)[0]
  const cuisine = categories.find(n => text.includes(n))
  const query = shop ?? (name === 'veg biryani' ? 'veg dum biryani' : name)
  const blocked = [...user.allergens, ...excluded]
  let refusal = ''
  if (/\b(vegan|kosher|halal)\b/.test(text)) refusal = "I can't verify that dietary requirement from this menu."
  if (/\b(?:allergic|allergy|without|avoid|no)\b/.test(text) && !excluded.length && !/no spice/.test(text))
    refusal = 'I can’t reliably verify that exclusion. Which ingredient should I check?'
  if (/prawn|shrimp|crab/.test(text) && blocked.includes('shellfish')) refusal = 'That dish contains shellfish, which your restrictions exclude.'
  if (name?.includes('egg') && blocked.includes('egg')) refusal = 'Egg is on your exclusion list. I won’t add that dish.'
  if (name?.includes('paneer') && blocked.includes('dairy')) refusal = 'Paneer contains dairy, which your restrictions exclude.'
  if (rules.max_total !== undefined && rules.max_total <= 0) refusal = 'That budget leaves no room for a dish.'
  if (quantity < 1 || quantity > 1000) refusal = 'Please choose a quantity between 1 and 1,000.'
  const clear = !!(query || cuisine || rules.diet || rules.min_spice || rules.max_spice || /meal|lunch|dinner|breakfast|surprise me|recommend|kuch/.test(text))
  return { text, rules, quantity, query, cuisine, clear, refusal, shop }
}

// An optional provider can only suggest validated search arguments. It never sees credentials, cart secrets or catalogue text.
export async function modelSearch(text: string) {
  const { GENIE_MODEL, GENIE_API_KEY, GENIE_CHAT_URL } = process.env
  if (!GENIE_MODEL || !GENIE_API_KEY || !GENIE_CHAT_URL) return null
  const url = new URL(GENIE_CHAT_URL)
  if (url.protocol !== 'https:' && url.hostname !== '127.0.0.1') throw new Error('Expected a secure model URL')
  const response = await fetch(url, {
    method: 'POST', signal: AbortSignal.timeout(8000), redirect: 'error',
    headers: { Authorization: 'Bearer ' + GENIE_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: GENIE_MODEL, temperature: 0, tool_choice: 'auto',
      messages: [{ role: 'system', content: 'Use search_restaurants for specific Indian food requests. Extract only explicit constraints, INR prices and minutes. Leave ambiguous requests without a tool call. No substitutions.' }, { role: 'user', content: text }],
      tools: [{ type: 'function', function: {
        name: 'search_restaurants', description: 'Find compatible meals',
        parameters: z.toJSONSchema(inputs.search_restaurants, { io: 'input' }),
      } }],
    }),
  })
  if (!response.ok) throw new Error('Provider unavailable')
  const result = await response.json()
  const fn = result.choices?.[0]?.message?.tool_calls?.[0]?.function
  const args = fn?.name === 'search_restaurants' ? inputs.search_restaurants.parse(JSON.parse(fn.arguments)) : null
  return { args, usage: { model: GENIE_MODEL, input: result.usage?.prompt_tokens ?? 0, output: result.usage?.completion_tokens ?? 0 } }
}
