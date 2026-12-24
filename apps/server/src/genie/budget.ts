import type { Pool } from 'pg'
import { transaction } from '../../../../packages/commerce/src/db.js'
import { planOpenAI } from './openai.js'

// At standard GPT-4.1 mini prices this covers 6,780 input and 180 output tokens.
// The adapter limits the entire JSON request to 4,600 bytes and disables retries.
const reserve = 3000
function limit(value:string | undefined, fallback:number) {
  if (value === undefined) return fallback
  return /^\d{1,7}$/.test(value) ? Number(value) : 0
}

export async function budgetedPlan(pool:Pool, owner:string, turn:string, message:string, transport:typeof fetch = fetch) {
  const production = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true'
  const daily = Math.min(10,limit(process.env.GENIE_DAILY_CENTS,production ? 0 : 10))*10000
  const total = Math.min(50,limit(process.env.GENIE_TOTAL_CENTS,production ? 0 : 50))*10000
  const perUser = limit(process.env.GENIE_USER_DAILY_CALLS,10)
  if (process.env.GENIE_MODEL !== 'gpt-4.1-mini' || Math.min(daily,total)<reserve || !perUser) return null

  let reserved = false
  const plan = await planOpenAI(message,async (url,request) => {
    reserved = await transaction(pool,async db => {
      // Serialize budget admission across API instances, never across the network call.
      await db.query('SELECT pg_advisory_xact_lock(703113)')
      const result = await db.query(`
        WITH today AS (SELECT (clock_timestamp() AT TIME ZONE 'Asia/Kolkata')::date AS day)
        INSERT INTO ai_usage(owner_id,turn_id,day_ist,micro_usd)
        SELECT $1::uuid,$2,day,$3 FROM today
        WHERE (SELECT count(*) FROM ai_usage WHERE owner_id=$1 AND day_ist=day) < $4
          AND (SELECT coalesce(sum(micro_usd),0) FROM ai_usage WHERE day_ist=day) <= $5
          AND (SELECT coalesce(sum(micro_usd),0) FROM ai_usage) <= $6
        ON CONFLICT DO NOTHING`,[owner,turn,reserve,perUser,daily-reserve,total-reserve])
      return result.rowCount === 1
    })
    if (!reserved) throw new Error('AI budget unavailable')
    return transport(url,request)
  })
  if (!reserved) return null
  const {input,output} = plan.usage
  if (input !== null && output !== null && input > 0) {
    // Round up to microdollars. Leave the full reservation in place on missing usage or interruption.
    const cost = Math.ceil((input*2+output*8)/5)
    await pool.query('UPDATE ai_usage SET micro_usd=$3,settled=true WHERE owner_id=$1 AND turn_id=$2',
      [owner,turn,cost]).catch(()=>console.warn('AI accounting retained reservation'))
  }
  return plan
}
