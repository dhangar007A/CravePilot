import { connect } from '../../../packages/commerce/src/db.js'
import { tick } from '../../../packages/commerce/src/orders.js'
import { createApp } from './app.js'

const pool = connect()
const port = Number(process.env.PORT ?? 3000)
const host = process.env.HOST ?? '127.0.0.1'
if(!Number.isInteger(port)||port<1||port>65535) throw Error('Invalid PORT')
if(process.env.APP_ORIGIN && new URL(process.env.APP_ORIGIN).origin!==process.env.APP_ORIGIN)
  throw Error('APP_ORIGIN must be an exact origin')
await tick(pool)
const server = createApp(pool).listen(port, host, () => console.log(`Twiggy listening on ${host}:${port}`))
const timer = setInterval(() => void tick(pool).catch(() => console.error('Order simulator tick failed')), 1000)
function shutdown() {
  clearInterval(timer)
  // Long-lived EventSource clients can reconnect using their cursor.
  const deadline=setTimeout(()=>server.closeAllConnections(),10000)
  deadline.unref()
  server.close(()=>{clearTimeout(deadline);void pool.end()})
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
