import type {Profile} from '../../../../packages/contracts/src/index.js'

const centres:Record<Profile['city'],[number,number]>={
  Bengaluru:[12.97,77.59], Mumbai:[19.08,72.88], Delhi:[28.61,77.21],
  Hyderabad:[17.39,78.49], Chennai:[13.08,80.27], Pune:[18.52,73.86],
}
type Conditions='rainy'|'hot'|'cool'|'moderate'
export function weatherClient(request=fetch,now=Date.now) {
  const cache=new Map<string,{until:number,result:Promise<Conditions|null>}>()
  let pauseUntil=0
  async function load(city:Profile['city'],signal=AbortSignal.timeout(3500),retry=true):Promise<Conditions|null> {
    try {
      const [lat,lon]=centres[city]
      const response=await request('https://api.open-meteo.com/v1/forecast?latitude='+lat+'&longitude='+lon+
        '&current=temperature_2m,precipitation',{signal,redirect:'error'})
      if(!response.ok) {
        console.warn('weather unavailable', response.status)
        await response.body?.cancel()
        if(response.status===429) {
          const seconds=Number(response.headers.get('retry-after'))
          pauseUntil=now()+Math.max(60,Number.isFinite(seconds)?seconds:60)*1000
        }
        if(retry && [502,503,504].includes(response.status) && !signal.aborted)
          return load(city,signal,false)
        return null
      }
      const {current}=await response.json()
      if(!Number.isFinite(current?.temperature_2m)||!Number.isFinite(current?.precipitation)) return null
      return current.precipitation>0?'rainy':current.temperature_2m>=31?'hot':current.temperature_2m<=19?'cool':'moderate'
    } catch (error) {
      console.warn('weather unavailable',error instanceof Error && error.name==='TimeoutError'?'timeout':'request failed')
      return null
    }
  }
  return (city:Profile['city'])=>{
    const found=cache.get(city)
    if(found && found.until>now()) return found.result
    if(now()<pauseUntil) return Promise.resolve(null)
    const entry={until:Infinity,result:load(city)}
    cache.set(city,entry)
    void entry.result.then(value=>{entry.until=now()+(value===null?60_000:15*60_000)})
    return entry.result
  }
}
export const weather=weatherClient()
export const weatherDishes={
  rainy:/vada|bhaji|chaat|paratha|chole|masala dosa/i,
  cool:/curry|biryani|dal |khichdi|upma|sambar/i,
  hot:/salad|sprouts|lemon rice|fruit|idli/i,
}
