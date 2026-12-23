import { serve } from '@hono/node-server'
import { Accounts } from './accounts.ts'
import { createApp } from './app.ts'
import { readConfig, type Config } from './config.ts'
import { openDatabase } from './database.ts'
import { SqliteGameRepository } from './games.ts'
import { ConsoleMailer, SmtpMailer } from './mailer.ts'
import { GameService } from './service.ts'

let config: Config
try {
  config = readConfig(process.env)
} catch (error) {
  console.error((error as Error).message)
  process.exit(1)
}

const { production, port, database, invited, smtp } = config
const db = openDatabase(database)
const app = createApp({
  service: new GameService(new SqliteGameRepository(db)),
  accounts: new Accounts({ db, invited, mailer: smtp ? new SmtpMailer(smtp.url, smtp.from) : new ConsoleMailer() }),
  secureCookies: production,
})

const server = serve({ fetch: app.fetch, port }, () => console.log(`Tango is on http://localhost:${port}`))

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EADDRINUSE') throw error
  console.error(`Port ${port} is taken. Tango is probably already running: close the other one first.`)
  process.exit(1)
})
