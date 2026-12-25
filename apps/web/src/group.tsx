import { useEffect, useState } from 'react'
import { Copy, Plus, UsersRound } from 'lucide-react'
import type { Cart, Profile } from '../../../packages/contracts/src/index'
import type { GroupMenu, GroupRequest, GroupStatus } from '../../../packages/contracts/src/group'
import { api } from './api'
import { Dialog, dietNames } from './account'

const group = <T,>(body:GroupRequest)=>api<T>('group',body)
const time = (expires:string)=>new Date(expires).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'})

export function Invite({revision,total,busy,refresh}:{revision:number,total:number,busy:boolean,refresh:(c:Cart)=>void}) {
  const [expires,setExpires] = useState<string|null>(null)
  const [url,setUrl] = useState('')
  const [open,show] = useState(false)
  const [pending,wait] = useState(false)
  const [notice,say] = useState('')
  const [split,showSplit]=useState<GroupStatus>()
  useEffect(()=>{
    let active=true
    void group<GroupStatus>({action:'status'}).then(r=>{
      if(active) {setExpires(r.expires);showSplit(r)}
    }).catch(()=>{})
    return ()=>{active=false}
  },[pending,revision])
  useEffect(()=>{
    if(!expires || busy) return
    let active=true
    const tick = async ()=>{
      if(Date.parse(expires)<=Date.now()) {setExpires(null);setUrl('');return}
      if(document.hidden) return
      try {
        const c=await api<Cart>('commerce/view_cart',{})
        if(active && c.revision>revision) refresh(c)
      } catch { if(active) say('The cart could not refresh. Check your connection.') }
    }
    const timer=setInterval(()=>void tick(),4000)
    return ()=>{active=false;clearInterval(timer)}
  },[expires,busy,revision,refresh])
  async function change(start:boolean) {
    wait(true);say('')
    try {
      const reply=await group<{invite?:string,expires:string|null}>(start?{action:'start',revision}:{action:'stop'})
      setExpires(reply.expires)
      setUrl(reply.invite ? location.origin+'/#join='+reply.invite : '')
      if(!start) show(false)
    } catch(err) {say((err as Error).message)} finally {wait(false)}
  }
  const guests=split?.revision===revision?split.contributions:[]
  return <>
    {!!guests.length && <section className="split" aria-label="Group spending">
      <b>Group spending</b>
      <div className="row"><span>You</span>₹{total-guests.reduce((n,g)=>n+g.total,0)}</div>
      {guests.map((g,i)=><div className="row" key={i}><span>{i+1}. {g.alias} · {g.quantity}×</span>₹{g.total}</div>)}
    </section>}
    <button className="groupInvite" disabled={busy} onClick={()=>show(true)}><UsersRound size={17}/>
      {expires?'Group open · Manage link':'Invite friends'}</button>
    {open&&<Dialog title="Group order" close={()=>show(false)}>
      <div className="groupContent">
        <p>Anyone with this link can add dishes from this restaurant for 30 minutes. Only you can check out. Review the cart again after friends add items.</p>
        {expires&&<strong>Open until {time(expires)}</strong>}
        {url&&expires&&<>
          <input aria-label="Invitation link" readOnly value={url} onFocus={e=>e.target.select()}/>
          <button className="primary" onClick={async()=>{
            try {await navigator.clipboard.writeText(url);say('Link copied')}
            catch {say('Select the invitation link and copy it manually.')}
          }}><Copy size={16}/>Copy link</button>
        </>}
        <button className={expires?'secondary':'primary'} disabled={pending} onClick={()=>void change(true)}>
          {expires?'Replace invitation link':'Create group link'}</button>
        {expires&&<button disabled={pending} onClick={()=>void change(false)}>Stop sharing</button>}
        <span role="status">{notice}</span>
      </div>
    </Dialog>}
  </>
}

export function Join({invite,profile,close,edit}:{invite:string,profile:Profile,close:()=>void,edit:()=>void}) {
  const [menu,setMenu]=useState<GroupMenu>()
  const [notice,say]=useState('')
  const [busy,wait]=useState(false)
  const [alias,setAlias]=useState('')
  async function load() {
    try {setMenu(await group<GroupMenu>({action:'menu',invite}))}
    catch(err){setMenu(undefined);say((err as Error).message)}
  }
  useEffect(()=>{void load()},[invite])
  useEffect(()=>{
    if(!menu || busy) return
    let active=true
    const timer=setInterval(async()=>{
      if(document.hidden) return
      try {
        const next=await group<GroupMenu>({action:'menu',invite})
        if(active && next.revision>menu.revision) setMenu(next)
      } catch {if(active) say('Refresh to check whether sharing is still open.')}
    },12000)
    return ()=>{active=false;clearInterval(timer)}
  },[menu,busy,invite])
  async function add(dish:GroupMenu['dishes'][number]) {
    if(!menu || busy) return
    wait(true)
    try {
      await group({action:'add',invite,dish_id:dish.id,revision:menu.revision,...(alias.trim()?{alias:alias.trim()}:{})})
      say('Added '+dish.name+' to the group cart.')
    } catch(err){say((err as Error).message)}
    await load()
    wait(false)
  }
  return <Dialog title="Join group order" close={close}>
    <div className="groupContent">
      {menu&&<>
        <div className="groupSummary"><b>{menu.restaurant}</b>
          <small>{menu.count} in cart · Open until {time(menu.expires)}</small></div>
        <div className="row"><b>Your items · ₹{menu.my_total}</b><small>₹{menu.remaining} available</small></div>
        <label>Nickname for the host (optional)<input maxLength={30} placeholder="Guest" value={alias} onChange={e=>setAlias(e.target.value)}/></label>
        <p>Only your host can place the order. They can see your nickname and subtotal.</p>
        <button className="secondary" onClick={edit}>Check preferences · {dietNames[profile.diet]}</button>
      </>}
      <strong role="status">{notice || (!menu?'Loading invitation…':'')}</strong>
      {menu&&!menu.dishes.length&&<p>No more dishes fit the shared limits and your preferences.</p>}
      {menu?.dishes.map(d=><div className="row groupDish" key={d.id}>
        <div><b>{d.name}</b><small>₹{d.price} · {d.veg_type} · Spice {d.spice_level}/5</small>
          <small>{d.allergens.length?'Contains '+d.allergens.join(', ').replaceAll('_',' '):'No allergens listed'}</small></div>
        <button className="secondary" aria-label={'Add '+d.name} disabled={busy} onClick={()=>void add(d)}><Plus size={14}/>Add</button>
      </div>)}
      <button className="secondary" onClick={close}>Back to Genie</button>
    </div>
  </Dialog>
}
