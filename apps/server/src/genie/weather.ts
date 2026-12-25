import type {Profile} from '../../../../packages/contracts/src/index.js'

const centres:Record<Profile['city'],[number,number]>={
  Bengaluru:[12.97,77.59], Mumbai:[19.08,72.88], Delhi:[28.61,77.21],
  Hyderabad:[17.39,78.49], Chennai:[13.08,80.27], Pune:[18.52,73.86],
}
type Conditions='rainy'|'hot'|'cool'|'moderate'
export function weatherClient(request=fetch,now=Date.now) {
  const cache=new Map<string,{until:number,result:Promise<Conditions|null>}>()
  async function load(city:Profile['city']):Promise<Conditions|null> {
    try {
      const [lat,lon]=centres[city]
      const response=await request('https://api.open-meteo.com/v1/forecast?latitude='+lat+'&longitude='+lon+
        '&current=temperature_2m,precipitation',{signal:AbortSignal.timeout(1800),redirect:'error'})
      if(!response.ok) return null
      const {current}=await response.json()
      if(!Number.isFinite(current?.temperature_2m)||!Number.isFinite(current?.precipitation)) return null
      return current.precipitation>0?'rainy':current.temperature_2m>=31?'hot':current.temperature_2m<=19?'cool':'moderate'
    } catch { return null }
  }
  return (city:Profile['city'])=>{
    const found=cache.get(city)
    if(found && found.until>now()) return found.result
    const result=load(city)
    cache.set(city,{until:now()+15*60_000,result})
    return result
  }
}
export const weather=weatherClient()
export const weatherDishes={
  rainy:/vada|bhaji|chaat|paratha|chole|masala dosa/i,
  cool:/curry|biryani|dal |khichdi|upma|sambar/i,
  hot:/salad|sprouts|lemon rice|fruit|idli/i,
}
