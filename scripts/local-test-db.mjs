import pg from 'pg'

const url = new URL(process.env.DATABASE_URL)
if (url.hostname !== '127.0.0.1' || url.port !== '55432' || url.pathname !== '/postgres') {
  throw new Error('Expected the project-local PostgreSQL server')
}
const client = new pg.Client({ connectionString: url.href })
await client.connect()
try {
  const result = await client.query("SELECT 1 FROM pg_database WHERE datname='cravepilot_test'")
  if (!result.rowCount) await client.query('CREATE DATABASE cravepilot_test')
} finally {
  await client.end()
}
