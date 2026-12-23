import { connect, migrate, seed } from '../packages/commerce/src/db.js'

const pool = connect()
try {
  switch (process.argv[2]) {
    case 'migrate': console.log('Applied migrations', await migrate(pool)); break
    case 'seed': console.log('Catalogue', await seed(pool)); break
    default: throw new Error('Expected migrate or seed')
  }
} finally {
  await pool.end()
}
