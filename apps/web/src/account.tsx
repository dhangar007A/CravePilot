import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X, ArrowRight } from 'lucide-react'
import { allergen, city, diet, type Profile } from '../../../packages/contracts/src/index'
import { api } from './api'

export const dietNames = { veg:'Vegetarian', nonveg:'Non-vegetarian', eggetarian:'Eggetarian', jain:'Jain' }
const points = {
  Bengaluru:[12.968,77.587], Pune:[18.52,73.86], Mumbai:[19.076,72.878],
  Delhi:[28.61,77.21], Hyderabad:[17.385,78.487], Chennai:[13.08,80.27],
} as const

export function Dialog({ title, close, children }: { title: string, close: () => void, children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} aria-label={title} onCancel={close} onClick={e => { if (e.target === ref.current) close() }}>
    <section className="modal"><div className="row"><h2>{title}</h2><button aria-label="Close" className="icon" onClick={close}><X/></button></div>
    {children}</section>
  </dialog>
}

export function Account({ initial, close, email, refresh, auth }: {
  initial:Profile, close:()=>void, email:string|null, refresh:()=>void, auth:boolean
}) {
  const [mode, change] = useState(auth ? 'login' : 'profile')
  const [p, set] = useState(initial)
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const title = mode === 'profile' ? 'Your preferences' : mode === 'login' ? 'Sign in' : 'Create an account'
  return <Dialog title={title} close={close}>
    <form onSubmit={async e => {
      e.preventDefault()
      wait(true)
      const credentials = Object.fromEntries(new FormData(e.currentTarget))
      try {
        if (mode === 'profile') await api('profile', p, 'PUT')
        else await api(mode, { ...credentials, ...(mode === 'signup' ? {profile:p} : {}) })
        refresh()
      } catch (err) { warn((err as Error).message); wait(false) }
    }}>
      {mode !== 'profile' && <>
        <label>Email<input required type="email" name="email" autoComplete="email"/></label>
        <label>Password<input required type="password" minLength={10} placeholder="At least 10 characters" name="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'}/></label>
      </>}
      {mode !== 'login' && <>
        <div className="two"><label>Delivery city<select value={p.city} onChange={e => {
          const c = e.target.value as Profile['city']
          const [lat,lng] = points[c]
          set({...p,city:c,address:c + ' centre',lat,lng})
        }}>{city.options.map(v => <option key={v}>{v}</option>)}</select></label>
        <label>Default budget (₹)<input type="number" required min="1" value={p.budget || ''} onChange={e => set({...p,budget:Number(e.target.value)})}/></label></div>
        <label>Delivery address<input required value={p.address} onChange={e => set({...p,address:e.target.value})}/></label>
        <details><summary>Map coordinates for delivery estimates</summary>
        <div className="two">{(['lat','lng'] as const).map(k => <label key={k}>{k === 'lat' ? 'Latitude' : 'Longitude'}<input type="number" required step="any" value={p[k]} onChange={e=>set({...p,[k]:+e.target.value})}/></label>)}</div></details>
        <label>Diet<select value={p.diet} onChange={e => set({...p,diet:e.target.value as Profile['diet']})}>{diet.options.map(v=><option key={v} value={v}>{dietNames[v]}</option>)}</select></label>
        <fieldset><legend>Allergens to exclude</legend><div className="tags">{allergen.options.map(a => <button type="button" key={a} aria-pressed={p.allergens.includes(a)} onClick={()=>set({...p,allergens:p.allergens.includes(a)?p.allergens.filter(v=>v!==a):[...p.allergens,a]})}>{a.replace('_',' ')}</button>)}</div></fieldset>
        <small>Based on listed ingredients. Kitchens may have cross-contact.</small>
      </>}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>{mode === 'profile' ? 'Save preferences' : title}<ArrowRight size={17}/></button>
    </form>
    {mode === 'profile' && email ? <button className="link" onClick={async()=>{await api('logout',{});refresh()}}>Sign out · {email}</button>
    : <button className="link" onClick={()=>{warn('');change(mode === 'login'?'signup':'login')}}>{mode === 'login'?'New here? Create an account':'Sign in to your account'}</button>}
  </Dialog>
}
