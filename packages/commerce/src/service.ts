import type { Pool } from 'pg'
import { inputs, outputs, type Tool } from '../../contracts/src/index.js'
import { transaction } from './db.js'
import { readUser, basket } from './cart.js'
import { catalogue } from './catalogue.js'
import { place, preview, receipt, type Clock, type GenieContext } from './orders.js'

export function commerce(pool: Pool, clock: Clock = Date.now) {
  return (owner: string, tool: Tool, args: unknown, ctx?: GenieContext) => transaction(pool, async db => {
    const user = await readUser(db, owner, tool !== 'get_menu' && tool !== 'search_restaurants')
    async function execute() {
      switch (tool) {
        case 'search_restaurants': return catalogue(db, user, inputs[tool].parse(args), undefined, clock)
        case 'get_menu': {
          const { restaurant_id, ...filters } = inputs[tool].parse(args)
          return catalogue(db, user, filters, restaurant_id)
        }
        case 'view_cart':
          inputs[tool].parse(args)
          return (await basket(db, user)).cart
        case 'add_to_cart': return (await basket(db, user, { edit: inputs[tool].parse(args) })).cart
        case 'preview_order': return preview(db, user, inputs[tool].parse(args), clock, ctx)
        case 'place_order': return place(db, user, inputs[tool].parse(args), clock, ctx)
        case 'track_order': return receipt(db, owner, inputs[tool].parse(args), clock)
        case 'cancel_order': return receipt(db, owner, inputs[tool].parse(args), clock, true)
      }
    }
    // An invalid response must roll back the corresponding write.
    return outputs[tool].parse(await execute())
  })
}
export type Commerce = ReturnType<typeof commerce>
