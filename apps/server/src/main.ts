import { connect } from '../../../packages/commerce/src/db.js'
import { tick } from '../../../packages/commerce/src/orders.js'
import { createApp } from './app.js'

const pool = connect()
const port = Number(process.env.PORT ?? 3000)
const host = process.env.HOST ?? '127.0.0.1'
await tick(pool)
const server = createApp(pool).listen(port, host, () => console.log(`Twiggy listening on ${host}:${port}`))
const timer = setInterval(() => void tick(pool).catch(() => console.error('Order simulator tick failed')), 1000)
function shutdown() {
  clearInterval(timer)
  server.close(() => void pool.end())
}
process.once('SIGINT', shutdown)
process.once('SIGTERM', shutdown)
