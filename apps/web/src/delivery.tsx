import { Check, Clock3 } from 'lucide-react'
import { statuses } from '../../../packages/contracts/src/index'
import type { Order } from '../../../packages/contracts/src/chat'

export type DeliveryEvent=Order['history'][number]
const label=(s:string)=>s.toLowerCase().replaceAll('_',' ')
const time=(at:string)=>new Date(at).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit',second:'2-digit'})

export function Delivery({order,events,online,send}:{
  order:Order,events:DeliveryEvent[],online:boolean,send:((message:string)=>void)|undefined
}) {
  const times=new Map([...order.history,...events].map(e=>[e.status,e.at]))
  const cancelled=times.has('CANCELLED')
  const steps=cancelled ? [...statuses.filter(s=>times.has(s)),'CANCELLED' as const] : [...statuses]
  const latest=steps.filter(s=>times.has(s)).at(-1) ?? order.status
  const active=latest!=='DELIVERED' && !cancelled
  return <section className={'tracking'+(cancelled?' stopped':'')} aria-label="Order progress">
    <div className="row" role="status">
      <b>{label(latest)}</b>
      <small>{active?(online?'Live updates':'Reconnecting…'):'#'+order.order_id.slice(0,8)}</small>
    </div>
    <ol>{steps.map(s=>{
      const at=times.get(s)
      return <li key={s} className={at?'reached':''} aria-current={s===latest?'step':undefined}>
        <span>{at?<Check size={12}/>:<Clock3 size={12}/>}</span>
        {label(s)}{at && <time dateTime={at}>{time(at)}</time>}
      </li>
    })}</ol>
    {active && send && <div className="row">
      <button onClick={()=>send('Track my order')}>Refresh status</button>
      {['PLACED','ACCEPTED'].includes(latest) && <button onClick={()=>send('Cancel my order')}>Cancel order</button>}
    </div>}
    {active && <small>Cancellation is available until preparation starts.</small>}
  </section>
}
