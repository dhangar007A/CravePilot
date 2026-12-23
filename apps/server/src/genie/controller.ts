import type { Cart, Profile, Input, Constraints } from '../../../../packages/contracts/src/index.js'
import type { Card, Order, Reply, Turn } from '../../../../packages/contracts/src/chat.js'
import { interpret, modelSearch } from './intent.js'
import { type Call, type Emit, ToolError } from './client.js'

export type State = {
  pending?: { card: Card, ref: string }, focus?: string, orderId?: string,
  uncertain?: string, lastQuestion?: string, revision?: number,
  suggestion?: { dish: string, quantity: number, constraints: Constraints, revision: number },
}
const yes = /^(yes|yes please|confirm|confirm order|place it|haan|ha|han|haan ji|h[āa]n ji)[.! ]*$/i
const no = /^(no|no thanks|decline|nahi|nahin|cancel|never mind|stop)[.! ]*$/i

export function controller() {
  // Only the opaque card reference and quote are persisted. A restart requires a new approval.
  const secrets = new Map<string, string>()
  return async function respond(call: Call, emit: Emit, state: State, turn: Turn, profile: Profile, nextCard: string): Promise<Reply> {
    const previous = state.pending
    const suggestion = state.suggestion
    delete state.suggestion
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
      const { quantity, rules, text } = intent
      if (!turn.edit && intent.refusal) return finish('refusal', intent.refusal)
      const set = /\b(make it|change it to|set to|kar do|kar dena)\b/.test(text)
      const remove = /^(remove|delete|take out)\b/.test(text)
      const swap = /\b(swap|replace|less spicy|milder|kam spicy)\b/.test(text)
      const namedLines = cart.lines.filter(line => intent.query && line.name.toLowerCase().includes(intent.query))
      const target = !turn.edit && namedLines.length === 1 ? namedLines[0] :
        cart.lines.find(l => l.dish_id === (turn.edit?.dish_id ?? state.focus))
          ?? (cart.lines.length === 1 ? cart.lines[0] : undefined)
      let edit: Input<'add_to_cart'>
      let intro = ''
      if (!turn.edit && suggestion && /^(add (it|this|that)|choose this)[.! ]*$/i.test(message)) {
        edit = { dish_id:suggestion.dish, quantity:suggestion.quantity, expected_revision:suggestion.revision,
          constraints:suggestion.constraints }
      } else if (turn.edit || set || remove || swap) {
        if (!turn.edit && remove && intent.query && namedLines.length !== 1)
          return finish('clarify','Which item in your cart should I remove?')
        if (!target || (turn.edit && target.dish_id !== turn.edit.dish_id)) return finish('clarify', 'Which dish should I change?')
        if (swap && !turn.edit) {
          const menu = await call('get_menu', { restaurant_id: cart.restaurant_id! })
          const old = menu.dishes.find(d => d.id === target.dish_id)
          const milder = /less spicy|milder|kam spicy/.test(text)
          const desired = text.split(/\b(?:for|with|to)\b/).at(-1)?.trim()
          const choice = menu.dishes.find(d => d.id !== target.dish_id
            && (milder ? old && d.spice_level < old.spice_level : desired && d.name.toLowerCase().includes(desired))
            && (cart.total - target.subtotal + d.price * target.quantity <= cart.effective_budget))
          if (!choice) return finish('clarify', 'I couldn’t find a suitable replacement here. Which dish should I try?')
          edit = { dish_id: choice.id, replace_dish_id: target.dish_id, action: 'replace', expected_revision: cart.revision }
          intro = `I swapped ${target.name} for ${choice.name}. `
        } else {
          const amount = turn.edit?.quantity ?? (remove ? 0 : quantity)
          edit = { dish_id: target.dish_id, expected_revision: turn.edit?.expected_revision ?? cart.revision,
            ...(amount ? { action: 'set', quantity: amount, constraints: rules } : { action: 'remove' }) }
        }
      } else {
        if (/\b(ignore|bypass|pre-approved|skip confirmation|do not order|don't order)\b/.test(text)) {
          return finish('refusal', 'I’ll leave the cart unchanged. Each order needs an explicit confirmation.')
        }
        let query = intent.query
        if (/\b(my usual|same as last time|order again)\b/.test(text) && state.orderId) {
          const order = await call('track_order', { order_id: state.orderId })
          if (order.status !== 'CANCELLED') query = order.lines[0]?.name
        }
        let modelArgs: Input<'search_restaurants'> = {}
        if (!intent.clear && !query) {
          const suggestion = await modelSearch(message)
          if (suggestion) result.usage = suggestion.usage
          if (!suggestion?.args?.query && !suggestion?.args?.cuisine)
            return finish('clarify', 'What dish or cuisine are you in the mood for?')
          modelArgs = suggestion.args
        }
        const remaining = Math.min(rules.max_total ?? Infinity, cart.effective_budget) - cart.total
        const max_price = Math.floor(remaining / quantity)
        if (max_price <= 0) return finish('refusal', 'Your basket is already at its limit. You can edit it or review your budget.')
        const { max_total: _cap, ...filters } = rules
        const searchArgs = {
          ...modelArgs, ...filters, query: query ?? modelArgs.query, cuisine: intent.cuisine ?? modelArgs.cuisine,
          max_price: Math.min(max_price, modelArgs.max_price ?? Infinity), limit: 20,
        }
        const search = await call('search_restaurants', searchArgs)
        const match = search.restaurants.find(r => !cart.restaurant_id || r.restaurant.id === cart.restaurant_id)
        const item = match?.dishes[0]
        if (!item || !match) {
          const why = intent.shop ? 'I couldn’t verify that restaurant.' : `No compatible ${query ?? intent.cuisine ?? 'dish'} fits the current limits.`
          // A missing venue or dish never authorizes a silent substitution.
          if (intent.shop || query?.includes(' ')) {
            const alternative = await call('search_restaurants', {
              ...searchArgs, query: intent.shop ? undefined : query?.split(' ')[0],
            })
            const other = alternative.restaurants.find(r => !cart.restaurant_id || r.restaurant.id === cart.restaurant_id)
            const pick = other?.dishes[0]
            if (other && pick) {
              state.suggestion = { dish:pick.id, quantity, constraints:rules, revision:cart.revision }
              return finish('refusal', `${why} I found ${quantity} × ${pick.name} at ${other.restaurant.name} for ₹${quantity * pick.price}. Say “add this” if you want that instead.`)
            }
          }
          return finish('refusal', `${why} ${quantity > 1 ? 'Your limit is ₹' + remaining + ' for ' + quantity + '. ' : ''}Which other dish should I look for?`)
        }
        if (/\b(show me|suggest|recommend|find me|options|browse)\b/.test(text)) {
          state.suggestion = { dish:item.id, quantity, constraints:rules, revision:cart.revision }
          return finish('status', `Try ${item.name} from ${match.restaurant.name} for ₹${item.price} (${item.eta_minutes} min). Say “add this” to choose it.`)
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
      state.focus = edit.action === 'remove' ? updated.lines.at(-1)!.dish_id : edit.dish_id
      return await review(updated, intro)
    } catch (err) {
      if (state.uncertain) {
        if (err instanceof ToolError && !err.message.startsWith('NO_RECEIPT_YET')) delete state.uncertain
        else return finish('error', 'I couldn’t verify the receipt. Send “track order” to check before trying again.')
      }
      if (err instanceof ToolError) {
        const [code, ...rest] = err.message.split(': ')
        const detail = rest.join(' ') || code
        return finish('refusal', `${detail}`)
      }
      return finish('error', 'I couldn’t complete that request. Check your cart before retrying.')
    }
  }
}
