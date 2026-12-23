import { createServer } from 'node:http'
import { LocalAuth, claimsOf } from './localAuth.ts'
import { openLocal } from './localDatabase.ts'
import { callRpc, type Answer } from './rpc.ts'

/**
 * Stands in for Supabase on your own computer: the website signs in at /auth/v1 and calls
 * /rest/v1/rpc/<function> here exactly as it does online.
 */
const port = Number(process.env.PORT ?? 8787)
const db = await openLocal(process.env.TANGO_DB ?? './data/local-db')

// Online, the admin is a row in tango.settings. Here it comes from TANGO_ADMIN_EMAIL; without it anyone may sign in.
const admin = process.env.TANGO_ADMIN_EMAIL?.trim().toLowerCase()
await db.query('DELETE FROM tango.settings')
if (admin) await db.query('INSERT INTO tango.settings (admin_email) VALUES ($1)', [admin])
// Codes are shown in this terminal, where online they are emailed. TANGO_LOCAL_CODE fixes one code for every sign-in.
const auth = new LocalAuth(db, process.env.TANGO_LOCAL_CODE)

const server = createServer(async (request, response) => {
  const send = ({ status, body }: Answer) => {
    response.writeHead(status, { 'content-type': 'application/json' }).end(status === 204 ? undefined : JSON.stringify(body ?? null))
  }
  const path = (request.url ?? '').split('?')[0]
  const bearer = /^Bearer (\S+)$/.exec(request.headers.authorization ?? '')?.[1]
  try {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}') as Record<string, unknown>
    if (path.startsWith('/auth/v1/')) return send(await auth.handle(request.method ?? '', path, body, bearer))
    const name = /^\/rest\/v1\/rpc\/(\w+)$/.exec(path)?.[1]
    if (request.method !== 'POST' || !name) return send({ status: 404, body: { message: 'Not found.' } })
    send(await callRpc(db, name, body, claimsOf(bearer)))
  } catch {
    send({ status: 400, body: { message: 'That request is not valid.' } })
  }
})

server.listen(port, () => console.log(`Tango's local backend is on http://localhost:${port}`))

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    server.close()
    await db.close()
    process.exit(0)
  })
}

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code !== 'EADDRINUSE') throw error
  console.error(`Port ${port} is taken. Tango is probably already running: close the other one first.`)
  process.exit(1)
})
