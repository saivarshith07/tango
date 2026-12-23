import { serve } from '@hono/node-server'
import { Accounts } from './accounts.ts'
import { createApp } from './app.ts'
import { readConfig, type Config } from './config.ts'
import { openDatabase } from './database.ts'
import { SqliteGameRepository } from './games.ts'
import { GameService } from './service.ts'

let config: Config
try {
  config = readConfig(process.env)
} catch (error) {
  console.error((error as Error).message)
  process.exit(1)
}

const { port, database, invited } = config
const db = openDatabase(database)
const app = createApp({
  service: new GameService(new SqliteGameRepository(db)),
  accounts: new Accounts({ db, invited }),
})

const server = serve({ fetch: app.fetch, port }, () => console.log(`Tango is on http://localhost:${port}`))

// Hosts stop the app with SIGTERM. Closing the database first leaves its file tidy.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close()
    db.close()
    process.exit(0)
  })
}

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EADDRINUSE') throw error
  console.error(`Port ${port} is taken. Tango is probably already running: close the other one first.`)
  process.exit(1)
})
