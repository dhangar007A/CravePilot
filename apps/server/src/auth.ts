import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import type { Request, Response, Express } from 'express'
import type { Pool } from 'pg'
import { evalProfile, profile, type Profile } from '../../../packages/contracts/src/index.js'
import { digest, transaction, type DB } from '../../../packages/commerce/src/db.js'
import { readUser, revoke } from '../../../packages/commerce/src/cart.js'
import { requireRule } from '../../../packages/commerce/src/policy.js'

const login = z.strictObject({ email: z.email().max(254).toLowerCase(), password: z.string().min(10).max(256) })
const signup = login.extend({ profile })
const ttl = 24 * 60 * 60 * 1000
const cookie = { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict' as const, path: '/api' }

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (err, key) => err ? reject(err) : resolve(key))
  })
}

async function issue(db: DB, owner: string) {
  const token = randomBytes(32).toString('base64url')
  await db.query('INSERT INTO credentials(digest,owner_id,expires_at) VALUES ($1,$2,$3)',
    [digest(token), owner, new Date(Date.now() + ttl)])
  return { token }
}

async function create(db: DB, p: Profile, email?: string, hash?: string) {
  const user = await db.query('INSERT INTO users(email,password_hash) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING id',
    [email, hash])
  requireRule(user.rowCount, 'EMAIL_IN_USE', 'Could not register this email.')
  const owner = user.rows[0].id
  await db.query(`INSERT INTO profiles(owner_id,city,diet,allergens,budget,address,lat,lng)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [owner, p.city, p.diet, p.allergens, p.budget, p.address, p.lat, p.lng])
  await db.query('INSERT INTO carts(owner_id) VALUES ($1)', [owner])
  return issue(db, owner)
}

export async function authenticate(pool: Pool, req: Request, bearerOnly = false) {
  const header = req.get('authorization')
  const raw = header || bearerOnly ? header?.match(/^Bearer ([\w-]{43})$/i)?.[1]
    : req.get('cookie')?.match(/(?:^|;\s*)twiggy_session=([\w-]{43})(?:;|$)/)?.[1]
  requireRule(raw, 'UNAUTHORIZED', 'A valid credential is required.')
  const key = digest(raw)
  const row = await pool.query('SELECT owner_id FROM credentials WHERE digest=$1 AND NOT revoked AND expires_at>now()', [key])
  requireRule(row.rowCount, 'UNAUTHORIZED', 'Invalid or expired credential.')
  return { owner: row.rows[0].owner_id as string, key }
}

function signedIn(res: Response, session: { token: string }) {
  res.cookie('twiggy_session', session.token, { ...cookie, maxAge: ttl }).json({ authenticated: true })
}

export function identity(app: Express, pool: Pool) {
  app.post('/api/guest', async (_req, res) => {
    const session = await transaction(pool, async db => {
      const location = (await db.query("SELECT avg(lat) lat,avg(lng) lng FROM restaurants WHERE city='Bengaluru'")).rows[0]
      requireRule(location.lat !== null, 'NOT_FOUND', 'Seed the catalogue first.')
      return create(db, { city: 'Bengaluru', diet: 'veg', allergens: [], budget: 500, address: 'Bengaluru centre', ...location })
    })
    signedIn(res, session)
  })
  app.get('/api/account', async (req, res) => {
    const { owner } = await authenticate(pool, req)
    const { rows } = await pool.query('SELECT email FROM users WHERE id=$1', [owner])
    res.json({ email: rows[0].email })
  })
  app.post('/api/eval/token', async (req, res) => {
    const p = evalProfile.parse(req.body)
    res.json(await transaction(pool, async db => {
      const point = (await db.query('SELECT avg(lat) lat,avg(lng) lng FROM restaurants WHERE city=$1', [p.city])).rows[0]
      requireRule(point.lat !== null, 'NOT_FOUND', 'Seed the catalogue before creating users.')
      return create(db, { ...p, ...point, address: `${p.city} centre` })
    }))
  })
  app.post('/api/signup', async (req, res) => {
    const data = signup.parse(req.body)
    const salt = randomBytes(16).toString('hex')
    const hash = await derive(data.password, salt)
    signedIn(res, await transaction(pool, db => create(db, data.profile, data.email, salt + ':' + hash.toString('hex'))))
  })
  app.post('/api/login', async (req, res) => {
    const data = login.parse(req.body)
    const user = (await pool.query('SELECT id,password_hash FROM users WHERE email=$1', [data.email])).rows[0]
    const [salt, stored] = (user?.password_hash ?? 'invalid:').split(':')
    const hash = await derive(data.password, salt)
    requireRule(user && timingSafeEqual(hash, Buffer.from(stored, 'hex')), 'UNAUTHORIZED', 'Invalid email or password.')
    signedIn(res, await transaction(pool, db => issue(db, user.id)))
  })
  app.post('/api/logout', async (req, res) => {
    const { key } = await authenticate(pool, req)
    await pool.query('UPDATE credentials SET revoked=true WHERE digest=$1', [key])
    res.clearCookie('twiggy_session', cookie).sendStatus(204)
  })
  app.get('/api/profile', async (req, res) => {
    const { owner } = await authenticate(pool, req)
    const { owner_id: _id, ...p } = await transaction(pool, db => readUser(db, owner))
    res.json(p)
  })
  app.put('/api/profile', async (req, res) => {
    const { owner } = await authenticate(pool, req)
    const p = profile.parse(req.body)
    await transaction(pool, async db => {
      await db.query(`UPDATE profiles SET city=$2,diet=$3,allergens=$4,budget=$5,address=$6,
        lat=$7,lng=$8,revision=revision+1 WHERE owner_id=$1`,
        [owner, p.city, p.diet, p.allergens, p.budget, p.address, p.lat, p.lng])
      await revoke(db, owner)
    })
    res.json(p)
  })
}
