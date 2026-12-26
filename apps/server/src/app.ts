import express, { type ErrorRequestHandler } from 'express'
import { randomUUID } from 'node:crypto'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import type { Pool } from 'pg'
import { authenticate, identity } from './auth.js'
import { group } from '../../../packages/commerce/src/groups.js'
import { groupRequest } from '../../../packages/contracts/src/group.js'
import { genie } from './genie/routes.js'
import { handleMcp } from './mcp/adapter.js'
import { commerce } from '../../../packages/commerce/src/service.js'
import { CommerceError } from '../../../packages/commerce/src/policy.js'
import { inputs, type Tool } from '../../../packages/contracts/src/index.js'

export function createApp(pool: Pool, clock = Date.now) {
  const app = express()
  const run = commerce(pool, clock)
  app.disable('x-powered-by')
  if (process.env.RENDER === 'true') app.set('trust proxy', 1)
  app.use((req, res, next) => {
    const id=randomUUID()
    res.set('X-Request-ID',id)
    if(process.env.LOG_REQUESTS==='1' && (req.path.startsWith('/api/') || req.path==='/mcp')) {
      const start=performance.now()
      res.once('finish',()=>console.info(JSON.stringify({id,route:req.route?.path ?? 'unmatched',
        method:req.method,status:res.statusCode,ms:Math.round(performance.now()-start)})))
    }
    res.set('Cache-Control', 'no-store')
    const origin = req.get('origin')
    const allowed = process.env.APP_ORIGIN ?? process.env.RENDER_EXTERNAL_URL ?? `http://${req.get('host')}`
    if (origin && origin !== allowed) return res.sendStatus(403)
    return next()
  })
  app.use(express.json({ limit: '64kb' }))
  app.use(['/api/signup', '/api/login'], rateLimit({
    windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false,
  }))
  app.use(['/api/eval/token','/api/guest'], rateLimit({
    windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false,
  }))
  app.get('/health', async (_req, res) => {
    const check = await pool.query('SELECT (SELECT count(*) FROM restaurants)=120 AND (SELECT count(*) FROM dishes)=3000 AS ready')
    const ready = check.rows[0].ready
    res.status(ready ? 200 : 503).json({ ready })
  })
  identity(app, pool)
  app.post('/api/group',rateLimit({windowMs:60000,limit:120}),async (req,res)=>{
    const {owner} = await authenticate(pool,req)
    res.json(await group(pool,owner,groupRequest.parse(req.body)))
  })
  const bridge = genie(app, pool, clock)
  app.all('/mcp', async (req, res) => {
    const internal = bridge.resolve(req.get('authorization'))
    if (internal) {
      await handleMcp(req, res, internal.owner, (owner, name, args) => run(owner, name, args, internal.ctx))
      return
    }
    const { owner } = await authenticate(pool, req, true)
    await handleMcp(req, res, owner, run)
  })
  for (const name of Object.keys(inputs) as Tool[]) {
    app.post('/api/commerce/' + name, async (req, res) => {
      const { owner } = await authenticate(pool, req)
      res.json(await run(owner, name, req.body))
    })
  }
  const handleError: ErrorRequestHandler = (err, _req, res, next) => {
    if (res.headersSent) return next(err)
    if (err instanceof CommerceError) {
      const status = err.code === 'UNAUTHORIZED' ? 401 : err.code === 'NOT_FOUND' ? 404 : 409
      if (status === 401) res.set('WWW-Authenticate', 'Bearer')
      return res.status(status).json({ code: err.code, message: err.message })
    }
    if (err instanceof z.ZodError || err?.type === 'entity.parse.failed' || err?.type === 'entity.too.large') {
      return res.status(err?.status === 413 ? 413 : 400).json({ code: 'INVALID_INPUT', message: 'Check request fields and values.' })
    }
    console.error('Request failed', err?.code ?? err?.name)
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Unable to process request.' })
  }
  app.use(express.static('apps/web/dist',{setHeaders(res,file){
    if(/[\\/]assets[\\/][\w.-]+-[\w-]{8,}\.(js|css|woff2)$/.test(file))
      res.setHeader('Cache-Control','public, max-age=31536000, immutable')
  }}))
  app.use(handleError)
  return app
}
