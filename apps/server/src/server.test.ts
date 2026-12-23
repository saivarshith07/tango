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
let codes: Map<string, string>
let clock: number
let mailWorks: boolean

function start({ db = ':memory:', invited = null as string[] | null } = {}) {
  const database = openDatabase(db)
  const mailer = {
    async send(to: string, subject: string) {
      if (!mailWorks) throw new Error('smtp is down')
      codes.set(to, subject.slice(0, 6))
    },
  }
  app = createApp({
    service: new GameService(new SqliteGameRepository(database), () => new Date(clock)),
    accounts: new Accounts({ db: database, mailer, invited: invited && new Set(invited), now: () => clock }),
    secureCookies: false,
  })
}

beforeEach(() => {
  codes = new Map()
  clock = Date.parse(`${TODAY}T10:00:00Z`)
  mailWorks = true
  start()
})

const call = (method: string, path: string, cookie = '', body?: unknown) =>
  app.request(`/api${path}`, { method, headers: { cookie }, body: body === undefined ? undefined : JSON.stringify(body) })

async function signIn(email: string, name?: string): Promise<string> {
  await call('POST', '/login/code', '', { email })
  const response = await call('POST', '/login', '', { email, code: codes.get(email.toLowerCase()) })
  expect(response.status).toBe(200)
  const cookie = response.headers.get('set-cookie')!.split(';')[0]
  if (name) await call('PUT', '/me', cookie, { name })
  return cookie
}

const save = (cookie: string, key: string, board: Board, elapsedMs = 1000, hintsUsed = 0) =>
  call('PUT', `/games/${key}`, cookie, { board, elapsedMs, hintsUsed })
const overview = async (cookie: string) =>
  (await (await call('GET', `/overview?today=${TODAY}`, cookie)).json()) as Overview
const scores = async (cookie: string, key = 'level:1') =>
  (await (await call('GET', `/games/${key}/scores`, cookie)).json()) as Scores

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
      expect((await call(method, path, 'tango_session=made-up')).status, path).toBe(401)
    }
    expect(await (await call('GET', '/session')).json()).toEqual({ player: null })
  })

  it('signs in with the emailed code, ignoring case and spaces', async () => {
    await call('POST', '/login/code', '', { email: ' Asha@Example.com ' })
    const response = await call('POST', '/login', '', { email: 'asha@example.com', code: ` ${codes.get('asha@example.com')} ` })
    expect(response.headers.get('set-cookie')).toMatch(/HttpOnly.*SameSite=Strict/i)
    const cookie = response.headers.get('set-cookie')!.split(';')[0]
    expect(await (await call('GET', '/session', cookie)).json()).toEqual({
      player: { email: 'asha@example.com', name: null },
    })
  })

  it('uses each code once', async () => {
    await signIn('asha@example.com')
    const again = await call('POST', '/login', '', { email: 'asha@example.com', code: codes.get('asha@example.com') })
    expect(again.status).toBe(401)
  })

  it('stops a code after ten minutes or five wrong tries', async () => {
    const email = 'asha@example.com'
    await call('POST', '/login/code', '', { email })
    clock += 10 * 60_000
    expect((await call('POST', '/login', '', { email, code: codes.get(email) })).status).toBe(401)

    await call('POST', '/login/code', '', { email })
    for (let i = 0; i < 5; i++) await call('POST', '/login', '', { email, code: 'nope' })
    expect((await call('POST', '/login', '', { email, code: codes.get(email) })).status).toBe(401)
  })

  it('limits codes per email per hour', async () => {
    const send = async () => (await call('POST', '/login/code', '', { email: 'asha@example.com' })).status
    for (let i = 0; i < 5; i++) expect(await send()).toBe(200)
    expect(await send()).toBe(429)
    clock += 60 * 60_000
    expect(await send()).toBe(200)
  })

  it('sends nothing to people who are not invited, without saying so', async () => {
    start({ invited: ['asha@example.com'] })
    const stranger = await call('POST', '/login/code', '', { email: 'stranger@example.com' })
    const guest = await call('POST', '/login/code', '', { email: 'asha@example.com' })
    expect([stranger.status, await stranger.json()]).toEqual([guest.status, await guest.json()])
    expect([...codes.keys()]).toEqual(['asha@example.com'])
  })

  it('ends the session of someone taken off the list', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tango-'))
    const db = join(dir, 'tango.db')
    start({ db, invited: ['asha@example.com'] })
    const cookie = await signIn('asha@example.com')
    start({ db, invited: ['ben@example.com'] })
    expect((await call('GET', '/games/level:1', cookie)).status).toBe(401)
    rmSync(dir, { recursive: true })
  })

  it('says so when the email could not be sent', async () => {
    mailWorks = false
    expect((await call('POST', '/login/code', '', { email: 'asha@example.com' })).status).toBe(502)
    expect((await call('POST', '/login/code', '', { email: 'not-an-email' })).status).toBe(400)
  })

  it('signs out', async () => {
    const cookie = await signIn('asha@example.com')
    await call('POST', '/logout', cookie)
    expect((await call('GET', '/games/level:1', cookie)).status).toBe(401)
  })

  it('tidies names and refuses empty or long ones', async () => {
    const cookie = await signIn('asha@example.com')
    expect(await (await call('PUT', '/me', cookie, { name: '  Asha \n K ' })).json()).toEqual({ name: 'Asha K' })
    expect((await call('PUT', '/me', cookie, { name: ' \n ' })).status).toBe(400)
    expect((await call('PUT', '/me', cookie, { name: 'x'.repeat(25) })).status).toBe(400)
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
  })

  it('leaves out games that are not finished', async () => {
    const asha = await signIn('asha@example.com', 'Asha')
    await save(asha, 'level:1', level(1).givens)
    expect(await scores(asha)).toEqual({ top: [], you: null })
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

describe('settings', () => {
  const live = {
    NODE_ENV: 'production',
    TANGO_INVITED_EMAILS: 'Asha@example.com, ben@example.com',
    SMTP_URL: 'smtps://mail.example.com',
    MAIL_FROM: 'tango@example.com',
  }

  it('needs a guest list and working email in production', () => {
    expect(readConfig(live)).toMatchObject({ production: true, invited: new Set(['asha@example.com', 'ben@example.com']) })
    expect(() => readConfig({ ...live, TANGO_INVITED_EMAILS: ' ' })).toThrow(/TANGO_INVITED_EMAILS/)
    expect(() => readConfig({ ...live, SMTP_URL: undefined })).toThrow(/SMTP_URL/)
    expect(() => readConfig({ ...live, MAIL_FROM: undefined })).toThrow(/MAIL_FROM/)
  })

  it('needs nothing locally, but refuses mistakes', () => {
    expect(readConfig({})).toMatchObject({ production: false, invited: null, smtp: null, port: 8787 })
    expect(() => readConfig({ TANGO_INVITED_EMAILS: 'asha' })).toThrow(/not an email/)
    expect(() => readConfig({ SMTP_URL: 'smtps://mail.example.com' })).toThrow(/both/)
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
