import { randomBytes } from 'node:crypto'
import type { Pool } from 'pg'
import { outputs } from '../../contracts/src/index.js'
import type { GroupRequest, GroupMenu } from '../../contracts/src/group.js'
import { digest, transaction } from './db.js'
import { basket, readUser } from './cart.js'
import { catalogue } from './catalogue.js'
import { blocked, requireRule } from './policy.js'

export function group(pool:Pool, actor:string, request:GroupRequest) {
  return transaction(pool, async db => {
    const expired = 'This invitation is unavailable. Ask the host for a new link.'
    if (request.action === 'status') {
      const row = await db.query(`SELECT c.revision,i.expires_at FROM carts c LEFT JOIN group_invites i
        ON c.owner_id=i.owner_id AND i.expires_at>now() WHERE c.owner_id=$1 FOR SHARE OF c`,[actor])
      const contributions = await db.query(`SELECT (array_agg(alias ORDER BY seq DESC))[1] AS alias,
        count(*)::int AS quantity,sum(price)::int AS total FROM group_servings g
        JOIN dishes d ON d.id=g.dish_id WHERE g.owner_id=$1 GROUP BY g.guest_id ORDER BY min(seq)`,[actor])
      return {expires:row.rows[0]?.expires_at ?? null,revision:row.rows[0].revision,contributions:contributions.rows}
    }
    if (request.action === 'start' || request.action === 'stop') {
      const host = await readUser(db,actor,true)
      if (request.action === 'stop') {
        await db.query('DELETE FROM group_invites WHERE owner_id=$1',[actor])
        return {expires:null}
      }
      const {cart} = await basket(db,host)
      requireRule(cart.restaurant_id && !cart.warnings.length && cart.revision===request.revision,
        'STALE_CART','Refresh and check your cart before inviting friends.')
      const invite = randomBytes(32).toString('base64url')
      const row = await db.query(`INSERT INTO group_invites VALUES ($1,$2,$3,now()+interval '30 minutes')
        ON CONFLICT (owner_id) DO UPDATE SET digest=EXCLUDED.digest,expires_at=EXCLUDED.expires_at
        RETURNING expires_at`,[actor,cart.restaurant_id,digest(invite)])
      return {invite,expires:row.rows[0].expires_at}
    }
    const key = digest(request.invite)
    const owner = (await db.query('SELECT owner_id FROM group_invites WHERE digest=$1',[key])).rows[0]?.owner_id
    requireRule(owner && owner!==actor,'NOT_FOUND',expired)
    // Lock both profiles in a stable order, then recheck the capability after any wait.
    await db.query('SELECT owner_id FROM profiles WHERE owner_id=ANY($1::uuid[]) ORDER BY owner_id FOR UPDATE',[[actor,owner]])
    const host = await readUser(db,owner)
    const friend = await readUser(db,actor)
    const {cart} = await basket(db,host)
    const link = (await db.query(`SELECT expires_at FROM group_invites WHERE owner_id=$1 AND digest=$2
      AND restaurant_id=$3 AND expires_at>clock_timestamp() FOR UPDATE`,[owner,key,cart.restaurant_id])).rows[0]
    requireRule(link && cart.restaurant_id && !cart.warnings.length,'NOT_FOUND',expired)
    const {max_total:_,...filters} = cart.constraints
    const menu = outputs.get_menu.parse(await catalogue(db,host,filters,cart.restaurant_id))
    const spend = await db.query(`SELECT COALESCE(sum(price),0)::int AS total FROM group_servings g
      JOIN dishes d ON d.id=g.dish_id WHERE g.owner_id=$1 AND g.guest_id=$2`, [owner,actor])
    const my_total:number = spend.rows[0].total
    const remaining=Math.max(0,Math.min(friend.budget-my_total,cart.effective_budget-cart.total))
    const dishes = menu.dishes.filter(d=>d.price <= remaining
      && !blocked(friend,{},d,d.eta_minutes))
    if (request.action==='add') {
      requireRule(request.revision===cart.revision,'STALE_CART','The cart changed. Refresh the menu and try again.')
      requireRule(dishes.some(d=>d.id===request.dish_id),'NOT_FOUND','This dish is unavailable for the group.')
      const updated = await basket(db,host,{edit:{dish_id:request.dish_id,quantity:1,expected_revision:request.revision}})
      await db.query('INSERT INTO group_servings(owner_id,guest_id,alias,dish_id) VALUES ($1,$2,$3,$4)',
        [owner,actor,request.alias ?? 'Guest',request.dish_id])
      return {revision:updated.cart.revision}
    }
    return {
      restaurant:menu.restaurant.name,revision:cart.revision,expires:link.expires_at.toISOString(),
      count:cart.lines.reduce((sum,l)=>sum+l.quantity,0),my_total,remaining,
      dishes:dishes.map(({id,name,price,allergens,veg_type,spice_level})=>({id,name,price,allergens,veg_type,spice_level})),
    } satisfies GroupMenu
  })
}
