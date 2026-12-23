import pg, { type Pool, type PoolClient } from 'pg'
import { readFile, readdir } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { dish, seedRestaurant } from '../../contracts/src/index.js'

export type DB = PoolClient
export const digest = (text: string) => createHash('sha256').update(text).digest('hex')
export function connect(url = process.env.DATABASE_URL) {
  if (!url) throw new Error('Database URL required. See .env.example')
  return new pg.Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 5000 })
}

export async function transaction<T>(pool: Pool, run: (db: DB) => Promise<T>): Promise<T> {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const result = await run(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  } finally {
    db.release()
  }
}

export async function migrate(pool: Pool) {
  const dir = 'packages/commerce/migrations'
  const files = (await readdir(dir)).filter(f => /^\d+_.*\.sql$/.test(f)).sort()
  return transaction(pool, async db => {
    await db.query('SELECT pg_advisory_xact_lock(703112)')
    await db.query('CREATE TABLE IF NOT EXISTS migrations (file text PRIMARY KEY, checksum text NOT NULL)')
    const applied: string[] = []
    for (const file of files) {
      const sql = (await readFile(`${dir}/${file}`, 'utf8')).replaceAll('\r\n', '\n')
      const previous = await db.query('SELECT checksum FROM migrations WHERE file=$1', [file])
      if (previous.rowCount) {
        if (previous.rows[0].checksum !== digest(sql)) throw new Error(`Applied migration changed: ${file}`)
        continue
      }
      await db.query(sql)
      await db.query('INSERT INTO migrations VALUES ($1,$2)', [file, digest(sql)])
      applied.push(file)
    }
    return applied
  })
}

export async function readCatalogue(dir = 'data/twiggy_genie_v1') {
  const load = async (name: string) => JSON.parse(await readFile(`${dir}/${name}.json`, 'utf8'))
  const restaurants = z.array(seedRestaurant).length(120).parse(await load('restaurants'))
  const dishes = z.array(dish).length(3000).parse(await load('dishes'))
  for (const rows of [restaurants, dishes]) {
    const ids = new Set(rows.map(r => r.id))
    if (ids.size !== rows.length || rows.some(r => +r.id.slice(1) < 1 || +r.id.slice(1) > rows.length)) {
      throw new Error('Duplicate or missing catalogue IDs')
    }
  }
  const counts = new Map<string, number>()
  for (const d of dishes) counts.set(d.restaurant_id, (counts.get(d.restaurant_id) ?? 0) + 1)
  if (restaurants.some(r => counts.get(r.id) !== 25)) throw new Error('Expected 25 dishes per restaurant')
  return { restaurants, dishes }
}

export async function seed(pool: Pool, dir?: string) {
  const data = await readCatalogue(dir)
  return transaction(pool, async db => {
    await db.query('SELECT pg_advisory_xact_lock(703112)')
    for (const table of ['restaurants', 'dishes'] as const) {
      // Identifiers come solely from the static schema. The entire dataset is one bound parameter.
      const fields = Object.keys(table === 'restaurants' ? seedRestaurant.shape : dish.shape)
      const updates = fields.filter(k => k !== 'id').map(k => `${k}=EXCLUDED.${k}`)
      await db.query(`INSERT INTO ${table}
        SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb) ORDER BY id
        ON CONFLICT(id) DO UPDATE SET ${updates.join(',')}
        WHERE ${table} IS DISTINCT FROM EXCLUDED`, [JSON.stringify(data[table])])
    }
    return (await db.query(`SELECT (SELECT count(*)::int FROM restaurants) restaurants,
      (SELECT count(*)::int FROM dishes) dishes, (SELECT count(*)::int FROM restaurants WHERE NOT is_open) closed`)).rows[0]
  })
}
