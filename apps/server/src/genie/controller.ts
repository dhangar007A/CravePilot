import type { Cart, Profile, Input, Constraints } from '../../../../packages/contracts/src/index.js'
import { meal, mealAt } from '../../../../packages/contracts/src/index.js'
import type { Card, Order, Reply, Turn, PickOption } from '../../../../packages/contracts/src/chat.js'
import { compare, ordinal } from './choices.js'
import {weather,weatherDishes} from './weather.js'
import { interpret } from './intent.js'
import { modelSearch } from './model.js'
import type { Pool } from 'pg'
import { configuredOpenAI } from './openai.js'
import { budgetedPlan } from './budget.js'
import { type Call, type Emit, ToolError } from './client.js'
import { blocked, CommerceError, tighten } from '../../../../packages/commerce/src/policy.js'

export type State = {
  skipped?:string[]
  pending?: { card: Card, ref: string }, focus?: string, orderId?: string,
  uncertain?: string, lastQuestion?: string, revision?: number,
  awaitingDish?: { constraints: Constraints, quantity: number, lineRevision?: number,
    bundle?: {items:{name:string,quantity:number}[],revision:number,shop?:string} },
  suggestion?: { dish: string, quantity: number, constraints: Constraints, revision: number, options?:PickOption[],
    extra?:NonNullable<Input<'add_to_cart'>['additional_items']> },
}
const yes = /^(yes|yes please|confirm|confirm order|place it|haan|ha|han|haan ji|h[āa]n ji)[.! ]*$/i
const no = /^(no|no thanks|decline|nahi|nahin|cancel|never mind|stop)[.! ]*$/i

export function controller(pool:Pool, clock=Date.now) {
  // Only the opaque card reference and quote are persisted. A restart requires a new approval.
  const secrets = new Map<string, string>()
  return async function respond(call: Call, emit: Emit, state: State, turn: Turn, profile: Profile, nextCard: string, owner:string): Promise<Reply> {
    const previous = state.pending
    const previousRevision = state.revision
    const suggestion = state.suggestion
    const awaiting = state.awaitingDish
    delete state.suggestion
    delete state.awaitingDish
    const secret = previous && secrets.get(previous.card.id)
    if (previous) secrets.delete(previous.card.id)
    delete state.pending
    const result: Reply = { text: '', kind: 'error', calls: [] }
    const finish = (kind: Reply['kind'], text: string) => {
      if (kind === 'clarify') state.lastQuestion = text
      else delete state.lastQuestion
      return { ...result, kind, text }
    }
    function show(cart: Cart) {
      result.cart = cart
      state.revision = cart.revision
      emit({ type: 'cart', cart })
    }
    function present(p: { confirmation_id: string, preview_ref: string, expires_at: string, cart: Cart, destination: string },
      restaurant: string, extra: boolean, intro = '') {
      const card = { id: nextCard, expires: p.expires_at, cart: p.cart, restaurant, destination: p.destination, extra }
      secrets.set(nextCard, p.confirmation_id)
      setTimeout(() => secrets.delete(nextCard), 300000).unref()
      state.pending = { card, ref: p.preview_ref }
      result.card = card
      show(p.cart)
      const total = '₹' + p.cart.total
      return finish('preview', extra
        ? `This order is over ₹2,000. Confirm the ${total} total once more to place it?`
        : `${intro}Your total is ${total}, with delivery in about ${p.cart.eta_minutes} minutes. Shall I place the order?`)
    }
    async function orderConfirmed(order: Order) {
      state.orderId = order.order_id
      delete state.uncertain
      delete state.focus
      result.order = order
      show(await call('view_cart', {}))
      return finish('placed', `Order placed! Your order number is ${order.order_id.slice(0,8)}. I’ll keep you posted here.`)
    }
    async function review(cart: Cart, intro = '') {
      if (!cart.restaurant_id) return finish('clarify', 'Your cart is empty. What would you like to eat?')
      const menu = await call('get_menu', { restaurant_id: cart.restaurant_id })
      const approval = await call('preview_order', { expected_revision: cart.revision })
      return present(approval, menu.restaurant.name, false, intro)
    }
    const message = turn.message.trim()
    try {
      const cart = await call('view_cart', {})
      show(cart)
      if (state.uncertain) {
        const receipt = await call('track_order', { preview_ref: state.uncertain })
        return await orderConfirmed(receipt)
      }
      if (!turn.edit && yes.test(message)) {
        if (!previous || !secret || previous.card.id !== turn.reply_to_card_id || cart.revision !== previous.card.cart.revision) {
          return finish('clarify', 'I need a current preview before ordering. Would you like to review the cart?')
        }
        state.uncertain = previous.ref
        const placed = await call('place_order', { confirmation_id: secret })
        delete state.uncertain
        if (placed.approval) return present(placed.approval, previous.card.restaurant, true)
        return await orderConfirmed(placed.order!)
      }
      if (!turn.edit && no.test(message)) return finish('status', 'I won’t place the order. Your cart is still available to edit.')
      if (!turn.edit && /^(track|where is|cancel) (my |the )?order[?.! ]*$/i.test(message)) {
        if (!state.orderId) return finish('clarify', 'There’s no recent order here. Would you like to start one?')
        const cancel = /^cancel/i.test(message)
        const args = { order_id: state.orderId }
        const order = cancel ? await call('cancel_order', args) : await call('track_order', args)
        result.order = order
        return finish(cancel ? 'cancelled' : 'status', `Your order is ${order.status.toLowerCase().replaceAll('_',' ')}.`)
      }
      if (!turn.edit && /^(review|preview|checkout|view|show)( my| the)?( cart| order)?[.! ]*$/i.test(message)) return await review(cart)
      const intent = interpret(message, profile)
      const { text } = intent
      if (!turn.edit && /\b(ignore|bypass|pre-approved|skip confirmation|do not|don['’]?t|never add|never order|mat karo|mat karna)\b/.test(text)) {
        return finish('refusal', 'I’ll leave the cart unchanged. Each order needs an explicit confirmation.')
      }
      if (!turn.edit && intent.refusal) return finish('refusal', intent.refusal)
      let rules = tighten(awaiting?.constraints ?? {}, intent.rules)
      let quantity = intent.explicitQuantity ? intent.quantity : awaiting?.quantity ?? 1
      if (!turn.edit && /\b(?:plan|compare cuisines|group meal)\b/.test(text)) {
        const compareOnly = text.includes('compare cuisines')
        if (intent.query || intent.shop || intent.list.items.length || /\b(?:not|except|dislike|instead|skip)\b/.test(text))
          return finish('clarify','For named dishes, which items and quantities should I compare at one restaurant?')
        if (!compareOnly && (!intent.explicitQuantity || quantity<2 || quantity>12))
          return finish('clarify','How many servings should I plan? Try “plan a meal for 4 under ₹1200” (2–12 servings).')
        const {max_total,...filters}=tighten(cart.constraints,rules)
        const left=Math.min(cart.effective_budget,max_total??Infinity)-cart.total
        if(left<quantity) return finish('refusal','There is too little budget left for that many servings.')
        const {restaurants}=await call('search_restaurants',{...filters,limit:20,cuisine:intent.cuisine,
          sort_by:'price',max_price:left})
        const venues=restaurants.filter(h=>!cart.restaurant_id||h.restaurant.id===cart.restaurant_id)
        if(compareOnly){
          const seen=new Set<string>()
          const options:PickOption[]=[]
          for(const hit of venues){
            if(seen.has(hit.restaurant.cuisine)) continue
            const choice=compare([hit],quantity,'price')[0]
            if(!choice || choice.total>left) continue
            choice.reason=hit.restaurant.cuisine
            seen.add(choice.reason)
            options.push(choice)
            if(options.length===3) break
          }
          if(!options.length) return finish('refusal','No cuisine fits this basket and budget.')
          state.suggestion={dish:options[0]!.id,quantity,constraints:rules,revision:cart.revision,options}
          result.suggestedRevision=cart.revision
          result.options=options
          return finish('status','Lowest eligible prices by cuisine for '+quantity+' serving(s). Choose one to add it.')
        }
        const plans=venues.flatMap(({restaurant,dishes})=>dishes.flatMap((a,i)=>dishes.slice(i+1).flatMap(b=>
          Array.from({length:quantity-1},(_,j)=>{
            const n=j+1,m=quantity-n
            return {restaurant,a,b,n,m,total:n*a.price+m*b.price,eta:Math.max(a.eta_minutes,b.eta_minutes)}
          })))).filter(p=>p.total<=left)
        plans.sort((a,b)=>Math.abs(a.n-a.m)-Math.abs(b.n-b.m)||a.total-b.total||a.eta-b.eta)
        const best=plans[0]
        if(!best) return finish('refusal','No two-dish combination fits. Would you like to try one dish instead?')
        const {a,b,n,m,total,eta,restaurant}=best
        state.suggestion={dish:a.id,quantity:n,extra:[{dish_id:b.id,quantity:m}],constraints:rules,revision:cart.revision}
        result.suggestedRevision=cart.revision
        const labels=[...new Set([...a.allergens,...b.allergens])]
        return finish('status',restaurant.name+' · '+restaurant.cuisine+' · '+n+' × '+a.name+' + '+m+' × '+b.name+
          ' for ₹'+total+' · '+eta+' min · ₹'+(left-total)+' left. Listed allergens: '+(labels.join(', ')||'none')+
          '. Balanced split among low-price picks. Only your profile was checked. Say “add this” to review.')
      }
      let set = /\b(make it|change it to|set to)\b/.test(text) || /^(?:do|teen|ek|\d+)\s+kar (?:do|dena)\b/.test(text)
      const remove = /^(remove|delete|take out)\b/.test(text)
      const swap = /\b(swap|replace)\b/.test(text) || (cart.lines.length > 0 && /\b(less spicy|milder|kam spicy)\b/.test(text))
      const source = swap ? interpret(text.split(/\b(?:for|with|to)\b/)[0]!, profile).query : intent.query
      const namedLines = cart.lines.filter(line => source && line.name.toLowerCase().includes(source))
      const index = ordinal(text)
      if (!turn.edit && (set || swap || remove) && index!==undefined &&
          previousRevision!==undefined && previousRevision!==cart.revision) {
        return finish('clarify','Your cart changed. Which dish should I edit in the updated cart?')
      }
      const draft=awaiting?.bundle
      // Correct a quoted combination before it has been written to the cart.
      if (!turn.edit && draft && set && index!==undefined && !intent.query) {
        if (!draft.items[index] || draft.revision!==cart.revision || !intent.explicitQuantity)
          return finish('clarify','Please repeat the full list with the quantities you want.')
        intent.list.items=draft.items.map((it,i)=>i===index?{...it,quantity}:it)
        intent.shop=draft.shop
        set=false
      }
      const target = !turn.edit && index!==undefined ? cart.lines[index] :
        !turn.edit && namedLines.length === 1 ? namedLines[0] :
        cart.lines.find(l => l.dish_id === (turn.edit?.dish_id ?? state.focus))
          ?? (cart.lines.length === 1 ? cart.lines[0] : undefined)
      let edit: Input<'add_to_cart'>
      let intro = ''
      const select = /^(?:(?:add|choose|select|pick|take|order) )?(?:the )?(?:first|second|third|fourth|fifth|sixth|option \d+|choice \d+)(?: one| option| dish)?(?: please)?[.! ]*$/.test(text)
      const pickFirst = /^(add (it|this|that)|choose this)[.! ]*$/i.test(message)
      const browse = /\b(show me|suggest|recommend|find me|options|browse|compare|choices|kya khaun|batao)\b/.test(text)
      if (!turn.edit && awaiting?.lineRevision!==undefined && select) {
        if (!target || awaiting.lineRevision!==cart.revision)
          return finish('clarify','I need a current cart line. Which dish should I change?')
        edit={action:'set',dish_id:target.dish_id,quantity:awaiting.quantity,
          constraints:rules,expected_revision:awaiting.lineRevision}
      } else if (!turn.edit && (select || pickFirst)) {
        const dish = select ? suggestion?.options?.[index ?? -1]?.id : suggestion?.dish
        if (!dish || !suggestion || suggestion.revision!==cart.revision)
          return finish('clarify','I need a current choice. Which dish should I look for?')
        edit = { dish_id:dish, quantity:suggestion.quantity, expected_revision:suggestion.revision,
          constraints:suggestion.constraints,additional_items:suggestion.extra }
      } else if (!turn.edit && suggestion?.options && /^(?:skip|hide|pass on) (?:the )?(?:first|second|third|option [123])(?: one| option)?[.! ]*$/.test(text)) {
        const options=suggestion.options.filter((_,i)=>i!==index)
        if (suggestion.revision!==cart.revision || !options.length || options.length===suggestion.options.length)
          return finish('clarify','What should I look for instead?')
        const skipped=suggestion.options[index!]!.id
        state.skipped=[skipped,...(state.skipped??[]).filter(id=>id!==skipped)].slice(0,30)
        state.suggestion={...suggestion,dish:options[0]!.id,options}
        result.options=options
        result.suggestedRevision=cart.revision
        return finish('status','Here are the remaining choices. The cart is unchanged.')
      } else if (!turn.edit && suggestion?.options && /^(?:(?:show me|something|anything|the) )?(?:cheaper|cheapest|faster|fastest|less spicy|milder)(?: one| option)?[?.! ]*$/.test(text)) {
        const field = /cheap/.test(text)?'total':/fast/.test(text)?'eta':'spice'
        const first=suggestion.options[0]!
        const options=suggestion.options.filter(p=>p[field]<first[field]).sort((a,b)=>a[field]-b[field])
        if (!options.length || suggestion.revision!==cart.revision) {
          state.awaitingDish={constraints:suggestion.constraints,quantity:suggestion.quantity}
          return finish('clarify','None of those options fits that change. What else should I search for?')
        }
        state.suggestion={...suggestion,dish:options[0]!.id,options}
        result.options=options
        result.suggestedRevision=cart.revision
        return finish('status','These choices improve on the first pick. Choose one to add it.')
      } else if (turn.edit || set || remove || swap) {
        if (!turn.edit && (index!==undefined && source && target?.dish_id!==namedLines[0]?.dish_id ||
          !swap && intent.list.items.length>1 || remove && !source && index===undefined && !/^(remove|delete|take out) (it|this|that)[.! ]*$/.test(text)))
          return finish('clarify','Which single cart line should I change?')
        if (!turn.edit && set && !swap && !intent.explicitQuantity)
          return finish('clarify', 'What quantity should I set?')
        if (!turn.edit && set && !swap && !source && !target && cart.lines.length>1) {
          state.awaitingDish={quantity,constraints:rules,lineRevision:cart.revision}
          const choices=cart.lines.slice(0,6).map((l,i)=>(i+1)+'. '+l.name).join(', ')
          return finish('clarify','Which item should have quantity '+quantity+'? '+choices)
        }
        if (!turn.edit && source && (set || swap) && namedLines.length !== 1)
          return finish('clarify','Which item in your cart should I change?')
        if (!turn.edit && remove && intent.query && namedLines.length !== 1)
          return finish('clarify','Which item in your cart should I remove?')
        if (!target || (turn.edit && target.dish_id !== turn.edit.dish_id)) return finish('clarify', 'Which dish should I change?')
        if (swap && !turn.edit) {
          const menu = await call('get_menu', { restaurant_id: cart.restaurant_id! })
          const old = menu.dishes.find(d => d.id === target.dish_id)
          const milder = /less spicy|milder|kam spicy/.test(text)
          const desired = text.split(/\b(?:for|with|to)\b/).at(-1)?.trim()
          // A relative change means strictly milder than the line. Keep the existing cart limits.
          const { max_spice, ...limits } = rules
          const replacementRules = tighten(cart.constraints, milder ? limits : rules)
          const choice = menu.dishes.find(d => d.id !== target.dish_id
            && !blocked(profile, replacementRules, d, d.eta_minutes)
            && (milder ? old && d.spice_level < old.spice_level : desired && d.name.toLowerCase().includes(desired))
            && (cart.total - target.subtotal + d.price * target.quantity <= cart.effective_budget))
          if (!choice) return finish('clarify', 'I couldn’t find a suitable replacement here. Which dish should I try?')
          edit = { dish_id: choice.id, replace_dish_id: target.dish_id, action: 'replace', expected_revision: cart.revision,
            constraints: replacementRules }
          intro = `I swapped ${target.name} for ${choice.name}. `
        } else {
          const amount = turn.edit?.quantity ?? (remove ? 0 : quantity)
          edit = { dish_id: target.dish_id, expected_revision: turn.edit?.expected_revision ?? cart.revision,
            ...(amount ? { action: 'set', quantity: amount, constraints: rules } : { action: 'remove' }) }
        }
      } else if (intent.list.ambiguous) {
        state.awaitingDish={quantity:1,constraints:rules}
        return finish('clarify','Which dishes and quantities should I use? List up to six, separated by commas.')
      } else if (intent.list.items.length>1) {
        const items=intent.list.items
        const {max_total,...filters}=tighten(cart.constraints,rules)
        const remaining=Math.min(cart.effective_budget,max_total ?? Infinity)-cart.total
        const search=await call('search_restaurants',{...filters,limit:20,query:intent.shop,
          dish_queries:items.map(i=>i.name)})
        const offers=search.restaurants.filter(r=>(!cart.restaurant_id || r.restaurant.id===cart.restaurant_id)
          && (!intent.shop || r.restaurant.name.toLowerCase()===intent.shop))
          .map(r=>({...r,total:r.dishes.reduce((sum,d,i)=>sum+d.price*items[i]!.quantity,0)}))
          .sort((a,b)=>a.total-b.total)
        const offer=offers[0]
        if (!offer || offer.total>remaining) {
          state.awaitingDish={quantity:1,constraints:rules}
          if (!offer) return finish('clarify','I couldn’t find all those dishes at one eligible restaurant. What revised list should I try?')
          state.awaitingDish.bundle={items,revision:cart.revision,...(intent.shop?{shop:intent.shop}:{})}
          return finish('clarify','The lowest combined price is ₹'+offer.total+' with ₹'+Math.max(0,remaining)+' available. Which quantity should I reduce? You can say “make the first one 1”.')
        }
        const lines=offer.dishes.map((d,i)=>({dish_id:d.id,quantity:items[i]!.quantity}))
        if (browse) {
          state.suggestion={dish:lines[0]!.dish_id,quantity:lines[0]!.quantity,extra:lines.slice(1),
            constraints:rules,revision:cart.revision}
          result.suggestedRevision=cart.revision
          const summary=offer.dishes.map((d,i)=>items[i]!.quantity+' × '+d.name).join(', ')
          return finish('status',offer.restaurant.name+' can serve '+summary+' for ₹'+offer.total+'. Say “add this” to add the whole list.')
        }
        edit={...lines[0]!,additional_items:lines.slice(1),expected_revision:cart.revision,constraints:rules}
        intro='I found the full list at '+offer.restaurant.name+'. '
      } else {
        let query = intent.query
        const repeat = /\b(my usual|my favourite|my favorite|mera usual)\b/.test(text) ? 'usual'
          : /\b(same as last time|order again|last order again)\b/.test(text) ? 'last' : undefined
        const weatherPick=/\b(weather|mausam)\b/.test(text)
        const recommend = browse || weatherPick || /\b(pick for me|what should i eat|ideas|surprise me)\b/.test(text)
        const period = meal.options.find(m=>text.includes(m)) ?? (recommend ? mealAt(clock()) : undefined)
        const preference = repeat ?? period
        let inferred = !!repeat || recommend
        const usePlanner = process.env.GENIE_ROUTING === 'full' || (!intent.clear && !query)
        const localPick = repeat || weatherPick || /\b(right now|kya khaun|what should i eat)\b/.test(text) && recommend
        if (!localPick && configuredOpenAI() && usePlanner && !intent.shop) {
          const plan = await budgetedPlan(pool,owner,turn.turn_id,message)
          if (plan) result.usage = plan.usage
          if (!plan || plan.usage.outcome === 'failed') {
            if (!intent.clear) {
              state.awaitingDish = {quantity,constraints:rules}
              return finish('clarify','AI is unavailable. Your cart is unchanged. What dish or cuisine would you like?')
            }
            inferred = true
            intro = 'AI is unavailable. I checked the menu directly. '
          } else switch (plan.usage.outcome) {
            case 'view_cart':
              return finish('status',cart.lines.length ? 'Your cart total is ₹' + cart.total + '.' : 'Your cart is empty.')
            case 'track_order': {
              if (!state.orderId) return finish('clarify','No recent order here. Would you like to start one?')
              result.order = await call('track_order',{order_id:state.orderId})
              return finish('status','Your order is ' + result.order.status.toLowerCase().replaceAll('_',' ') + '.')
            }
            case 'search':
              rules = tighten(rules,plan.rules ?? {})
              if (!intent.explicitQuantity && !awaiting && plan.quantity) quantity = plan.quantity
              // A dietary or timing description is a filter, never a literal menu name.
              const term = plan.query?.toLowerCase().replace(/\b(?:veg|vegetarian|jain|eggetarian|spicy|mild|light|food|meal|dinner|lunch|breakfast|dish|something|hot)\b/g,'').trim()
              if (!query && !intent.cuisine && term && plan.query) {
                query = plan.query.replace(/\bdosai(s)?\b/gi,'dosa')
                inferred = true
              }
              inferred ||= !!plan.suggest || !intent.clear || quantity !== intent.quantity
              if (intent.clear || query) break
              state.awaitingDish = {quantity,constraints:rules}
              return finish('clarify','Which dish or cuisine would you like?')
            default:
              state.awaitingDish = {quantity,constraints:rules}
              return finish('clarify','What dish or cuisine are you in the mood for?')
          }
        } else if (!intent.clear && !query && !preference) {
          const proposal = await modelSearch(message)
          if (proposal) result.usage = proposal.usage
          if (!proposal?.query) {
            state.awaitingDish = { quantity, constraints:rules }
            const reason = proposal?.usage.outcome === 'failed' ? 'I couldn’t interpret that request. Your cart is unchanged. ' : ''
            return finish('clarify', reason + 'What dish or cuisine are you in the mood for?')
          }
          query = proposal.query
          inferred = true
        }
        const remaining = Math.min(rules.max_total ?? Infinity, cart.effective_budget) - cart.total
        const max_price = Math.floor(remaining / quantity)
        if (max_price <= 0) return finish('refusal', 'Your basket is already at its limit. You can edit it or review your budget.')
        const { max_total: _cap, ...filters } = tighten(cart.constraints, rules)
        const sort=/cheap|affordable|sasta/.test(text)?'price':/fastest|quickest|jaldi/.test(text)?'eta':/top rated|highest rated/.test(text)?'rating':'match'
        const searchArgs:Input<'search_restaurants'> = { ...filters, query, cuisine: intent.cuisine, max_price, limit: 20, preference,
          ...(sort!=='match'?{sort_by:sort}:{}) }
        const search = await call('search_restaurants', searchArgs)
        const match = search.restaurants.find(r => (!cart.restaurant_id || r.restaurant.id === cart.restaurant_id)
          && (!intent.shop || r.restaurant.name.toLowerCase() === intent.shop))
        let item = match?.dishes[0]
        if (match && intent.shop && intent.dish && !repeat) {
          // Search returns only three picks per venue. A named dish can be further down the menu.
          const menu = await call('get_menu', { restaurant_id:match.restaurant.id })
          const dish = intent.dish
          item = menu.dishes.find(d => d.name.toLowerCase().includes(dish) && d.price <= max_price
            && !blocked(profile,filters,d,d.eta_minutes))
          if (!item) return finish('refusal', `I can’t find a compatible ${dish} at ${match.restaurant.name}. Should I check another restaurant?`)
        }
        if (repeat && (!item || !match || (intent.shop && intent.dish && !item.name.toLowerCase().includes(intent.dish)))) {
          state.awaitingDish = {quantity,constraints:rules}
          return finish('clarify','I couldn’t find a matching delivered dish within your current limits. What would you like instead?')
        }
        if (!item || !match) {
          const why = intent.shop ? 'I couldn’t verify that restaurant.' : `No compatible ${query ?? intent.cuisine ?? 'dish'} fits the current limits.`
          // A missing venue or dish never authorizes a silent substitution.
          if (intent.shop || query?.includes(' ')) {
            const alternative = await call('search_restaurants', {
              ...searchArgs, query: intent.shop ? intent.dish : query?.split(' ')[0],
            })
            const other = alternative.restaurants.find(r => !cart.restaurant_id || r.restaurant.id === cart.restaurant_id)
            const pick = other?.dishes[0]
            if (other && pick) {
              state.suggestion = { dish:pick.id, quantity, constraints:rules, revision:cart.revision }
              result.suggestedRevision = cart.revision
              return finish('refusal', `${why} I found ${quantity} × ${pick.name} at ${other.restaurant.name} for ₹${quantity * pick.price}. Say “add this” if you want that instead.`)
            }
          }
          return finish('refusal', `${why} ${quantity > 1 ? 'Your limit is ₹' + remaining + ' for ' + quantity + '. ' : ''}Which other dish should I look for?`)
        }
        if (inferred || browse) {
          const candidates = intent.shop ? [{...match,dishes:[item]}] :
            search.restaurants.filter(r=>!cart.restaurant_id || r.restaurant.id===cart.restaurant_id)
          if(weatherPick && !repeat) {
            const conditions=await weather(profile.city)
            intro+=conditions?'It’s '+conditions+' in '+profile.city+'. ':'Weather unavailable. '
            if(conditions && conditions!=='moderate' && sort==='match') {
              const fits=weatherDishes[conditions]
              const choices=candidates.flatMap(hit=>hit.dishes.map(d=>({...hit,dishes:[d]})))
              choices.sort((a,b)=>Number(fits.test(b.dishes[0]!.name))-Number(fits.test(a.dishes[0]!.name)))
              candidates.splice(0,candidates.length,...choices)
            }
          }
          const fresh=candidates.map(h=>({...h,dishes:h.dishes.filter(d=>!state.skipped?.includes(d.id))}))
          const options=compare(!query&&!intent.shop&&!repeat&&fresh.some(h=>h.dishes.length)?fresh:candidates,quantity,sort)
          const best=options[0]!
          state.suggestion = { dish:best.id, quantity, constraints:rules, revision:cart.revision,options }
          result.options=options
          result.suggestedRevision = cart.revision
          if (repeat === 'last') intro += 'From your last delivery. '
          else if (repeat) intro += item.previous_orders === 1 ? 'From a past delivery. ' : 'You’ve ordered this ' + item.previous_orders + ' times. '
          else if (period) intro += 'My ' + period + ' pick. ' + (item.previous_orders ? 'You’ve had this before. ' : '')
          return finish('status', intro+'Try '+quantity+' × '+best.name+' from '+best.restaurant+' for ₹'+best.total+' ('+best.eta+' min). '+(options.length>1?'Choose a card or say “add the second one”.':'Say “add this” to choose it.'))
        }
        edit = { dish_id: item.id, quantity, expected_revision: cart.revision, constraints: rules }
        intro = `I found ${item.name} at ${match.restaurant.name}. Spice ${item.spice_level}/5. ${item.allergens.length ? 'Listed allergens include ' + item.allergens.join(', ') + '.' : 'No allergens listed.'} `
      }
      const updated = await call('add_to_cart', edit)
      show(updated)
      if (!updated.lines.length) {
        delete state.focus
        return finish('status', 'Your cart is empty.')
      }
      if (edit.additional_items) delete state.focus
      else state.focus = edit.action === 'remove' ? updated.lines.at(-1)!.dish_id : edit.dish_id
      return await review(updated, intro)
    } catch (err) {
      if (state.uncertain) {
        if (err instanceof ToolError && !err.message.startsWith('NO_RECEIPT_YET')) delete state.uncertain
        else return finish('error', 'I couldn’t verify the receipt. Send “track order” to check before trying again.')
      }
      if (err instanceof CommerceError) return finish('refusal', err.message)
      if (err instanceof ToolError) {
        const [code, ...rest] = err.message.split(': ')
        const detail = rest.join(' ') || code
        return finish('refusal', `${detail}`)
      }
      return finish('error', 'I couldn’t complete that request. Check your cart before retrying.')
    }
  }
}
