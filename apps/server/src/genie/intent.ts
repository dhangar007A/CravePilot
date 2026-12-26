import type { Constraints, Profile } from '../../../../packages/contracts/src/index.js'

const numbers: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, ten: 10, ek: 1, do: 2, teen: 3, char:4, chaar:4, paanch:5 }
export const numberOf = (n?: string) => n ? numbers[n] ?? Number(n) : 1
export const names = [
  'mysore masala dosa','masala dosa','dosa','idli','medu vada','chole bhature','lemon rice','jeera rice',
  'paneer biryani','chicken biryani','veg dum biryani','veg biryani','biryani','egg fried rice','fried rice',
  'prawn curry','prawn','chicken','egg','kadai paneer','paneer butter masala','butter chicken','chilli paneer',
  'paneer','noodles','manchurian','gulab jamun','rasmalai','fruit custard','brownie','peanut chikki',
  'pav bhaji','pani puri','chaat','dal makhani','khichdi','dabeli','vada pav','salad','paratha','rice',
  'idli sambar','rava upma','chocolate brownie','kathi roll','sprouts chaat','quinoa salad','pani puri',
  'paneer tikka salad','fish fry','crab masala','veg thali','rogan josh','mutton biryani','egg biryani','aloo paratha',
  'chicken kathi roll','veg hakka noodles','kung pao chicken','schezwan fried rice','veg manchurian',
  'masala','chettinad chicken','bhel puri','millet khichdi','grilled chicken bowl',
]
const categories = ['south indian','north indian','street food','chinese','desserts','healthy','seafood']
const allergyTerms: [Profile['allergens'][number], string][] = [
  ['tree_nut','tree[ _-]?nuts?|cashews?|almonds?|walnuts?|pistachios?|kaju|badam|pista|akhrot'],['peanut','peanuts?|ground[ -]?nuts?|moongfali|mungfali|singdana'],
  ['shellfish','shellfish|prawns?|shrimp|crabs?|lobsters?'],['egg','eggs?|anda|ande'],['soy','soya?|soya?beans?'],['gluten','gluten'],['dairy','dairy|milk|doodh|dudh'],
]
const term = `(?:${allergyTerms.map(([, pattern]) => pattern).join('|')}|nuts?)\\b`
const prefix = /\b(?:no|without|avoid|allergic to|allerg(?:y|ies)(?: to)?|exclude|bina)(?:\s*:\s*|\s+)(?:any\s+)?/g
const separator = /\s*(?:,(?:\s*(?:and|or|aur)\b)?|[/&+]|\b(?:and|or|aur)\b)\s*/
const list = new RegExp(`${prefix.source}${term}(?:${separator.source}${term})*`, 'g')
const suffix = new RegExp(`\\b${term}(?:${separator.source}${term})*[- ]?(?:free|allerg(?:y|ies)|nahi[n]?)\\b`, 'g')

// Remove matched exclusions before looking for dish names. "No eggs" is not a request for egg.
function exclusions(text: string) {
  const banned = new Set<Profile['allergens'][number]>()
  const consume = (phrase: string) => {
    for (const [key, pattern] of allergyTerms) {
      if (new RegExp(`\\b(?:${pattern})\\b`).test(phrase)) banned.add(key)
    }
    if (/\bnuts?\b/.test(phrase.replace(/tree[ _-]?nuts?/g,''))) {
      banned.add('tree_nut')
      banned.add('peanut')
    }
    return ' '
  }
  let unknown = false
  const cleaned = text.replace(/\bno spice\b/g, '').replace(list, (match, index, input: string) => {
    const rest = input.slice(index + match.length)
    const continuation = rest.match(/^\s*(?:and\b|or\b|aur\b|[,/&+])\s*(?:and\s+)?([a-z]+)/)?.[1]
    if (continuation && !/^(?:i|i'm|please|under|below|within|in|for|no|without|avoid|bina|allergic|order|add|make|deliver|veg|vegetarian|jain|mild|spicy)$/.test(continuation)) unknown = true
    return consume(match)
  }).replace(suffix, consume)
  return { cleaned, excluded: [...banned], unknown: unknown || /\b(?:allergic|allergies|allergy|without|avoid|no|bina|exclude)\b|\b\w+[- ]free\b/.test(cleaned) }
}
const orderedNames = [...new Set(names)].sort((a,b)=>b.length-a.length)
const dishPattern = new RegExp('\\b('+orderedNames.join('|')+')s?\\b','g')
const countBefore = /(?:^|\s)(\d+|one|two|three|four|five|ten|ek|do|teen|chaar|char|paanch)\s*(?:x|plates?(?: of)?|servings?(?: of)?)?\s*$/

// A connector belongs to the food list only after allergy phrases have been consumed.
function foodList(request:string) {
  const parts = request.split(/\s*(?:,|\+|&|\b(?:and|aur|plus|with)\b)\s*/).filter(Boolean)
  const items:{name:string,quantity:number}[]=[]
  let ambiguous = false
  for (const part of parts) {
    const hits = [...part.matchAll(dishPattern)]
    if (!hits.length) {
      const qualifier=/^(?:[.!? ]*$|(?:i |i'm |within|under|below|max|less than|up to|in |for |budget|from |please|veg|jain|mild|spicy|extra spicy|deliver|arriv|\d+ *(?:min|rs|ke andar)))/.test(part)
      if (!qualifier && parts.length>1) ambiguous=true
      continue
    }
    if (hits.length>1) ambiguous = true
    const hit = hits[0]!
    const before=part.slice(0,hit.index)
    const count = /(?:within|under|below|max|budget|₹|rs\.?)\s*\d+\s*$/.test(before) ? undefined : before.match(countBefore)?.[1]
    const name = hit[1]!
    items.push({name:name==='veg biryani'?'veg dum biryani':name,quantity:numberOf(count)})
  }
  return {items,ambiguous:items.length>0 && (ambiguous || items.length>6 || items.some(i=>i.quantity<1 || i.quantity>1000))}
}

export function interpret(source: string, user: Profile) {
  const text = source.toLowerCase().replace(/(\d),(?=\d{3}\b)/g,'$1').replace(/biryanis/g,'biryani')
    .replace(/\b(?:south indian food|south-indian|dakshin bharatiya|south indian cuisine)\b/g,'south indian')
    .replace(/\b(?:north-indian|uttar bharatiya|north indian cuisine)\b/g,'north indian')
    .replace(/\b(?:chineese|chinese food|chinesse)\b/g,'chinese')
    .replace(/\b(order|plate|plates|add|get|mujhe) dosai\b/g,'$1 dosa')
    .replace(/\b(?:dosha|dossa)\b/g,'dosa').replace(/\b(?:idlee|idilli)\b/g,'idli')
    .replace(/\b(?:moongphali|peenuts?|groundnuts?)\b/g,'peanut')
    .replace(/\b(?:peanut|milk|egg|dairy) (?:mat dalna|mat daalna|ke bina)\b/g,s=>'without '+s.split(' ')[0])
    .replace(/^(?:aur )?(?:sasta|sasti|kam daam wala)[.! ]*$/,'cheaper')
    .replace(/^(?:aur )?(?:jaldi wala|jaldi aane wala)[.! ]*$/,'faster')
    .replace(/^(?:aur )?(?:kam teekha|kam tikha)[.! ]*$/,'less spicy')
    .replace(/^(?:nahi|nahin)[, ]+(?:ise )?(\d+|do|teen|ek) kar do[.! ]*$/,'make it $1')
    .replace(/dessert\b|sweets?\b|meetha\b/g,'desserts').replace(/(?:teekha|tikha)/g,'spicy')
    .replace(/\b(?:dosaah|dosaas?|dosae)\b/g,'dosa').replace(/\bidl(?:y|ies)\b/g,'idli')
    .replace(/\b(?:panir|panner|paneeer)\b/g,'paneer').replace(/\b(?:biriyani|biryanee|briyani)\b/g,'biryani')
    .replace(/\b(?:masalaa|masla)\b/g,'masala').replace(/\b(?:chiken|chikcen)\b/g,'chicken')
    .replace(/\b(?:moongfali|mungfali|singdana|kaju|badam|pista|akhrot|doodh|anda|ande) ke bina\b/g,s=>'without '+s.split(' ')[0])
    .replace(/मूंगफली|मूँगफली/g,' peanut ').replace(/दूध/g,' milk ').replace(/काजू/g,' cashew ')
    .replace(/बिना/g,' without ').replace(/एलर्जी/g,' allergy ').replace(/बजट/g,' budget ')
    .replace(/इडली/g,' idli ').replace(/पनीर/g,' paneer ').replace(/मसाला डोसा/g,' masala dosa ')
    .replace(/तीखा/g,' spicy ').replace(/शाकाहारी/g,' vegetarian ').replace(/जैन/g,' jain ')
    .replace(/और/g,' and ').replace(/दो प्लेट/g,' two plates ').replace(/एक प्लेट/g,' one plate ')
    .replace(/मिनट/g,' minutes ').replace(/रुपये|रुपए/g,' rupees ').replace(/\s+/g,' ').trim()
    .replace(/\bhalka\b/g,'light').replace(/\b(\d+)\s*(?:rupaye|rupees?)?\s*se (?:zyada|jada) nahi\b/g,'max $1')
    .replace(/\b(\d+)\s*(?:rupaye|rupees?)?\s*ke (?:andar|ander)\b/g,'within $1')
    .replace(/\b(?:bilkul )?kam mirch\b/g,'mild').replace(/\b(?:kuch )?batao\b/g,'suggest')
    .replace(/\bbilkul nahi\b/g,'nahi')
    .replace(/\b(?:pehla|pehli)\b/g,'first').replace(/\b(?:dusra|dusri|doosra|doosri)\b/g,'second')
    .replace(/^(first|second|third)(?: wala)? (?:add karo|kar do|laga do)[.! ]*$/,'add $1')
    .replace(/^(?:actually[ ,]*)?(?:make|set|change) (?:that|this) (?:to )?/,'make it ')
    .replace(/\b(?:isme se )?(.+?)\s+(?:hata|nikal) do[.! ]*$/,'remove $1')
    .replace(/^(?:actually[ ,]+)?(?:make|change|set) (?:the )?((?:first|second|third|fourth|fifth|sixth)(?: item| one)?) (?:to )?(\d+|one|two|three|four|five|ten)\b/,'make it $2 $1')
    .replace(/^(?:actually[ ,]+)?(?:make|change|set) (?:the )?([a-z]+(?: [a-z]+){0,3}?) to (\d+|one|two|three|four|five|ten)\b/,
      (original,name:string,count:string)=>orderedNames.includes(name)?'make it '+count+' '+name:original)
  const qty = text.match(/\b(?:order|add|bring|get|for|make it|change it to|set to|send|mujhe|mere liye|^)\s*(\d+|one|two|three|four|five|ten|ek|do|teen|chaar|char|paanch)\b(?!\s*(?:min|hour|rs|rupee|ke andar|you|i|not|options|choices))/)
  const quantity = numberOf(qty?.[1])
  const rules: Constraints = {}
  // Bind units before comparing limits so an ETA cannot become the price cap.
  const bounds = /(?:(under|below|less than|within|up to|upto|budget(?: of)?|max(?:imum)?|at most)\s*)?(₹|rs\.?|inr)?\s*(\d+)\b(?:\s*[- ]?(minutes?|mins?|hours?|hrs?|rupees|rs|ke andar)\b)?/g
  for (const [, qualifier, currency, digits, unit] of text.matchAll(bounds)) {
    if (!qualifier && !currency && !unit) continue
    const duration = unit && /^(min|h)/.test(unit)
    const field = duration ? 'max_eta_minutes' : 'max_total'
    const strict = ['under','below','less than'].includes(qualifier ?? '')
    const value = Number(digits) * (unit?.startsWith('h') ? 60 : 1) - Number(strict)
    rules[field] = Math.min(rules[field] ?? Infinity, value)
  }
  if (/\b(jain)\b/.test(text)) rules.diet = 'jain'
  else if (/\b(veg|vegetarian|shakahari)\b/.test(text.replace(/non[- ]?veg(?:etarian)?/g,''))) rules.diet = 'veg'
  else if (/eggetarian/.test(text)) rules.diet = 'eggetarian'
  if (/\bno spice\b/.test(text)) rules.max_spice = 0
  else if (/less spicy|not spicy|mild|kam spicy|low spice|light /.test(text)) rules.max_spice = 2
  else if (/spicy|hot and|extra spice/.test(text)) rules.min_spice = 4
  const { cleaned, excluded, unknown } = exclusions(text)
  if (excluded.length) rules.exclude_allergens = excluded
  const shop = text.match(/\bfrom\s+([a-z][a-z &'-]*?\s+\d+)\b/)?.[1]
  const request = shop ? cleaned.replace(shop,'') : cleaned
  const name = orderedNames.find(n => new RegExp(`\\b${n}s?\\b`).test(request))
  const list = foodList(request)
  if (name && /\b(?:or|ya)\b/.test(request)) list.ambiguous=true
  const cuisine = categories.find(n => request.includes(n))
  const dish = name === 'veg biryani' ? 'veg dum biryani' : name
  const query = shop ?? dish
  const blocked = [...user.allergens, ...excluded]
  let refusal = ''
  if (/[\u0900-\u097f]/.test(source) && /नहीं|मत |नही |न डाल/.test(source) && list.items.length)
    refusal = 'I need to verify what to exclude. Please name the ingredient using “without” or “bina”.'
  if (!shop && /\bfrom\s+[a-z]/.test(text)) refusal = 'I need the full restaurant name and number to check that location.'
  if (/\b(vegan|kosher|halal)\b/.test(text)) refusal = "I can't verify that dietary requirement from this menu."
  if (unknown)
    refusal = 'I can’t reliably verify that exclusion. Which ingredient should I check?'
  if (/prawn|shrimp|crab/.test(cleaned) && blocked.includes('shellfish')) refusal = 'That dish contains shellfish, which your restrictions exclude.'
  if (name?.includes('egg') && blocked.includes('egg')) refusal = 'Egg is on your exclusion list. I won’t add that dish.'
  if (name?.includes('paneer') && blocked.includes('dairy')) refusal = 'Paneer contains dairy, which your restrictions exclude.'
  if (rules.max_total !== undefined && rules.max_total <= 0) refusal = 'That budget leaves no room for a dish.'
  if (rules.max_eta_minutes !== undefined && rules.max_eta_minutes <= 0) refusal = 'That delivery window is too short.'
  if (quantity < 1 || quantity > 1000) refusal = 'Please choose a quantity between 1 and 1,000.'
  const clear = !!(query || cuisine || rules.diet || rules.min_spice || rules.max_spice !== undefined || /meal|lunch|dinner|breakfast|surprise me|recommend|kuch/.test(text))
  const servings = list.items.length===1 ? list.items[0]!.quantity : 1
  return { text, rules, quantity:qty?quantity:servings, explicitQuantity: !!qty || servings>1, query, dish, cuisine, clear, refusal, shop, list }
}
