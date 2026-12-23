import { getRequestListener } from '@hono/node-server'
import { Accounts } from './accounts.ts'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'
import { openPostgres } from './database.ts'
import { PostgresGameRepository } from './games.ts'
import { GameService } from './service.ts'

/** The API as a Vercel function. The tables are made during the build, so starting stays quick. */
const { database, invited } = readConfig({ ...process.env, NODE_ENV: 'production' })
if (!('url' in database)) throw new Error('Set DATABASE_URL.')

const db = openPostgres(database.url, database.ca)
const app = createApp({
  service: new GameService(new PostgresGameRepository(db)),
  accounts: new Accounts({ db, invited }),
})

export default getRequestListener(app.fetch)
