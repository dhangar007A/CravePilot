import type { outputs } from '../../../../packages/contracts/src/index.js'
import type { PickOption } from '../../../../packages/contracts/src/chat.js'

type Hit = (typeof outputs.search_restaurants)['_output']['restaurants'][number]

// The first dish retains catalogue relevance, meal time and personal history.
// Compare only safe alternatives. Avoid three sizes of the same dish.
export function compare(hits:Hit[],quantity:number,sort:'price'|'eta'|'rating'|'match'):PickOption[] {
  const pool = hits.flatMap(hit=>hit.dishes.map(d=>({
    id:d.id, name:d.name, restaurant:hit.restaurant.name, quantity,
    total:d.price*quantity, eta:d.eta_minutes, rating:d.rating, spice:d.spice_level,
    allergens:d.allergens, diet:d.veg_type, reason:'',
  })))
  const result:PickOption[]=[]
  const base = (p:PickOption)=>p.name.toLowerCase().split(' (')[0]
  const pick = (reason:string,rank:(a:PickOption,b:PickOption)=>number)=>{
    const remaining=pool.filter(p=>!result.some(chosen=>chosen.id===p.id))
    remaining.sort(rank)
    const option=remaining.find(p=>!result.some(chosen=>base(chosen)===base(p))) ?? remaining[0]
    if (option) result.push({...option,reason})
  }
  const price=(a:PickOption,b:PickOption)=>a.total-b.total
  const speed=(a:PickOption,b:PickOption)=>a.eta-b.eta
  const rating=(a:PickOption,b:PickOption)=>b.rating-a.rating
  if (sort==='price') pick('Price pick',price)
  else if (sort==='eta') pick('Speed pick',speed)
  else if (sort==='rating') pick('Rating pick',rating)
  else pick('Top match',()=>0)
  if (sort!=='price') pick('Price pick',price)
  if (sort!=='eta') pick('Speed pick',speed)
  if (result.length<3) pick('Rating pick',rating)
  return result
}

export function ordinal(text:string) {
  const words=['first','second','third','fourth','fifth','sixth']
  const word=text.match(/\b(first|second|third|fourth|fifth|sixth)\b/)?.[1]
  if (word) return words.indexOf(word)
  const number=text.match(/\b(?:option|item|choice)\s*#?(\d+)\b/)?.[1]
  return number===undefined ? undefined : Number(number)-1
}
