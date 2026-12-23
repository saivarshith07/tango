import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { parseKey, puzzleFor } from '@tango/shared/catalog'
import { overviewOf, type PlayerProgress } from '@tango/shared/progress'
import { isSolved } from '@tango/shared/rules'
import { solveByLogic } from '@tango/shared/solver'
import type { Board, Friend, Scores } from '@tango/shared/types'
import { openLocal } from './localDatabase.ts'
import { callRpc } from './rpc.ts'

const TODAY = '2026-12-23'
const DAILY = `daily:${TODAY}`
const PHONE = '98765 43210'
const level = (n: number) => puzzleFor({ kind: 'level', level: n })
const solutionOf = (n: number) => solveByLogic(level(n))!
const text = (board: Board) => board.join('')

let db: PGlite
let clock: number

beforeAll(async () => {
  db = await openLocal()
  await db.exec(`SELECT set_config('tango.hash_cost', '4', false)`) // Slow hashing is for real phone numbers.
})

beforeEach(async () => {
  await db.exec('TRUNCATE tango.players, tango.sessions, tango.games, tango.login_tries, tango.invites, tango.settings')
  clock = Date.parse(`${TODAY}T10:00:00Z`)
})

/** Calls a backend function as the website does, at the test's own time. */
async function rpc(name: string, args: Record<string, unknown>) {
  await db.query(`SELECT set_config('tango.test_now', $1, false)`, [String(clock)])
  return callRpc(db, `tango_${name}`, args)
}

const runBy = (email: string) => db.query('INSERT INTO tango.settings (admin_email) VALUES ($1)', [email])
const login = (email: string, secret = PHONE, setup: { name?: string; start?: string } = {}) =>
  rpc('sign_in', { p_email: email, p_secret: secret, p_name: setup.name, p_start: setup.start })
const tokenFrom = (answer: { body: unknown }) => (answer.body as { token: string }).token

async function signIn(email: string, name?: string): Promise<string> {
  const answer = await login(email)
  expect(answer.status).toBe(200)
  if (name) await rpc('rename', { p_token: tokenFrom(answer), p_name: name })
  return tokenFrom(answer)
}

/** `solved` is what the website works out from the puzzle, signs included. */
const save = (token: string, key: string, board: Board, elapsedMs = 1000, hints = 0, solved = isSolved(puzzleFor(parseKey(key)!), board)) =>
  rpc('save', { p_token: token, p_key: key, p_board: text(board), p_elapsed_ms: elapsedMs, p_hints: hints, p_solved: solved })
const open = (token: string, key: string) => rpc('game', { p_token: token, p_key: key })
const overview = async (token: string) =>
  overviewOf((await rpc('overview', { p_token: token, p_today: TODAY })).body as PlayerProgress, TODAY)
const scores = async (token: string, key = 'level:1') => (await rpc('scores', { p_token: token, p_key: key })).body as Scores
const playerOf = async (token: string) => ((await rpc('session', { p_token: token })).body as { player: unknown }).player

describe('signing in', () => {
  it('blocks everything until you sign in', async () => {
    const calls: [string, Record<string, unknown>][] = [
      ['overview', { p_today: TODAY }],
      ['game', { p_key: 'level:1' }],
      ['save', { p_key: 'level:1', p_board: text(solutionOf(1)), p_elapsed_ms: 1, p_hints: 0, p_solved: true }],
      ['replay', { p_key: 'level:1', p_board: text(level(1).givens) }],
      ['scores', { p_key: 'level:1' }],
      ['rename', { p_name: 'Asha' }],
      ['friends', {}],
      ['invite', { p_email: 'ben@example.com' }],
      ['remove_friend', { p_email: 'ben@example.com' }],
    ]
    for (const [name, args] of calls) {
      for (const token of [null, 'made-up']) expect((await rpc(name, { p_token: token, ...args })).status, name).toBe(401)
    }
    expect(await playerOf('made-up')).toBeNull()
  })

  it('checks the email first: new, returning, or not invited', async () => {
    await runBy('asha@example.com')
    const check = (email: string) => rpc('check_email', { p_email: email })
    expect((await check(' Asha@Example.com ')).body).toEqual({ known: false, name: null, admin: true })
    await signIn('asha@example.com', 'Asha')
    expect((await check('asha@example.com')).body).toEqual({ known: true, name: 'Asha', admin: true })
    expect((await check('stranger@example.com')).status).toBe(403)
    expect((await check('asha')).status).toBe(400)
  })

  it('sets up an account on the first visit', async () => {
    expect(await playerOf(tokenFrom(await login(' Asha@Example.com ')))).toEqual({ email: 'asha@example.com', name: null, admin: false })
  })

  it('sets up the name and starting level with the first sign-in', async () => {
    const ben = tokenFrom(await login('ben@example.com', PHONE, { name: ' Ben ', start: 'medium' }))
    expect(await playerOf(ben)).toMatchObject({ name: 'Ben' })
    expect((await overview(ben)).level).toBe(11)

    expect((await login('cara@example.com', PHONE, { name: ' ', start: 'easy' })).status).toBe(400)
    expect((await login('cara@example.com', PHONE, { name: 'Cara', start: 'expert' })).status).toBe(400)
    expect((await db.query('SELECT email FROM tango.players')).rows).toEqual([{ email: 'ben@example.com' }])

    const again = tokenFrom(await login('ben@example.com', PHONE, { name: 'Someone else', start: 'hard' })) // Only a first sign-in sets these.
    expect(await playerOf(again)).toMatchObject({ name: 'Ben' })
    expect((await overview(again)).level).toBe(11)
  })

  it('needs the same phone number after that, however it is typed', async () => {
    const first = await signIn('asha@example.com', 'Asha')
    await save(first, 'level:1', solutionOf(1))
    for (const phone of ['9876543210', '+91 98765 43210', '098765-43210', '(987) 654.3210']) {
      const answer = await login('ASHA@example.com', phone)
      expect(answer.status, phone).toBe(200)
      expect((await overview(tokenFrom(answer))).level).toBe(2)
    }
    const wrong = await login('asha@example.com', '9876543211')
    expect(wrong.status).toBe(401)
    expect(wrong.body).not.toHaveProperty('token')
  })

  it('lets only one of two first sign-ins at the same moment set the number', async () => {
    const both = await Promise.all([login('asha@example.com', '9876543210'), login('asha@example.com', '9000000000')])
    expect(both.map((answer) => answer.status).sort()).toEqual([200, 401])
  })

  it('refuses things that are not an email or a phone number', async () => {
    for (const email of ['', 'asha', 'asha@example', null]) expect((await login(email as string)).status, String(email)).toBe(400)
    for (const phone of ['', '12345', 'call me', '1234567890123456', null]) {
      expect((await login('asha@example.com', phone as string)).status, String(phone)).toBe(400)
    }
  })

  it('stops guessing after ten tries, for fifteen minutes', async () => {
    await signIn('asha@example.com')
    for (let i = 0; i < 9; i++) expect((await login('asha@example.com', `900000000${i}`)).status).toBe(401)
    expect((await login('asha@example.com')).status).toBe(429)
    clock += 15 * 60_000
    expect((await login('asha@example.com')).status).toBe(200)
  })

  it('counts tries made at the same moment', async () => {
    await signIn('asha@example.com')
    const all = await Promise.all(Array.from({ length: 20 }, (_, i) => login('asha@example.com', `90000000${10 + i}`)))
    expect(all.filter((answer) => answer.status === 401)).toHaveLength(9)
  })

  it('says which is wrong: an uninvited email, or the phone number', async () => {
    await runBy('asha@example.com')
    await rpc('invite', { p_token: await signIn('asha@example.com'), p_email: 'ben@example.com' })
    await signIn('ben@example.com')
    const stranger = await login('stranger@example.com')
    const wrong = await login('ben@example.com', '9000000000')
    expect([stranger.status, stranger.body]).toEqual([403, expect.objectContaining({ message: expect.stringContaining("isn't invited") })])
    expect([wrong.status, wrong.body]).toEqual([401, { message: expect.stringContaining("doesn't match") }])
  })

  it('keeps no readable phone number or login token', async () => {
    const token = await signIn('asha@example.com')
    const kept = JSON.stringify([
      (await db.query('SELECT * FROM tango.players')).rows,
      (await db.query('SELECT * FROM tango.sessions')).rows,
    ])
    expect(kept).toContain('asha@example.com')
    expect(kept).not.toContain('9876543210')
    expect(kept).not.toContain(token)
  })

  it('lets a player whose number was cleared set a new one', async () => {
    await signIn('asha@example.com', 'Asha')
    await db.exec('UPDATE tango.players SET phone_hash = NULL')
    const both = await Promise.all([login('asha@example.com', '9111111111'), login('asha@example.com', '9000000000')])
    expect(both.map((answer) => answer.status).sort()).toEqual([200, 401])
    expect((await db.query('SELECT name FROM tango.players')).rows).toEqual([{ name: 'Asha' }])
  })

  it('keeps you signed in for 180 days', async () => {
    const token = await signIn('asha@example.com', 'Asha')
    clock += 179 * 86_400_000
    expect(await playerOf(token)).toMatchObject({ name: 'Asha' })
    clock += 2 * 86_400_000
    expect(await playerOf(token)).toBeNull()
  })

  it('signs out', async () => {
    const token = await signIn('asha@example.com')
    expect((await rpc('sign_out', { p_token: token })).status).toBe(200)
    expect((await open(token, 'level:1')).status).toBe(401)
  })

  it('tidies names and refuses empty or long ones', async () => {
    const token = await signIn('asha@example.com')
    const rename = (name: string | null) => rpc('rename', { p_token: token, p_name: name })
    expect((await rename('  Asha \n K ')).body).toEqual({ name: 'Asha K' })
    for (const bad of [' \n ', 'x'.repeat(25), null]) expect((await rename(bad)).status).toBe(400)
    expect(await playerOf(token)).toMatchObject({ name: 'Asha K' })
  })
})

describe('invites', () => {
  let admin: string
  beforeEach(async () => {
    await runBy('asha@example.com')
    admin = await signIn('asha@example.com', 'Asha')
  })
  const invite = (email: string, token = admin) => rpc('invite', { p_token: token, p_email: email })

  it('lets only invited people in, once the admin adds them', async () => {
    expect((await login('ben@example.com')).status).toBe(403)
    expect((await invite(' Ben@Example.com ')).body).toEqual([
      { email: 'asha@example.com', name: 'Asha', joined: true, admin: true, level: 1, solved: 0, lastPlayed: null },
      { email: 'ben@example.com', name: null, joined: false, admin: false, level: null, solved: 0, lastPlayed: null },
    ])
    expect((await login('ben@example.com')).status).toBe(200)
    expect((await invite('ben')).status).toBe(400)
  })

  it('signs a removed friend out at once, and keeps their times', async () => {
    await invite('ben@example.com')
    const ben = await signIn('ben@example.com', 'Ben')
    await save(ben, 'level:1', solutionOf(1), 3000)
    const left = (await rpc('remove_friend', { p_token: admin, p_email: 'ben@example.com' })).body as Friend[]
    expect(left.map((friend) => friend.email)).toEqual(['asha@example.com'])
    expect((await open(ben, 'level:1')).status).toBe(401)
    expect((await login('ben@example.com')).status).toBe(403)
    expect((await scores(admin)).top.map((score) => score.name)).toEqual(['Ben'])
  })

  it('shows the admin how far each friend has got', async () => {
    await invite('ben@example.com')
    await invite('cara@example.com')
    const ben = tokenFrom(await login('ben@example.com', PHONE, { name: 'Ben', start: 'medium' }))
    await save(ben, 'level:11', solutionOf(11))
    await save(ben, 'level:12', level(12).givens)
    await save(ben, DAILY, solveByLogic(puzzleFor({ kind: 'daily', date: TODAY }))!)
    await signIn('cara@example.com', 'Cara')
    const seen = (await rpc('friends', { p_token: admin })).body as Friend[]
    expect(seen.slice(1)).toEqual([
      { email: 'ben@example.com', name: 'Ben', joined: true, admin: false, level: 12, solved: 2, lastPlayed: expect.any(String) },
      { email: 'cara@example.com', name: 'Cara', joined: true, admin: false, level: 1, solved: 0, lastPlayed: null },
    ])
    expect(Number.isNaN(Date.parse(seen[1].lastPlayed!))).toBe(false)
  })

  it('gives the admin a password, and friends a phone number', async () => {
    await db.exec(`UPDATE tango.settings SET admin_email = 'cara@example.com'`)
    expect((await login('cara@example.com', 'short')).status).toBe(400)
    expect((await login('cara@example.com', 'Blue-Kite-42!')).status).toBe(200)
    const wrong = await login('cara@example.com', 'blue-kite-42!')
    expect([wrong.status, wrong.body]).toEqual([401, { message: expect.stringContaining('password') }])
    expect(JSON.stringify((await db.query('SELECT * FROM tango.players')).rows)).not.toContain('Blue-Kite')

    await invite('ben@example.com', tokenFrom(await login('cara@example.com', 'Blue-Kite-42!')))
    expect((await login('ben@example.com', 'Blue-Kite-42!')).status).toBe(400)
    expect((await rpc('check_email', { p_email: 'ben@example.com' })).body).toMatchObject({ admin: false })
  })

  it('can never lock the admin out', async () => {
    await rpc('remove_friend', { p_token: admin, p_email: 'asha@example.com' })
    expect((await rpc('friends', { p_token: admin })).status).toBe(200)
  })

  it('keeps the list to the admin', async () => {
    await invite('ben@example.com')
    const ben = await signIn('ben@example.com')
    expect((await rpc('friends', { p_token: ben })).status).toBe(403)
    expect((await invite('cara@example.com', ben)).status).toBe(403)
    expect((await rpc('remove_friend', { p_token: ben, p_email: 'asha@example.com' })).status).toBe(403)
    expect((await login('cara@example.com')).status).toBe(403)
    expect([await playerOf(admin), await playerOf(ben)]).toMatchObject([{ admin: true }, { admin: false }])
  })

  it('lets anyone in when nobody runs the list, which is only for a copy on your own computer', async () => {
    await db.exec('DELETE FROM tango.settings')
    expect((await login('stranger@example.com')).status).toBe(200)
    expect((await rpc('friends', { p_token: admin })).status).toBe(403)
  })
})

describe('progress', () => {
  let asha: string
  beforeEach(async () => void (asha = await signIn('asha@example.com', 'Asha')))

  it('starts on level 1 and moves on only when the level is solved', async () => {
    expect(await overview(asha)).toMatchObject({ level: 1, daily: { status: 'new', number: 1 } })
    await save(asha, 'level:1', level(1).givens)
    expect((await overview(asha)).level).toBe(1)
    await save(asha, 'level:1', solutionOf(1))
    expect((await overview(asha)).level).toBe(2)
  })

  it('needs both the website and the database to call a board solved', async () => {
    const full = solutionOf(1)
    const brokenRow: Board = [...full.slice(6, 12), ...full.slice(6)]
    expect((await save(asha, 'level:1', full, 1000, 0, false)).body).toMatchObject({ status: 'playing' })
    expect((await save(asha, 'level:1', level(1).givens, 1000, 0, true)).body).toMatchObject({ status: 'playing' })
    expect((await save(asha, 'level:1', brokenRow, 1000, 0, true)).body).toMatchObject({ status: 'playing' })
    expect((await save(asha, 'level:1', full, 1000, 0, true)).body).toMatchObject({ status: 'solved', best: { ms: 1000, hints: 0 } })
  })

  it('keeps later levels locked', async () => {
    expect((await open(asha, 'level:2')).status).toBe(403)
    expect((await save(asha, 'level:2', solutionOf(2))).status).toBe(403)
    await save(asha, 'level:1', solutionOf(1))
    expect((await open(asha, 'level:2')).status).toBe(200)
  })

  it('lets a player start at medium or hard, and leaves the skipped levels open', async () => {
    expect((await open(asha, 'level:12')).status).toBe(403)
    expect((await open(asha, 'level:31')).status).toBe(200)
    await save(asha, 'level:11', solutionOf(11))
    expect(await overview(asha)).toMatchObject({ level: 12, skipped: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] })
    expect((await open(asha, 'level:12')).status).toBe(200)
    expect((await open(asha, 'level:13')).status).toBe(403)
    await save(asha, 'level:5', solutionOf(5))
    expect((await overview(asha)).skipped).toEqual([1, 2, 3, 4, 6, 7, 8, 9, 10])
  })

  it('starts a player who knows the game further on, with the earlier levels open and unsolved', async () => {
    const ben = await signIn('ben@example.com')
    const setUp = (name: string, start: string) => rpc('rename', { p_token: ben, p_name: name, p_start: start })
    expect((await setUp('Ben', 'expert')).status).toBe(400)
    expect((await setUp('Ben', 'hard')).body).toEqual({ name: 'Ben' })
    expect(await overview(ben)).toMatchObject({ level: 31, skipped: Array.from({ length: 30 }, (_, i) => i + 1) })
    expect((await open(ben, 'level:17')).status).toBe(200)
    expect((await open(ben, 'level:32')).status).toBe(403)
    expect((await scores(ben)).players).toBe(0)
    await setUp('Benny', 'easy') // It is asked once.
    expect((await overview(ben)).level).toBe(31)
    expect((await overview(asha)).level).toBe(1)
  })

  it("keeps each player's games apart", async () => {
    const ben = await signIn('ben@example.com', 'Ben')
    await save(asha, 'level:1', solutionOf(1))
    expect((await overview(ben)).level).toBe(1)
    expect((await open(ben, 'level:1')).body).toBeNull()
    expect((await open(ben, 'level:2')).status).toBe(403)
  })

  it('brings back a half-finished board, and never runs the clock or the hints backwards', async () => {
    const half = level(1).givens.map((cell, i) => (i === level(1).givens.indexOf(0) ? solutionOf(1)[i] : cell))
    await save(asha, 'level:1', half, 9000, 2)
    await save(asha, 'level:1', half, 4000, 1)
    expect((await open(asha, 'level:1')).body).toEqual({
      key: 'level:1', board: text(half), elapsedMs: 9000, hintsUsed: 2, status: 'playing', best: null,
    })
  })

  it('refuses saves that are not a board, a time and a hint count', async () => {
    const good = { p_token: asha, p_key: 'level:1', p_board: text(level(1).givens), p_elapsed_ms: 1000, p_hints: 0, p_solved: false }
    expect((await rpc('save', good)).status).toBe(200)
    const bad = [{ p_board: '012' }, { p_board: '3'.repeat(36) }, { p_board: null }, { p_elapsed_ms: -1 }, { p_elapsed_ms: 2_000_000_001 }, { p_hints: -1 }, { p_hints: null }]
    for (const change of bad) expect((await rpc('save', { ...good, ...change })).status, JSON.stringify(change)).toBe(400)
    expect((await open(asha, 'level:0')).status).toBe(404)
    expect((await open(asha, 'level:100000')).status).toBe(404)
    expect((await open(asha, 'puzzle')).status).toBe(404)
  })

  it('only opens a daily puzzle within a day of now', async () => {
    expect((await open(asha, DAILY)).status).toBe(200)
    expect((await open(asha, 'daily:2026-12-24')).status).toBe(200)
    expect((await open(asha, 'daily:2026-12-25')).status).toBe(403)
    expect((await open(asha, 'daily:2026-12-21')).status).toBe(403)
    expect((await open(asha, 'daily:2026-02-30')).status).toBe(400)
    expect((await rpc('overview', { p_token: asha, p_today: '2026-12-26' })).status).toBe(403)
  })

  it('counts solved daily puzzles towards the streak', async () => {
    const daily = puzzleFor({ kind: 'daily', date: TODAY })
    await save(asha, DAILY, solveByLogic(daily)!, 5000)
    expect(await overview(asha)).toMatchObject({ daily: { status: 'solved', elapsedMs: 5000 }, streak: { current: 1, best: 1 } })
  })
})

describe('playing again', () => {
  let asha: string
  beforeEach(async () => void (asha = await signIn('asha@example.com', 'Asha')))
  const replay = (key: string, board = level(1).givens) => rpc('replay', { p_token: asha, p_key: key, p_board: text(board) })

  it('clears the board but keeps the best time and the next level', async () => {
    await save(asha, 'level:1', solutionOf(1), 5000, 1)
    expect((await replay('level:1')).body).toEqual({
      key: 'level:1', board: text(level(1).givens), elapsedMs: 0, hintsUsed: 0, status: 'playing', best: { ms: 5000, hints: 1 },
    })
    expect((await overview(asha)).level).toBe(2)
    expect((await scores(asha)).you).toMatchObject({ ms: 5000 })
  })

  it('replaces the best run only with a faster one', async () => {
    await save(asha, 'level:1', solutionOf(1), 5000, 1)
    await replay('level:1')
    expect((await save(asha, 'level:1', solutionOf(1), 7000, 0)).body).toMatchObject({ best: { ms: 5000, hints: 1 } })
    await replay('level:1')
    expect((await save(asha, 'level:1', solutionOf(1), 3000, 2)).body).toMatchObject({ best: { ms: 3000, hints: 2 } })
  })

  it('never lets a late save undo a solved game', async () => {
    await save(asha, 'level:1', solutionOf(1), 5000)
    expect((await save(asha, 'level:1', level(1).givens, 9000)).body).toMatchObject({ status: 'solved', elapsedMs: 5000 })
    expect((await open(asha, 'level:1')).body).toMatchObject({ status: 'solved', board: text(solutionOf(1)), best: { ms: 5000 } })
  })

  it('refuses unfinished levels and the daily puzzle', async () => {
    expect((await replay('level:1')).status).toBe(400)
    await save(asha, 'level:1', level(1).givens)
    expect((await replay('level:1')).status).toBe(400)
    await save(asha, DAILY, solveByLogic(puzzleFor({ kind: 'daily', date: TODAY }))!)
    expect((await replay(DAILY)).status).toBe(403)
  })
})

describe('scores', () => {
  it('ranks everyone by best time, by name and never by email', async () => {
    const asha = await signIn('asha@example.com', 'Asha')
    const ben = await signIn('ben@example.com', 'Ben')
    await save(asha, 'level:1', solutionOf(1), 9000, 1)
    await save(ben, 'level:1', solutionOf(1), 4000, 0)
    const seen = await scores(asha)
    expect(seen.top).toEqual([
      { rank: 1, name: 'Ben', ms: 4000, hints: 0, you: false },
      { rank: 2, name: 'Asha', ms: 9000, hints: 1, you: true },
    ])
    expect(seen.you).toEqual(seen.top[1])
    expect(seen.players).toBe(2)
    expect(JSON.stringify(seen)).not.toContain('example.com')
  })

  it('shows the top ten, and you even when you are below it', async () => {
    for (let i = 0; i < 10; i++) await save(await signIn(`p${i}@example.com`, `P${i}`), 'level:1', solutionOf(1), 1000 + i)
    const asha = await signIn('asha@example.com', 'Asha')
    await save(asha, 'level:1', solutionOf(1), 60_000)
    const seen = await scores(asha)
    expect(seen.top).toHaveLength(10)
    expect(seen.top.some((score) => score.you)).toBe(false)
    expect(seen.you).toMatchObject({ rank: 11, name: 'Asha' })
    expect(seen.players).toBe(11)
  })

  it('leaves out games that are not finished, and breaks ties by hints', async () => {
    const asha = await signIn('asha@example.com', 'Asha')
    const ben = await signIn('ben@example.com', 'Ben')
    await save(asha, 'level:1', level(1).givens)
    expect(await scores(asha)).toEqual({ top: [], you: null, players: 0 })
    await save(asha, 'level:1', solutionOf(1), 4000, 2)
    await save(ben, 'level:1', solutionOf(1), 4000, 0)
    expect((await scores(asha)).top.map((score) => score.name)).toEqual(['Ben', 'Asha'])
  })
})

it('answers only its own functions, like the real API', async () => {
  expect((await callRpc(db, 'tango_nope', {})).status).toBe(404)
  expect((await callRpc(db, 'pg_sleep', { p_seconds: 1 })).status).toBe(404)
  expect((await callRpc(db, 'tango_session', { 'p_token); DROP TABLE tango.players; --': 1 })).status).toBe(404)
  expect((await callRpc(db, 'tango_ping', {})).body).toBe(true)
})
