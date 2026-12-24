import { z } from 'zod'
import { dishId, type Dish } from './index.js'

const invite = z.string().regex(/^[\w-]{43}$/)
export const groupRequest = z.discriminatedUnion('action',[
  z.strictObject({action:z.literal('start'), revision:z.int().nonnegative()}),
  z.strictObject({action:z.literal('stop')}),
  z.strictObject({action:z.literal('status')}),
  z.strictObject({action:z.literal('menu'),invite}),
  z.strictObject({action:z.literal('add'),invite,dish_id:dishId,revision:z.int().nonnegative()}),
])
export type GroupRequest = z.infer<typeof groupRequest>
export type GroupMenu = {
  restaurant:string, revision:number, expires:string, count:number,
  dishes:Pick<Dish,'id'|'name'|'price'|'allergens'|'veg_type'|'spice_level'>[]
}
