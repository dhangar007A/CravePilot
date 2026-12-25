import { z } from 'zod'
import { dishId, outputs, type Cart, type Tool } from './index.js'

export const turn = z.strictObject({
  turn_id: z.uuid(), message: z.string().trim().min(1).max(1000),
  reply_to_card_id: z.uuid().optional(),
  edit: z.strictObject({
    dish_id: dishId, quantity: z.int().min(0).max(1000), expected_revision: z.int().nonnegative(),
  }).optional(),
})
export type Turn = z.infer<typeof turn>
export type Order = z.infer<typeof outputs.track_order>
export type Card = {
  id: string, expires: string, destination: string, restaurant: string,
  cart: Cart, extra: boolean,
}
export type Trace = { name: Tool, ms: number, detail: string }
export type PickOption = {
  id:string, name:string, restaurant:string, reason:string, quantity:number, total:number,
  eta:number, rating:number, spice:number, allergens:string[], diet:string,
}
export type Reply = {
  text: string, kind: 'clarify' | 'preview' | 'refusal' | 'status' | 'placed' | 'cancelled' | 'error',
  calls: Trace[], cart?: Cart, card?: Card, order?: Order,
  suggestedRevision?: number, options?:PickOption[],
  usage?: { model: string, input: number | null, output: number | null, local: boolean, provider?: 'openai',
    outcome: 'search' | 'abstained' | 'failed' | 'view_cart' | 'track_order' },
}
export type Message = { message: string, result: Reply }
export type ChatEvent =
  | { type: 'tool', name: Tool }
  | { type: 'trace', call: Trace }
  | { type: 'delta', text: string }
  | { type: 'cart', cart: Cart }
  | { type: 'done', result: Reply }
