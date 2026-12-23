import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type Context, type Next } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { secureHeaders } from 'hono/secure-headers'
import type { Board } from '@tango/shared/types'
import type { Accounts, SignedIn } from './accounts.ts'
import { RequestError } from './errors.ts'
import type { GameService, SaveInput } from './service.ts'

/** About 23 days, and the most the database's integers can take. */
const MAX_ELAPSED_MS = 2_000_000_000

/** The login token is readable by scripts, so only this site's own scripts may run. */
export const CONTENT_SECURITY_POLICY = "default-src 'self'; frame-ancestors 'none'"

type Env = { Variables: { player: SignedIn } }
type Options = { service: GameService; accounts: Accounts }

export function createApp({ service, accounts }: Options) {
  const app = new Hono<Env>()

  app.onError((error, c) => {
    if (error instanceof RequestError) return c.json({ error: error.message }, error.status)
    console.error(error)
    return c.json({ error: 'Something went wrong.' }, 500)
  })

  app.use(compress())
  app.use(secureHeaders())
  app.use(async (c, next) => {
    await next()
    c.header('Content-Security-Policy', CONTENT_SECURITY_POLICY)
  })
  app.use('/api/*', bodyLimit({ maxSize: 4096 }))

  app.get('/api/health', (c) => c.json({ ok: true }))

  app.get('/api/session', async (c) => {
    const player = await accounts.playerFor(tokenOf(c))
    return c.json({ player: player && { email: player.email, name: player.name, admin: accounts.isAdmin(player.email) } })
  })

  app.post('/api/login/check', async (c) => c.json(await accounts.lookUp((await textFields(c)).email)))

  app.post('/api/login', async (c) => {
    const { email, phone, name, start } = await textFields(c)
    const setup = name || start ? { name, start } : undefined
    return c.json({ token: await accounts.signIn(email, phone, setup) })
  })

  app.post('/api/logout', async (c) => {
    await accounts.signOut(tokenOf(c))
    return c.json({ ok: true })
  })

  app.use('/api/*', async (c, next) => {
    const player = await accounts.playerFor(tokenOf(c))
    if (!player) return c.json({ error: 'Sign in to play.' }, 401)
    c.set('player', player)
    await next()
  })

  app.put('/api/me', async (c) => {
    const { name, start } = await textFields(c)
    return c.json({ name: await accounts.rename(c.var.player.id, name, start) })
  })
  app.get('/api/overview', async (c) => c.json(await service.overview(c.var.player, c.req.query('today') ?? '')))
  app.get('/api/games/:key', async (c) => c.json(await service.open(c.var.player, c.req.param('key'))))
  app.get('/api/games/:key/scores', async (c) => c.json(await service.scores(c.var.player, c.req.param('key'))))
  app.post('/api/games/:key/replay', async (c) => c.json(await service.replay(c.var.player, c.req.param('key'))))
  app.put('/api/games/:key', async (c) => {
    const input = parseSave(await c.req.json().catch(() => null))
    if (!input) return c.json({ error: 'That save is not valid.' }, 400)
    return c.json(await service.save(c.var.player, c.req.param('key'), input))
  })

  const adminOnly = async (c: Context<Env>, next: Next) => {
    if (!accounts.isAdmin(c.var.player.email)) return c.json({ error: 'Only the person who runs Tango can do that.' }, 403)
    await next()
  }
  app.use('/api/friends', adminOnly)
  app.use('/api/friends/*', adminOnly)
  app.get('/api/friends', async (c) => c.json(await accounts.friends()))
  app.post('/api/friends', async (c) => {
    await accounts.invite((await textFields(c)).email)
    return c.json(await accounts.friends())
  })
  app.post('/api/friends/remove', async (c) => {
    await accounts.removeInvite((await textFields(c)).email)
    return c.json(await accounts.friends())
  })
  app.all('/api/*', (c) => c.json({ error: 'Not found.' }, 404))

  // Paths are from the repo root, where every script runs.
  // Built files have a hash in their name, so browsers can keep them for good. The page itself is checked
  // every time, or a phone could keep an old page that asks for files a deploy has removed.
  app.use('*', async (c, next) => {
    await next()
    const hashed = c.req.path.startsWith('/assets/') && c.res.ok
    c.header('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache')
  })
  app.use('*', serveStatic({ root: './apps/web/dist' }))
  return app
}

const tokenOf = (c: Context) => /^Bearer (\S+)$/.exec(c.req.header('authorization') ?? '')?.[1]

/** The text fields of a JSON body. Missing or non-text ones read as empty. */
async function textFields(c: Context): Promise<Record<'email' | 'phone' | 'name' | 'start', string>> {
  const body = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  return { email: text(body.email), phone: text(body.phone), name: text(body.name), start: text(body.start) }
}

function parseSave(body: unknown): SaveInput | null {
  if (typeof body !== 'object' || body === null) return null
  const { board, elapsedMs, hintsUsed } = body as Record<string, unknown>
  if (!Array.isArray(board) || !board.every((cell) => cell === 0 || cell === 1 || cell === 2)) return null
  if (!isCount(elapsedMs, MAX_ELAPSED_MS) || !isCount(hintsUsed, 10_000)) return null
  return { board: board as Board, elapsedMs, hintsUsed }
}

const isCount = (value: unknown, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max
