import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUp, ArrowUpRight, BadgeIndianRupee, Check, ChevronDown, Clock3, History, Leaf,
  MapPin, Mic, Minus, Pencil, Plus, RotateCcw, ShieldCheck, ShoppingBag, SlidersHorizontal,
  Sparkles, Square, Trash2, UserRound, Volume2, VolumeOff, X, Zap, Flame, WandSparkles,
  Soup, Citrus, Pizza, Cherry, CloudSun,
} from 'lucide-react'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/fraunces/wght-italic.css'
import './style.css'
import type { Card, Message, Reply, Turn, PickOption } from '../../../packages/contracts/src/chat'
import type { Cart, Profile } from '../../../packages/contracts/src/index'
import { mealAt } from '../../../packages/contracts/src/index'
import { tighten } from '../../../packages/commerce/src/policy'
import { api, stream } from './api'
import { Account, Dialog, dietNames } from './account'
import { Bag, Genie } from './art'
import { Invite, Join } from './group'
import { Delivery, type DeliveryEvent } from './delivery'

const choices = [
  ['Masala dosa', 'Order a masala dosa'],
  ['Kadai paneer', 'Order kadai paneer'],
  ['Gulab jamun', 'Order gulab jamun'],
  ['Rice dishes', 'Order a rice dish'],
]
const shortcuts = [
  [Flame, 'Spicy under ₹300', 'Something spicy under ₹300'],
  [Zap, 'In 30 minutes', 'I want a meal in 30 minutes'],
  [WandSparkles, 'Meal idea', 'What should I eat right now?'],
  [History, 'My usual', 'Suggest my usual'],
  [History, 'Plan for two', 'Plan a meal for 2'],
  [History, 'Compare cuisines', 'Compare cuisines'],
  [CloudSun, 'Weather pick', 'Suggest a meal for the weather'],
] as const
const labels:Record<string,string> = {
  view_cart:'Checking your cart', search_restaurants:'Finding matching dishes', get_menu:'Checking the menu',
  add_to_cart:'Updating your cart', preview_order:'Reviewing prices', place_order:'Checking out',
  track_order:'Checking your order', cancel_order:'Cancelling your order',
}
const statusLabel = (v: string) => v.replaceAll('_',' ').toLowerCase()
type Send = (text: string, edit?: Turn['edit']) => void
type HistoryItem = { restaurant:string, order_id:string, status:string, total:number, placed_at:string }
type Taste = {dish:string|null,hour:number|null,skipped:number|null,deliveries:number,spend:number|null,cuisine:string|null,restaurant:string|null,spice:number|null}

function tilt(event:PointerEvent<HTMLButtonElement>) {
  const card = event.currentTarget
  if (event.pointerType !== 'mouse' || event.type !== 'pointermove' ||
    !matchMedia('(prefers-reduced-motion: no-preference) and (hover: hover)').matches) {
    card.style.removeProperty('--pitch')
    card.style.removeProperty('--yaw')
    card.style.removeProperty('--light')
    return
  }
  const {left,top,width,height} = card.getBoundingClientRect()
  const x = (event.clientX-left)/width
  const y = (event.clientY-top)/height
  card.style.setProperty('--pitch', (0.5-y)*10+'deg')
  card.style.setProperty('--yaw', (x-0.5)*13+'deg')
  card.style.setProperty('--light', x*100+'% '+y*100+'%')
}

function Welcome({send}: { send: Send }) {
  const [meal,setMeal] = useState(()=>mealAt(Date.now()))
  useEffect(()=>{
    const tick=setInterval(()=>setMeal(mealAt(Date.now())),60000)
    return ()=>clearInterval(tick)
  },[])
  return <section className="welcome">
    <div className="chefStage" aria-hidden="true">
      <div className="orbit"><Soup/><Citrus/><Cherry/><Pizza/></div>
      <Genie/>
    </div>
    <h1>What are you <em>craving?</em></h1>
    <p>Tell me your budget, timing and foods to avoid.</p>
    <div className="ideas">
      {choices.map(([name, message],i) => <button key={i} className="idea" onClick={()=>send(message!)}
        onPointerMove={tilt} onPointerLeave={tilt} onPointerCancel={tilt}>
        <div className={'food photo'+i}/><span>{name}<ArrowUpRight size={16}/></span>
      </button>)}
    </div>
    <div className="shortcuts">{shortcuts.map(([Icon, name, text])=><button key={name} onClick={()=>send(text)}><Icon size={16}/>
      {name==='Meal idea'?meal.charAt(0).toUpperCase()+meal.slice(1)+' pick':name}</button>)}</div>
  </section>
}

function Options({options,send,active}:{options:PickOption[],send:Send,active:boolean}) {
  return <ol className="choices" aria-label="Meal choices">
    {options.map((p,i)=><li key={p.id}>
      <div className="row"><small>{i+1} · {p.reason}</small><strong>₹{p.total}</strong></div>
      <b>{p.quantity} × {p.name}</b>
      <small>{p.restaurant}</small>
      <div className="facts">★ {p.rating} · {p.eta} min · Spice {p.spice}/5</div>
      {i>0 && <small className="diff">{p.total===options[0]!.total?'Same price':'₹'+Math.abs(p.total-options[0]!.total)+(p.total<options[0]!.total?' less':' more')} · {p.eta===options[0]!.eta?'same ETA':Math.abs(p.eta-options[0]!.eta)+' min '+(p.eta<options[0]!.eta?'faster':'slower')} than #1</small>}
      <small>{statusLabel(p.diet)} · {p.allergens.length ? 'Lists '+p.allergens.map(statusLabel).join(', ') : 'No listed allergens'}</small>
      {active && <button className="primary" onClick={()=>send('Add option '+(i+1))}>
        <Plus size={15}/>{i===0?'Add this':'Add option '+(i+1)}
      </button>}
    </li>)}
  </ol>
}

function OrderLimits({cart,profile}:{cart:Cart,profile:Profile}) {
  const rules = tighten({ diet:profile.diet, exclude_allergens:profile.allergens }, cart.constraints)
  const excluded = rules.exclude_allergens?.map(statusLabel).join(', ')
  return <div className="limits" aria-label="Order limits">
    <span><Leaf/>{dietNames[rules.diet ?? profile.diet]}</span>
    {excluded && <span><ShieldCheck/>Excludes {excluded}</span>}
    <span><BadgeIndianRupee/>Up to ₹{cart.effective_budget}</span>
    {rules.max_eta_minutes && <span><Clock3/>Within {rules.max_eta_minutes} min</span>}
    {rules.min_spice !== undefined && <span><Flame/>Spice ≥ {rules.min_spice}/5</span>}
    {rules.max_spice !== undefined && <span><Flame/>Spice ≤ {rules.max_spice}/5</span>}
  </div>
}

function Approval({ card, send, active, profile }: { card: Card, send: Send, active:boolean, profile:Profile }) {
  const [expired, expire] = useState(Date.parse(card.expires) <= Date.now())
  useEffect(()=>{
    const timer = setTimeout(()=>expire(true), Math.max(0,Date.parse(card.expires)-Date.now()))
    return ()=>clearTimeout(timer)
  },[card.id])
  return <section className="approval">
    <div className="row"><strong>{card.restaurant}</strong><small><Clock3 size={14}/> {card.cart.eta_minutes} min</small></div>
    {card.cart.lines.map(l=><div key={l.dish_id} className="row"><span>{l.quantity} × {l.name}</span><b>₹{l.subtotal}</b></div>)}
    <div className="row total"><span>Order total</span>₹{card.cart.total}</div>
    {active && !expired && <OrderLimits cart={card.cart} profile={profile}/>}
    <small><MapPin size={14}/>{active && profile.address===profile.city+' centre' ? profile.address : card.destination}</small>
    {active && !expired && card.cart.total>2000 && <div className="approvalStep">
      <ShieldCheck size={17}/>{card.extra?'Step 2 of 2 · Final approval':'Step 1 of 2 · Review total'}
    </div>}
    {active && (expired ? <button className="link" onClick={()=>send('Review cart')}>Preview expired · Review again</button>
      : <div className="actions"><button className="primary" onClick={()=>send('Yes')}><Check size={17}/>{card.extra?'Confirm again':card.cart.total > 2000?'Confirm total':'Place order'} · ₹{card.cart.total}</button>
      <button className="secondary" onClick={()=>send('No')}>No thanks</button></div>)}
  </section>
}

function CartPanel({cart, send, busy, edit, profile, close, refresh}:{
  refresh:(c:Cart)=>void
  cart:Cart, send: Send, busy:boolean, edit:()=>void, profile:Profile, close:()=>void
}) {
  return <aside>
    <div className="row cartTitle"><h2><ShoppingBag size={21}/>Your cart <span>{cart.lines.reduce((n,l)=>n+l.quantity,0)}</span></h2>
      <button aria-label="Close cart" className="icon mobile" onClick={close}><X/></button></div>
    {!cart.lines.length ? <div className="empty"><Bag/><b>Your cart is empty</b>
      <p>Tell Genie what you’d like and<br/>your picks will appear here.</p></div> :
      <section className="items">
      {cart.lines.map(l=><div className="item" key={l.dish_id}>
        <div className="row"><strong>{l.name}</strong><b>₹{l.subtotal}</b></div>
        <div className="row"><small>₹{l.unit_price} each</small><div className="stepper">
          {[-1,0,1].map(n=>n ? <button key={n} aria-label={n>0 ? 'Increase quantity' : 'Decrease quantity'} disabled={busy}
            onClick={()=>{close();send(l.quantity+n ? 'Set quantity to '+(l.quantity+n) : 'Remove '+l.name,
              {quantity:l.quantity+n,dish_id:l.dish_id,expected_revision:cart.revision})}}>
            {n>0?<Plus/>:l.quantity===1?<Trash2/>:<Minus/>}</button>:<b key={0}>{l.quantity}</b>)}
        </div></div>
      </div>)}
      <div className="row total"><span>Total</span>₹{cart.total}</div>
      <div className="row"><small><Clock3 size={14}/>{cart.eta_minutes} min</small><small>₹{Math.max(0,cart.effective_budget-cart.total)} left in budget</small></div>
      <OrderLimits cart={cart} profile={profile}/>
      {cart.warnings.map(w=><p key={w} role="alert">{statusLabel(w)}</p>)}
      <button disabled={busy} className="primary" onClick={()=>{close();send('Review cart')}}>Review order <ArrowUpRight size={17}/></button>
      <progress className="spending" aria-label="Budget used" max={cart.effective_budget} value={cart.total}/>
      <Invite revision={cart.revision} total={cart.total} busy={busy} refresh={refresh}/>
      </section>}
    <section className="prefs">
      <div className="row"><b><SlidersHorizontal size={17}/>Saved preferences</b><button onClick={edit} aria-label="Edit preferences"><Pencil size={14}/> Edit</button></div>
      <div className="pref"><Leaf size={17}/>Diet<span>{dietNames[profile.diet]}</span></div>
      <div className="pref"><ShieldCheck size={17}/>Allergies<span>{profile.allergens.map(a=>a.replace('_',' ')).join(', ') || 'None set'}</span></div>
      <div className="pref"><BadgeIndianRupee size={17}/>Budget<span>₹{profile.budget}</span></div>
    </section>
    <div className="safe"><ShieldCheck size={17}/>You approve every order</div>
  </aside>
}

interface SpeechInput {
  lang:string, start:()=>void, stop:()=>void, onend:()=>void, onerror:()=>void,
  onresult:(e:{results:{0:{0:{transcript:string}}}})=>void
}
type WindowVoice = typeof window & {SpeechRecognition?:new()=>SpeechInput, webkitSpeechRecognition?:new()=>SpeechInput}
function App() {
  const [profile, setProfile] = useState<Profile>()
  const [email,setEmail] = useState<string|null>(null)
  const [cart, replaceCart] = useState<Cart>()
  const setCart = useCallback((next:Cart)=>{
    replaceCart(old=>old && old.revision>next.revision ? old : next)
  },[])
  const [messages, setMessages] = useState<Message[]>([])
  const invite = location.hash.match(/^#join=([\w-]{43})$/)?.[1]
  const [dialog, modal] = useState(invite?'join':'')
  const [dark,setDark]=useState(()=>localStorage.getItem('twiggy.theme')==='dark')
  useEffect(()=>{
    document.documentElement.classList.toggle('night',dark)
    localStorage.setItem('twiggy.theme',dark?'dark':'light')
  },[dark])
  const [text, write] = useState('')
  const [busy, wait] = useState(false)
  const [live, working] = useState('')
  const [error, warn] = useState('')
  const [history, orders] = useState<HistoryItem[]>([])
  const [taste,remember]=useState<Taste>()
  const [status, update] = useState<Record<string,DeliveryEvent[]>>({})
  const [online,connect]=useState(false)
  const [language,languageChange]=useState('en-IN')
  const [reset,resetMemory]=useState(false)
  const [voice, speak] = useState(false)
  const [mic, listen] = useState<SpeechInput>()
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const active = messages.at(-1)?.result.card
  const count = cart?.lines.reduce((n,l)=>n+l.quantity,0) ?? 0
  const guard = (err:unknown) => warn((err as Error).message)
  async function load() {
    try {
      const response = await fetch('/api/profile')
      if (response.status === 401) await api('guest', {})
      else if (!response.ok) throw new Error('Profile unavailable. Reload to try again.')
      const [p,account,chat] = await Promise.all([
        api<Profile & {revision:number}>('profile'), api<{email:string|null}>('account'), api<{history:Message[],cart:Cart}>('chat'),
      ])
      const {revision:_, ...fields} = p
      setEmail(account.email)
      setProfile(fields)
      replaceCart(chat.cart)
      setMessages(chat.history)
    } catch(err) { guard(err) }
  }
  useEffect(()=>{void load()},[])
  useEffect(()=>{
    if (!profile) return
    const events = new EventSource('/api/events')
    events.onopen=()=>connect(true)
    events.onerror=()=>connect(false)
    events.onmessage = event => {
      const {order_id,status,at} = JSON.parse(event.data)
      update(old=>{
        const previous=old[order_id]??[]
        return previous.some(e=>e.status===status)?old:{...old,[order_id]:[...previous,{status,at}]}
      })
      orders(old=>old.map(item=>item.order_id===order_id?{...item,status}:item))
    }
    return ()=>events.close()
  },[profile])
  useEffect(()=>{end.current?.scrollIntoView({block:'end'})},[messages,live,busy])
  useEffect(()=>{
    const onKey = (event:KeyboardEvent)=>{
      if(event.key==='Escape') modal('')
      if(dialog || event.isComposing || event.repeat) return
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){
        event.preventDefault()
        input.current?.focus()
      }
      if(event.altKey && event.key.toLowerCase()==='j'){
        event.preventDefault()
        setDark(d=>!d)
      }
    }
    const sync = ()=>{if(!busy) void api<Cart>('commerce/view_cart',{}).then(setCart).catch(guard)}
    window.addEventListener('keydown',onKey)
    window.addEventListener('focus',sync)
    return ()=>{window.removeEventListener('keydown',onKey);window.removeEventListener('focus',sync)}
  },[busy,dialog])
  async function send(message:string, edit?:Turn['edit']) {
    if (!message.trim() || busy) return
    const body: Turn = { turn_id:crypto.randomUUID(), message:message.trim(), edit,
      ...(active ? {reply_to_card_id:active.id} : {}) }
    write('');warn('');wait(true);working('Looking into it…')
    let pending:Reply = { text:'',calls:[],kind:'status' }
    const display = ()=>setMessages([...messages,{message,result:pending}])
    display()
    try {
      await stream(body, event=>{
        if(event.type==='tool') working(labels[event.name] ?? event.name)
        if(event.type==='cart') setCart(event.cart)
        if(event.type==='trace') { pending={...pending,calls:[...pending.calls,event.call]};display() }
        if(event.type==='delta') {working('');pending={...pending,text:pending.text+event.text};display()}
        if(event.type==='done') {
          pending=event.result
          if(pending.cart) setCart(pending.cart)
          display()
          if(voice && window.speechSynthesis) {
            speechSynthesis.cancel()
            const reader = new SpeechSynthesisUtterance(pending.text)
            reader.lang='en-IN';speechSynthesis.speak(reader)
          }
        }
      })
    } catch(err) {guard(err);await load()}
    finally {wait(false);working('');input.current?.focus()}
  }
  function record() {
    if(mic){mic.stop();return}
    const w = window as WindowVoice
    const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition
    if(!Recognition){warn('Speech input isn’t available in this browser. Please type instead.');return}
    const rec = new Recognition()
    rec.lang=language
    rec.onend=()=>listen(undefined)
    rec.onerror=()=>warn('Microphone unavailable. Check permissions or type instead.')
    rec.onresult=e=>write(e.results[0][0].transcript)
    try {rec.start();listen(rec)} catch {warn('Could not start the microphone. Please type instead.')}
  }
  if(!profile || !cart) return <div className="loading" role="status"><Genie/>{error || 'Opening Genie…'}
    {error && <button className="primary" onClick={()=>{warn('');void load()}}>Try again</button>}</div>
  const preferences = ()=>modal('preferences')
  return <>
    <header><div className="bar">
      <div className="brand"><span className="logo"><Sparkles size={23}/></span>Twiggy</div>
      <div className="divider"/>
      <button className="location" onClick={preferences}><MapPin size={17}/>{profile.city}<ChevronDown size={15}/></button>
      <div className="spacer"/>
      <button className="orderButton" onClick={async()=>{try{
        const [receipts,memory]=await Promise.all([api<HistoryItem[]>('orders'),api<Taste>('memory')])
        orders(receipts);remember(memory);resetMemory(false);modal('orders')
      }catch(err){guard(err)}}} aria-label="Order history"><History size={19}/><span>Orders</span></button>
      {!count && <button className="mobile icon" onClick={()=>modal('cart')} aria-label="View cart"><ShoppingBag size={20}/></button>}
      <button className="profile" aria-label={email?'Account':'Sign in'} onClick={()=>modal(email?'preferences':'login')}>{email ? email.charAt(0).toUpperCase() : <UserRound size={19}/>}<span>{email?'Account':'Sign in'}</span></button>
    </div></header>
    <main>
      <section className="chat">
        <div className="row title"><h2><Sparkles size={20} fill="currentColor"/>Genie</h2>
          <div className="tools">
          <button className="icon" title="Dark mode (Alt+J) · Focus message (Ctrl+K)" aria-label="Dark mode" aria-pressed={dark} onClick={()=>setDark(d=>!d)}>{dark?'☀':'☾'}</button>
          <button className="icon" title={voice?'Mute speech':'Read replies aloud'} aria-label="Read replies aloud" aria-pressed={voice} onClick={()=>{if(voice) window.speechSynthesis?.cancel();speak(!voice)}}>{voice?<Volume2/>:<VolumeOff/>}</button>
          <button disabled={busy} onClick={async()=>{try{await api('chat',undefined,'DELETE');setMessages([]);write('');warn('');input.current?.focus()}catch(err){guard(err)}}}><RotateCcw size={15}/>New chat</button>
          </div>
        </div>
        <div className="feed">
        {!messages.length ? <Welcome send={send}/> : <div className="thread">
          {messages.map(({message,result:r},i)=>{
            const current = i===messages.length-1
            const order = r.order
            return <article key={i}><div className="bubble">{message}</div>
            <div className="answer"><Genie small/><div>
              {r.calls.length>0 && <details className="trace"><summary>{r.calls.length} tool call{r.calls.length===1?'':'s'}</summary>
                {r.calls.map((t,k)=><div key={k}><code>{t.name}</code><span>{t.detail} · {t.ms} ms</span></div>)}</details>}
              <p aria-live={current?'polite':'off'}>{current && busy && live ? live : r.text}</p>
              {/\b(weather|mausam)\b/i.test(message) && r.options && <small><a href="https://open-meteo.com/" target="_blank" rel="noreferrer">City weather by Open-Meteo</a></small>}
              {r.options?.length ? <Options options={r.options} send={send} active={current && !busy && r.suggestedRevision===cart.revision}/> :
                current && !busy && r.suggestedRevision===cart.revision &&
                <button className="primary" onClick={()=>send('Add this')}><Plus size={16}/>Add this</button>}
              {r.card&&<Approval card={r.card} send={send} profile={profile} active={current && !busy && cart.revision===r.card.cart.revision}/>}
              {current && !busy && r.card && cart.revision!==r.card.cart.revision &&
                <div className="changed" role="status">{count ? <>Your cart changed. <button className="link" onClick={()=>send('Review cart')}>Review new total · ₹{cart.total}</button></> : 'Your cart is now empty.'}</div>}
              {order && <Delivery order={order} events={status[order.order_id]??[]} online={online} send={current&&!busy?send:undefined}/>}
            </div></div></article>
          })}
          <div ref={end}/>
        </div>}
        </div>
        <footer>
          {mic && <div role="status" className="listening">Listening · {language==='hi-IN'?'Hindi':'English'} · Review text before sending</div>}
          {count>0 && <button className="mobile basketBar" onClick={()=>modal('cart')} aria-label="View cart">
            <ShoppingBag size={16}/>View cart · {count} {count===1?'item':'items'}<strong>₹{cart.total}</strong><ArrowUpRight size={16}/>
          </button>}
          {error && <div className="notice" role="alert">{error}<button onClick={()=>warn('')} aria-label="Dismiss"><X size={15}/></button></div>}
          <form className="composer" onSubmit={e=>{e.preventDefault();void send(text)}}>
            <input ref={input} aria-label="Message Genie" maxLength={1000} placeholder={mic?'Listening…':'Ask Genie for a meal…'} value={text} onChange={e=>write(e.target.value)}/>
            <select className="speechLanguage" aria-label="Voice language" disabled={!!mic} value={language} onChange={e=>languageChange(e.target.value)}>
              <option value="en-IN">EN</option><option value="hi-IN">हिं</option>
            </select>
            <button type="button" className="icon" aria-label={mic?'Stop listening':'Voice input'} onClick={record}>{mic?<Square fill="currentColor"/>:<Mic/>}</button>
            <button className="send" aria-label="Send message" disabled={busy || !text.trim()}><ArrowUp size={22}/></button>
          </form>
          <small>Simulated orders · Check your details before confirming.</small>
        </footer>
      </section>
      <div className={'side '+(dialog==='cart'?'open':'')} onClick={e=>{if(e.target===e.currentTarget)modal('')}}>
        <CartPanel cart={cart} send={send} busy={busy} edit={preferences} profile={profile} close={()=>modal('')} refresh={setCart}/>
      </div>
    </main>
    {invite&&dialog==='join'&&<Join invite={invite} profile={profile} edit={()=>modal('preferences')} close={()=>{
      window.history.replaceState(null,'',location.pathname);modal('')
    }}/>}
    {(dialog==='login' || dialog==='preferences') && <Account email={email} initial={profile} auth={dialog==='login'} close={()=>modal(invite?'join':'')} refresh={()=>location.reload()}/>}
    {dialog==='orders'&&<Dialog title="Order history" close={()=>{modal('');resetMemory(false)}}>
      {taste && (!!taste.deliveries||!!taste.skipped) && <section className="groupSummary">
        <b>From {taste.deliveries} {taste.deliveries===1?'delivery':'deliveries'}</b>
        <small>Skipped picks · {taste.skipped??0}</small>
        {!!taste.deliveries && <>
        <small>Usual dish · {taste.dish} · {taste.hour}:00 IST</small>
        <small>Most frequent cuisine · {taste.cuisine}</small>
        <small>Most visited · {taste.restaurant}</small>
        <small>Mean spend ₹{taste.spend} · Average spice {taste.spice}/5</small></>}
        <button className="link" disabled={busy} onClick={async()=>{
        if(!reset){resetMemory(true);return}
        try{await api('memory',undefined,'DELETE');location.reload()}catch(err){modal('');guard(err)}
      }}>{reset?'Confirm reset · Receipts will stay in history':'Reset recommendation memory'}</button></section>}
      {!!taste?.deliveries&&<div className="actions">
        <button disabled={busy} className="primary" onClick={()=>{modal('');send('Suggest my usual')}}>My usual</button>
        <button disabled={busy} className="secondary" onClick={()=>{modal('');send('Same as last time')}}>Last delivery</button>
      </div>}
      {!history.length?<p>You haven’t placed an order yet.</p>:history.map(o=><div className="history" key={o.order_id}>
        <div className="row"><b>{o.restaurant}</b>₹{o.total}</div>
        <small>#{o.order_id.slice(0,8)} · {new Date(o.placed_at).toLocaleDateString('en-IN')} · {statusLabel(o.status)}</small>
      </div>)}
    </Dialog>}
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)
