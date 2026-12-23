import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { puzzleFor } from '@tango/shared/catalog'
import { solveByLogic } from '@tango/shared/solver'
import type { Board, Friend, Game, Overview, Scores } from '@tango/shared/types'
import { Accounts } from './accounts.ts'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'
import { createTables, type Database } from './database.ts'
import { PostgresGameRepository } from './games.ts'
import { openLocal } from './localDatabase.ts'
import { GameService, streaks } from './service.ts'

const TODAY = '2026-12-23'
const DAILY = `daily:${TODAY}`
const level = (n: number) => puzzleFor({ kind: 'level', level: n })
const solutionOf = (n: number) => solveByLogic(level(n))!

let app: ReturnType<typeof createApp>
let clock: number
let db: Database

/** Starts the server. Starting again keeps the data, like a restart does. */
function start({ admin = null as string | null } = {}) {
  app = createApp({
    service: new GameService(new PostgresGameRepository(db), () => new Date(clock)),
    accounts: new Accounts({ db, admin, now: () => clock }),
  })
}

beforeAll(async () => {
  db = await openLocal()
  await createTables(db)
  await createTables(db) // Every deploy runs it again.
})

beforeEach(async () => {
  await db.query('TRUNCATE tango.players, tango.sessions, tango.games, tango.login_tries, tango.invites')
  clock = Date.parse(`${TODAY}T10:00:00Z`)
  start()
})

const call = (method: string, path: string, token = '', body?: unknown) =>
  app.request(`/api${path}`, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: body === undefined ? undefined : JSON.stringify(body),
  })

const PHONE = '98765 43210'
const login = (email: string, phone = PHONE) => call('POST', '/login', '', { email, phone })
const tokenFrom = async (response: Response) => ((await response.json()) as { token: string }).token

async function signIn(email: string, name?: string): Promise<string> {
  const response = await login(email)
  expect(response.status).toBe(200)
  const token = await tokenFrom(response)
  if (name) await call('PUT', '/me', token, { name })
  return token
}

const save = (token: string, key: string, board: Board, elapsedMs = 1000, hintsUsed = 0) =>
  call('PUT', `/games/${key}`, token, { board, elapsedMs, hintsUsed })
const overview = async (token: string) =>
  (await (await call('GET', `/overview?today=${TODAY}`, token)).json()) as Overview
const scores = async (token: string, key = 'level:1') =>
  (await (await call('GET', `/games/${key}/scores`, token)).json()) as Scores

describe('signing in', () => {
  it('blocks everything until you sign in', async () => {
    for (const [method, path] of [
      ['GET', `/overview?today=${TODAY}`],
      ['GET', '/games/level:1'],
      ['PUT', '/games/level:1'],
      ['POST', '/games/level:1/replay'],
      ['GET', '/games/level:1/scores'],
      ['PUT', '/me'],
      ['GET', '/friends'],
    ]) {
      expect((await call(method, path)).status, path).toBe(401)
      expect((await call(method, path, 'made-up')).status, path).toBe(401)
    }
    expect(await (await call('GET', '/session')).json()).toEqual({ player: null })
  })

  it('sets up an account on the first visit', async () => {
    const response = await login(' Asha@Example.com ')
    expect(await (await call('GET', '/session', await tokenFrom(response))).json()).toEqual({
      player: { email: 'asha@example.com', name: null, admin: false },
    })
  })

  it('needs the same phone number after that, however it is typed', async () => {
    const first = await signIn('asha@example.com', 'Asha')
    await save(first, 'level:1', solutionOf(1))
    for (const phone of ['9876543210', '+91 98765 43210', '098765-43210', '(987) 654.3210']) {
      const response = await login('ASHA@example.com', phone)
      expect(response.status, phone).toBe(200)
      expect((await overview(await tokenFrom(response))).level).toBe(2)
    }
    const wrong = await login('asha@example.com', '9876543211')
    expect(wrong.status).toBe(401)
    expect(await wrong.json()).not.toHaveProperty('token')
  })

  it('lets only one of two first sign-ins at the same moment set the number', async () => {
    const both = await Promise.all([login('asha@example.com', '9876543210'), login('asha@example.com', '9000000000')])
    expect(both.map((response) => response.status).sort()).toEqual([200, 401])
  })

  it('refuses things that are not an email or a phone number', async () => {
    for (const email of ['', 'asha', 'asha@example']) expect((await login(email)).status, email).toBe(400)
    for (const phone of ['', '12345', 'call me', '1234567890123456']) {
      expect((await login('asha@example.com', phone)).status, phone).toBe(400)
    }
    expect((await call('POST', '/login', '', { email: 'asha@example.com', phone: 9876543210 })).status).toBe(400)
  })

  it('stops guessing after ten tries, for fifteen minutes', async () => {
    await signIn('asha@example.com')
    for (let i = 0; i < 9; i++) expect((await login('asha@example.com', `900000000${i}`)).status).toBe(401)
    expect((await login('asha@example.com')).status).toBe(429)
    clock += 15 * 60_000
    expect((await login('asha@example.com')).status).toBe(200)
  })

  it('says which is wrong: an uninvited email, or the phone number', async () => {
    start({ admin: 'asha@example.com' })
    await call('POST', '/friends', await signIn('asha@example.com'), { email: 'ben@example.com' })
    await signIn('ben@example.com')
    const stranger = await login('stranger@example.com')
    const wrong = await login('ben@example.com', '9000000000')
    expect([stranger.status, await stranger.json()]).toEqual([403, { error: expect.stringContaining("isn't invited") }])
    expect([wrong.status, await wrong.json()]).toEqual([401, { error: expect.stringContaining("doesn't match") }])
  })

  it('checks the email first: new, returning, or not invited', async () => {
    start({ admin: 'asha@example.com' })
    const check = (email: string) => call('POST', '/login/check', '', { email })
    expect(await (await check(' Asha@Example.com ')).json()).toEqual({ known: false, name: null, admin: true })
    await signIn('asha@example.com', 'Asha')
    expect(await (await check('asha@example.com')).json()).toEqual({ known: true, name: 'Asha', admin: true })
    expect((await check('stranger@example.com')).status).toBe(403)
    expect((await check('asha')).status).toBe(400)
  })

  it('sets up the name and starting level with the first sign-in', async () => {
    const join = (email: string, name: string, start: string) => call('POST', '/login', '', { email, phone: PHONE, name, start })
    const ben = await tokenFrom(await join('ben@example.com', ' Ben ', 'medium'))
    expect(await (await call('GET', '/session', ben)).json()).toMatchObject({ player: { name: 'Ben' } })
    expect((await overview(ben)).level).toBe(11)

    expect((await join('cara@example.com', ' ', 'easy')).status).toBe(400)
    expect((await join('cara@example.com', 'Cara', 'expert')).status).toBe(400)
    expect(await db.query('SELECT email FROM tango.players')).toEqual([{ email: 'ben@example.com' }])

    const again = await tokenFrom(await join('ben@example.com', 'Someone else', 'hard')) // Only a first sign-in sets these.
    expect(await (await call('GET', '/session', again)).json()).toMatchObject({ player: { name: 'Ben' } })
    expect((await overview(again)).level).toBe(11)
  })

  it('keeps no readable phone number', async () => {
    await signIn('asha@example.com')
    const rows = await db.query('SELECT * FROM tango.players')
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows)).not.toContain('9876543210')
  })

  it('lets a player whose number was cleared set a new one', async () => {
    await signIn('asha@example.com', 'Asha')
    await db.query('UPDATE tango.players SET phone_hash = NULL')
    const both = await Promise.all([login('asha@example.com', '9111111111'), login('asha@example.com', '9000000000')])
    expect(both.map((response) => response.status).sort()).toEqual([200, 401])
    expect(await db.query('SELECT name FROM tango.players')).toEqual([{ name: 'Asha' }])
  })

  it('counts tries made at the same moment, on every copy of the server', async () => {
    await signIn('asha@example.com')
    const guess = (i: number) => {
      if (i === 10) start()
      return login('asha@example.com', `90000000${10 + i}`)
    }
    const all = await Promise.all(Array.from({ length: 20 }, (_, i) => guess(i)))
    expect(all.filter((response) => response.status === 401)).toHaveLength(9)
  })

  it('keeps you signed in for 180 days, across restarts', async () => {
    const token = await signIn('asha@example.com', 'Asha')
    const player = async () => ((await (await call('GET', '/session', token)).json()) as { player: unknown }).player
    clock += 179 * 86_400_000
    start()
    expect(await player()).toMatchObject({ name: 'Asha' })
    clock += 2 * 86_400_000
    expect(await player()).toBeNull()
  })

  it('signs out', async () => {
    const token = await signIn('asha@example.com')
    await call('POST', '/logout', token)
    expect((await call('GET', '/games/level:1', token)).status).toBe(401)
  })

  it('tidies names and refuses empty or long ones', async () => {
    const token = await signIn('asha@example.com')
    expect(await (await call('PUT', '/me', token, { name: '  Asha \n K ' })).json()).toEqual({ name: 'Asha K' })
    expect((await call('PUT', '/me', token, { name: ' \n ' })).status).toBe(400)
    expect((await call('PUT', '/me', token, { name: 'x'.repeat(25) })).status).toBe(400)
  })
})

describe('invites', () => {
  let admin: string
  beforeEach(async () => {
    start({ admin: 'asha@example.com' })
    admin = await signIn('asha@example.com', 'Asha')
  })
  const invite = (email: string, token = admin) => call('POST', '/friends', token, { email })

  it('lets only invited people in, once the admin adds them', async () => {
    expect((await login('ben@example.com')).status).toBe(403)
    expect(await (await invite(' Ben@Example.com ')).json()).toEqual([
      { email: 'asha@example.com', name: 'Asha', joined: true, admin: true },
      { email: 'ben@example.com', name: null, joined: false, admin: false },
    ])
    expect((await login('ben@example.com')).status).toBe(200)
    expect((await invite('ben')).status).toBe(400)
  })

  it('signs a removed friend out at once, and keeps their times', async () => {
    await invite('ben@example.com')
    const ben = await signIn('ben@example.com', 'Ben')
    await save(ben, 'level:1', solutionOf(1), 3000)
    const left = (await (await call('POST', '/friends/remove', admin, { email: 'ben@example.com' })).json()) as Friend[]
    expect(left.map((friend) => friend.email)).toEqual(['asha@example.com'])
    expect((await call('GET', '/games/level:1', ben)).status).toBe(401)
    expect((await login('ben@example.com')).status).toBe(403)
    expect((await scores(admin)).top.map((score) => score.name)).toEqual(['Ben'])
  })

  it('gives the admin a password, and friends a phone number', async () => {
    start({ admin: 'cara@example.com' })
    expect((await login('cara@example.com', 'short')).status).toBe(400)
    expect((await login('cara@example.com', 'Blue-Kite-42!')).status).toBe(200)
    expect((await login('cara@example.com', 'Blue-Kite-42!')).status).toBe(200)
    const wrong = await login('cara@example.com', 'blue-kite-42!')
    expect([wrong.status, await wrong.json()]).toEqual([401, { error: expect.stringContaining('password') }])
    expect(JSON.stringify(await db.query('SELECT * FROM tango.players'))).not.toContain('Blue-Kite')

    await call('POST', '/friends', await tokenFrom(await login('cara@example.com', 'Blue-Kite-42!')), { email: 'ben@example.com' })
    expect((await login('ben@example.com', 'Blue-Kite-42!')).status).toBe(400)
    expect(await (await call('POST', '/login/check', '', { email: 'ben@example.com' })).json()).toMatchObject({ admin: false })
  })

  it('can never lock the admin out', async () => {
    await call('POST', '/friends/remove', admin, { email: 'asha@example.com' })
    expect((await call('GET', '/friends', admin)).status).toBe(200)
  })

  it('keeps the list to the admin', async () => {
    await invite('ben@example.com')
    const ben = await signIn('ben@example.com')
    expect((await call('GET', '/friends', ben)).status).toBe(403)
    expect((await invite('cara@example.com', ben)).status).toBe(403)
    expect((await call('POST', '/friends/remove', ben, { email: 'asha@example.com' })).status).toBe(403)
    expect((await login('cara@example.com')).status).toBe(403)
    const isAdmin = async (token: string) =>
      ((await (await call('GET', '/session', token)).json()) as { player: { admin: boolean } }).player.admin
    expect([await isAdmin(admin), await isAdmin(ben)]).toEqual([true, false])
  })

  it('lets anyone in when nobody runs the list, which only happens locally', async () => {
    start()
    expect((await login('stranger@example.com')).status).toBe(200)
    expect((await call('GET', '/friends', admin)).status).toBe(403)
  })
})

describe('progress', () => {
  let asha: string
  beforeEach(async () => void (asha = await signIn('asha@example.com', 'Asha')))

  it('starts on level 1 and moves on only when the level is really solved', async () => {
    expect(await overview(asha)).toMatchObject({ level: 1, daily: { status: 'new', number: 1 } })
    await save(asha, 'level:1', level(1).givens)
    expect((await overview(asha)).level).toBe(1)
    await save(asha, 'level:1', solutionOf(1))
    expect((await overview(asha)).level).toBe(2)
  })

  it('keeps later levels locked', async () => {
    expect((await call('GET', '/games/level:2', asha)).status).toBe(403)
    expect((await save(asha, 'level:2', solutionOf(2))).status).toBe(403)
    await save(asha, 'level:1', solutionOf(1))
    expect((await call('GET', '/games/level:2', asha)).status).toBe(200)
  })

  it('lets a player start at medium or hard, and leaves the skipped levels open', async () => {
    expect((await call('GET', '/games/level:12', asha)).status).toBe(403)
    expect((await call('GET', '/games/level:31', asha)).status).toBe(200)
    await save(asha, 'level:11', solutionOf(11))
    expect(await overview(asha)).toMatchObject({ level: 12, skipped: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] })
    expect((await call('GET', '/games/level:12', asha)).status).toBe(200)
    expect((await call('GET', '/games/level:13', asha)).status).toBe(403)
    await save(asha, 'level:5', solutionOf(5))
    expect((await overview(asha)).skipped).toEqual([1, 2, 3, 4, 6, 7, 8, 9, 10])
  })

  it('starts a player who knows the game further on, with the earlier levels open and unsolved', async () => {
    const ben = await signIn('ben@example.com')
    expect((await call('PUT', '/me', ben, { name: 'Ben', start: 'expert' })).status).toBe(400)
    expect(await (await call('PUT', '/me', ben, { name: 'Ben', start: 'hard' })).json()).toEqual({ name: 'Ben' })
    expect(await overview(ben)).toMatchObject({ level: 31, skipped: Array.from({ length: 30 }, (_, i) => i + 1) })
    expect((await call('GET', '/games/level:17', ben)).status).toBe(200)
    expect((await call('GET', '/games/level:32', ben)).status).toBe(403)
    expect((await scores(ben)).players).toBe(0)
    await call('PUT', '/me', ben, { name: 'Benny', start: 'easy' }) // It is asked once.
    expect((await overview(ben)).level).toBe(31)
    expect((await overview(asha)).level).toBe(1)
  })

  it("keeps each player's games apart", async () => {
    const ben = await signIn('ben@example.com', 'Ben')
    await save(asha, 'level:1', solutionOf(1))
    expect((await overview(ben)).level).toBe(1)
    const { game } = (await (await call('GET', '/games/level:1', ben)).json()) as { game: Game }
    expect(game).toMatchObject({ board: level(1).givens, best: null })
  })

  it('brings back a half-finished board, and never runs the clock backwards', async () => {
    const board = [...level(1).givens]
    const cell = board.indexOf(0)
    board[cell] = solutionOf(1)[cell]
    await save(asha, 'level:1', board, 9000, 2)
    await save(asha, 'level:1', board, 4000, 1)
    const { game } = (await (await call('GET', '/games/level:1', asha)).json()) as { game: Game }
    expect(game).toEqual({ key: 'level:1', board, elapsedMs: 9000, hintsUsed: 2, status: 'playing', best: null })
  })

  it('refuses boards that change a given cell or have the wrong shape', async () => {
    const flipped = solutionOf(1).map((cell) => (cell === 1 ? 2 : 1)) as Board
    expect((await save(asha, 'level:1', flipped)).status).toBe(400)
    expect((await save(asha, 'level:1', [1, 2])).status).toBe(400)
    expect((await save(asha, 'level:1', Array(36).fill(7) as unknown as Board)).status).toBe(400)
    expect((await save(asha, 'level:1', solutionOf(1), -5)).status).toBe(400)
  })

  it('only opens a daily puzzle within a day of now', async () => {
    const status = async (date: string) => (await call('GET', `/games/daily:${date}`, asha)).status
    expect([await status('2026-12-22'), await status('2026-12-24')]).toEqual([200, 200])
    expect([await status('2026-12-25'), await status('2026-12-21')]).toEqual([403, 403])
    expect((await call('GET', '/games/nope', asha)).status).toBe(404)
    expect((await call('GET', '/overview', asha)).status).toBe(400)
  })
})

describe('playing again', () => {
  let asha: string
  beforeEach(async () => void (asha = await signIn('asha@example.com', 'Asha')))
  const replay = (key = 'level:1') => call('POST', `/games/${key}/replay`, asha)

  it('clears the board but keeps the best time and the next level', async () => {
    await save(asha, 'level:1', solutionOf(1), 5000, 1)
    const { game } = (await (await replay()).json()) as { game: Game }
    expect(game).toEqual({
      key: 'level:1',
      board: level(1).givens,
      elapsedMs: 0,
      hintsUsed: 0,
      status: 'playing',
      best: { ms: 5000, hints: 1 },
    })
    expect((await overview(asha)).level).toBe(2)
    expect((await call('GET', '/games/level:2', asha)).status).toBe(200)
  })

  it('replaces the best run only with a faster one', async () => {
    await save(asha, 'level:1', solutionOf(1), 5000)
    await replay()
    await save(asha, 'level:1', solutionOf(1), 8000)
    expect((await scores(asha)).you).toMatchObject({ ms: 5000 })
    await replay()
    await save(asha, 'level:1', solutionOf(1), 3000, 2)
    expect((await scores(asha)).you).toMatchObject({ ms: 3000, hints: 2 })
  })

  it('never lets a late save undo a solved game', async () => {
    const games = new PostgresGameRepository(db)
    const [{ id }] = await db.query<{ id: number }>('SELECT id FROM tango.players')
    await save(asha, 'level:1', solutionOf(1), 5000)
    const late: Game = { key: 'level:1', board: level(1).givens, elapsedMs: 4000, hintsUsed: 0, status: 'playing', best: null }
    await games.save(id, late)
    expect(await games.find(id, 'level:1')).toMatchObject({ status: 'solved', best: { ms: 5000 } })
  })

  it('refuses unfinished levels and the daily puzzle', async () => {
    expect((await replay()).status).toBe(400)
    await save(asha, DAILY, solveByLogic(puzzleFor({ kind: 'daily', date: TODAY }))!)
    expect((await replay(DAILY)).status).toBe(403)
  })
})

describe('scores', () => {
  it('ranks everyone by best time, by name and never by email', async () => {
    const asha = await signIn('asha@example.com', 'Asha')
    const ben = await signIn('ben@example.com', 'Ben')
    await save(asha, 'level:1', solutionOf(1), 9000)
    await save(ben, 'level:1', solutionOf(1), 4000, 3)
    const seen = await scores(asha)
    expect(seen.top).toEqual([
      { rank: 1, name: 'Ben', ms: 4000, hints: 3, you: false },
      { rank: 2, name: 'Asha', ms: 9000, hints: 0, you: true },
    ])
    expect(seen.you).toEqual(seen.top[1])
    expect(seen.players).toBe(2)
    expect(JSON.stringify(seen)).not.toContain('@')
  })

  it('shows the top ten, and you even when you are below it', async () => {
    for (let i = 0; i < 10; i++) {
      await save(await signIn(`p${i}@example.com`, `P${i}`), 'level:1', solutionOf(1), 1000 + i)
    }
    const asha = await signIn('asha@example.com', 'Asha')
    await save(asha, 'level:1', solutionOf(1), 9000)
    const seen = await scores(asha)
    expect(seen.top).toHaveLength(10)
    expect(seen.top.some((score) => score.you)).toBe(false)
    expect(seen.you).toMatchObject({ rank: 11, name: 'Asha' })
    expect(seen.players).toBe(11)
  })

  it('leaves out games that are not finished', async () => {
    const asha = await signIn('asha@example.com', 'Asha')
    await save(asha, 'level:1', level(1).givens)
    expect(await scores(asha)).toEqual({ top: [], you: null, players: 0 })
  })
})

it('never lets a browser keep an old copy of the page', async () => {
  for (const path of ['/', '/assets/gone-after-a-deploy.js']) {
    expect((await app.request(path)).headers.get('cache-control')).toBe('no-cache')
  }
})

describe('settings', () => {
  const live = { NODE_ENV: 'production', DATABASE_URL: 'postgres://example', TANGO_ADMIN_EMAIL: ' Asha@example.com ' }

  it('needs an admin and a database in production', () => {
    expect(readConfig(live)).toMatchObject({ admin: 'asha@example.com' })
    expect(() => readConfig({ ...live, TANGO_ADMIN_EMAIL: ' ' })).toThrow(/TANGO_ADMIN_EMAIL/)
    expect(() => readConfig({ ...live, DATABASE_URL: '' })).toThrow(/DATABASE_URL/)
  })

  it('needs nothing locally, but refuses mistakes', () => {
    expect(readConfig({})).toMatchObject({ admin: null, port: 8787 })
    expect(() => readConfig({ TANGO_ADMIN_EMAIL: 'asha' })).toThrow(/not an email/)
  })
})

describe('streaks', () => {
  it('counts back from today or yesterday, and remembers the best', () => {
    expect(streaks([], 100)).toEqual({ current: 0, best: 0 })
    expect(streaks([98, 99, 100], 100)).toEqual({ current: 3, best: 3 })
    expect(streaks([98, 99], 100)).toEqual({ current: 2, best: 2 })
    expect(streaks([90, 91, 92, 98], 100)).toEqual({ current: 0, best: 3 })
    expect(streaks([100, 97, 98], 100)).toEqual({ current: 1, best: 2 })
  })
})
