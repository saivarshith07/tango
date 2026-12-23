import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import { puzzleFor } from '@tango/shared/catalog'
import { solveByLogic } from '@tango/shared/solver'
import type { Board, Game, Overview, Scores } from '@tango/shared/types'
import { Accounts } from './accounts.ts'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'
import { openDatabase } from './database.ts'
import { SqliteGameRepository } from './games.ts'
import { GameService, streaks } from './service.ts'

const TODAY = '2026-12-23'
const DAILY = `daily:${TODAY}`
const level = (n: number) => puzzleFor({ kind: 'level', level: n })
const solutionOf = (n: number) => solveByLogic(level(n))!

let app: ReturnType<typeof createApp>
let clock: number

function start({ db = ':memory:', invited = null as string[] | null } = {}) {
  const database = openDatabase(db)
  app = createApp({
    service: new GameService(new SqliteGameRepository(database), () => new Date(clock)),
    accounts: new Accounts({ db: database, invited: invited && new Set(invited), now: () => clock }),
  })
}

beforeEach(() => {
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
    ]) {
      expect((await call(method, path)).status, path).toBe(401)
      expect((await call(method, path, 'made-up')).status, path).toBe(401)
    }
    expect(await (await call('GET', '/session')).json()).toEqual({ player: null })
  })

  it('sets up an account on the first visit', async () => {
    const response = await login(' Asha@Example.com ')
    expect(await (await call('GET', '/session', await tokenFrom(response))).json()).toEqual({
      player: { email: 'asha@example.com', name: null },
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

  it('answers an uninvited email just like a wrong number', async () => {
    start({ invited: ['asha@example.com'] })
    await signIn('asha@example.com')
    const stranger = await login('stranger@example.com')
    const wrong = await login('asha@example.com', '9000000000')
    expect([stranger.status, await stranger.json()]).toEqual([wrong.status, await wrong.json()])
    expect(stranger.status).toBe(401)
  })

  it('keeps no readable phone number', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tango-'))
    start({ db: join(dir, 'tango.db') })
    await signIn('asha@example.com')
    const rows = new DatabaseSync(join(dir, 'tango.db')).prepare('SELECT * FROM players').all()
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows)).not.toContain('9876543210')
    rmSync(dir, { recursive: true })
  })

  it('lets players from the emailed-code days set a number', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tango-'))
    const db = join(dir, 'tango.db')
    const old = new DatabaseSync(db)
    old.exec(`CREATE TABLE players (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP) STRICT;
      CREATE TABLE login_codes (email TEXT PRIMARY KEY) STRICT;
      INSERT INTO players (email, name) VALUES ('asha@example.com', 'Asha')`)
    old.close()
    start({ db })
    const token = await signIn('asha@example.com')
    expect(await (await call('GET', '/session', token)).json()).toMatchObject({ player: { name: 'Asha' } })
    expect((await login('asha@example.com', '9000000000')).status).toBe(401)
    rmSync(dir, { recursive: true })
  })

  it('ends the session of someone taken off the list', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tango-'))
    const db = join(dir, 'tango.db')
    start({ db, invited: ['asha@example.com'] })
    const token = await signIn('asha@example.com')
    start({ db, invited: ['ben@example.com'] })
    expect((await call('GET', '/games/level:1', token)).status).toBe(401)
    rmSync(dir, { recursive: true })
  })

  it('keeps you signed in for 180 days, across restarts', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tango-'))
    const db = join(dir, 'tango.db')
    start({ db })
    const token = await signIn('asha@example.com', 'Asha')
    const player = async () => ((await (await call('GET', '/session', token)).json()) as { player: unknown }).player
    clock += 179 * 86_400_000
    start({ db })
    expect(await player()).toMatchObject({ name: 'Asha' })
    clock += 2 * 86_400_000
    expect(await player()).toBeNull()
    rmSync(dir, { recursive: true })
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

describe('games from before there were players', () => {
  it('go to the first player to sign in, and only to them', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tango-'))
    const db = join(dir, 'tango.db')
    const old = new DatabaseSync(db)
    old.exec(`CREATE TABLE games (key TEXT PRIMARY KEY, board TEXT NOT NULL, elapsed_ms INTEGER NOT NULL,
      hints_used INTEGER NOT NULL, status TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP) STRICT`)
    const add = old.prepare('INSERT INTO games (key, board, elapsed_ms, hints_used, status) VALUES (?, ?, ?, ?, ?)')
    add.run('level:1', solutionOf(1).join(''), 7000, 1, 'solved')
    add.run('level:2', level(2).givens.join(''), 3000, 0, 'playing')
    old.close()

    start({ db })
    start({ db }) // A second restart before anyone signs in must not lose them.
    const asha = await signIn('asha@example.com', 'Asha')
    const ben = await signIn('ben@example.com', 'Ben')
    expect((await overview(asha)).level).toBe(2)
    expect((await scores(asha)).you).toMatchObject({ ms: 7000, hints: 1 })
    const { game } = (await (await call('GET', '/games/level:2', asha)).json()) as { game: Game }
    expect(game).toMatchObject({ elapsedMs: 3000, status: 'playing', best: null })
    expect((await overview(ben)).level).toBe(1)

    start({ db })
    expect((await overview(asha)).level).toBe(2)
    rmSync(dir, { recursive: true })
  })
})

it('never lets a browser keep an old copy of the page', async () => {
  for (const path of ['/', '/assets/gone-after-a-deploy.js']) {
    expect((await app.request(path)).headers.get('cache-control')).toBe('no-cache')
  }
})

describe('settings', () => {
  const live = { NODE_ENV: 'production', TANGO_INVITED_EMAILS: 'Asha@example.com, ben@example.com' }

  it('needs a guest list in production', () => {
    expect(readConfig(live)).toMatchObject({ invited: new Set(['asha@example.com', 'ben@example.com']) })
    expect(() => readConfig({ ...live, TANGO_INVITED_EMAILS: ' ' })).toThrow(/TANGO_INVITED_EMAILS/)
  })

  it('needs nothing locally, but refuses mistakes', () => {
    expect(readConfig({})).toMatchObject({ invited: null, port: 8787 })
    expect(() => readConfig({ TANGO_INVITED_EMAILS: 'asha' })).toThrow(/not an email/)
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
