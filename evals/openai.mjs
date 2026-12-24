// Explicit paid evaluation only. Bind to an ephemeral loopback port and close after the run.
import { once } from 'node:events'
import { createApp } from '../dist/apps/server/src/app.js'
import { configuredOpenAI } from '../dist/apps/server/src/genie/openai.js'
import { connect } from '../dist/packages/commerce/src/db.js'

if (!configuredOpenAI() || process.env.GENIE_MODEL !== 'gpt-4.1-mini' || process.env.ALLOW_PAID_EVAL !== 'yes')
  throw new Error('Requires the official GPT-4.1 mini configuration and ALLOW_PAID_EVAL=yes')
process.env.GENIE_MAX_CALLS = '35'
process.env.GENIE_ROUTING = 'full'
const pool = connect()
const server = createApp(pool).listen(0,'127.0.0.1')
try {
  await once(server,'listening')
  process.env.EVAL_URL = 'http://127.0.0.1:' + server.address().port
  await import('./run.mjs')
} finally {
  server.close()
  await pool.end()
}
