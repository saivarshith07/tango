import { createServer } from 'node:http'
import { openLocal } from './localDatabase.ts'
import { callRpc } from './rpc.ts'

/**
 * Stands in for Supabase on your own computer: the website calls
 * /rest/v1/rpc/<function> here exactly as it does online.
 */
const port = Number(process.env.PORT ?? 8787)
const db = await openLocal(process.env.TANGO_DB ?? './data/local-db')

// Online, the admin is a row in tango.settings. Here it comes from TANGO_ADMIN_EMAIL; without it anyone may sign in.
const admin = process.env.TANGO_ADMIN_EMAIL?.trim().toLowerCase()
await db.query('DELETE FROM tango.settings')
if (admin) await db.query('INSERT INTO tango.settings (admin_email) VALUES ($1)', [admin])
// Phone numbers saved by the old Node server can't be checked any more. Those players set theirs again.
await db.query(`UPDATE tango.players SET phone_hash = NULL WHERE phone_hash NOT LIKE '$2%'`)

const server = createServer(async (request, response) => {
  const name = /^\/rest\/v1\/rpc\/(\w+)$/.exec(request.url ?? '')?.[1]
  const send = (status: number, body: unknown) => {
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body ?? null))
  }
  if (request.method !== 'POST' || !name) return send(404, { message: 'Not found.' })
  try {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    const args = JSON.parse(Buffer.concat(chunks).toString() || '{}') as Record<string, unknown>
    const answer = await callRpc(db, name, args)
    send(answer.status, answer.body)
  } catch {
    send(400, { message: 'That request is not valid.' })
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
