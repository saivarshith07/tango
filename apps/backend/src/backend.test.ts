import type { PGlite } from '@electric-sql/pglite'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { parseKey, puzzleFor } from '@tango/shared/catalog'
import { overviewOf, type PlayerProgress } from '@tango/shared/progress'
import { isSolved } from '@tango/shared/rules'
import { solveByLogic } from '@tango/shared/solver'
import type { Board, Friend, Scores } from '@tango/shared/types'
import { openLocal } from './localDatabase.ts'
import { callRpc, type Claims } from './rpc.ts'

const TODAY = '2026-12-23'
const DAILY = `daily:${TODAY}`
const level = (n: number) => puzzleFor({ kind: 'level', level: n })
const solutionOf = (n: number) => solveByLogic(level(n))!
const text = (board: Board) => board.join('')

let db: PGlite
let clock: number

beforeAll(async () => void (db = await openLocal()))

beforeEach(async () => {
  await db.exec('TRUNCATE tango.players, tango.games, tango.invites, tango.settings, auth.users CASCADE')
  clock = Date.parse(`${TODAY}T10:00:00Z`)
})

/** Calls a backend function as the website does: as `who`, at the test's own time. */
async function rpc(name: string, args: Record<string, unknown> = {}, who: Claims | null = null) {
  await db.query(`SELECT set_config('tango.test_now', $1, false)`, [String(clock)])
  return callRpc(db, `tango_${name}`, args, who)
}

const runBy = (email: string) => db.query('INSERT INTO tango.settings (admin_email) VALUES ($1)', [email])

/** Someone Supabase has signed in by emailed code. They may or may not be invited to Tango. */
async function verified(email: string, method = 'otp'): Promise<Claims> {
  const { rows } = await db.query<{ id: string }>(
    'INSERT INTO auth.users (email) VALUES ($1) ON CONFLICT (email) DO UPDATE SET email = excluded.email RETURNING id',
    [email],
  )
  return { sub: rows[0].id, email, role: 'authenticated', amr: [{ method }] }
}

/** A signed-in player, with a name when one is given. */
async function signIn(email: string, name?: string): Promise<Claims> {
  const who = await verified(email)
  expect((await rpc('session', {}, who)).body).toMatchObject({ invited: true })
  if (name) await rpc('rename', { p_name: name }, who)
  return who
}

/** `solved` is what the website works out from the puzzle, signs included. */
const save = (who: Claims, key: string, board: Board, elapsedMs = 1000, hints = 0, solved = isSolved(puzzleFor(parseKey(key)!), board)) =>
  rpc('save', { p_key: key, p_board: text(board), p_elapsed_ms: elapsedMs, p_hints: hints, p_solved: solved }, who)
const open = (who: Claims, key: string) => rpc('game', { p_key: key }, who)
const overview = async (who: Claims) => overviewOf((await rpc('overview', { p_today: TODAY }, who)).body as PlayerProgress, TODAY)
const scores = async (who: Claims, key = 'level:1') => (await rpc('scores', { p_key: key }, who)).body as Scores
const playerOf = async (who: Claims | null) => ((await rpc('session', {}, who)).body as { player: unknown }).player

describe('signing in', () => {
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

  it('blocks everything until you sign in', async () => {
    const deleted: Claims = { sub: '00000000-0000-0000-0000-00000000000d', email: 'asha@example.com', role: 'authenticated', amr: [{ method: 'otp' }] }
    for (const [name, args] of calls) {
      for (const who of [null, deleted]) expect((await rpc(name, args, who)).status, name).toBe(401)
    }
    expect((await rpc('session')).body).toEqual({ email: null, invited: false, player: null })
  })

  it('opens nothing to a password, which anyone can put on an address they do not own', async () => {
    const withPassword = await verified('asha@example.com', 'password')
    expect((await rpc('session', {}, withPassword)).body).toEqual({ email: null, invited: false, player: null })
    for (const [name, args] of calls) expect((await rpc(name, args, withPassword)).status, name).toBe(401)
    expect((await db.query('SELECT 1 FROM tango.players')).rows).toHaveLength(0)
  })

  it('makes a player the first time an invited person turns up', async () => {
    const asha = await verified('Asha@Example.com')
    expect((await rpc('session', {}, asha)).body).toEqual({
      email: 'asha@example.com', invited: true, player: { email: 'asha@example.com', name: null, admin: false },
    })
    await rpc('session', {}, asha)
    expect((await db.query('SELECT email FROM tango.players')).rows).toEqual([{ email: 'asha@example.com' }])
  })

  it('tells someone who is signed in but not invited so, and lets them do nothing', async () => {
    await runBy('asha@example.com')
    const stranger = await verified('stranger@example.com')
    expect((await rpc('session', {}, stranger)).body).toEqual({ email: 'stranger@example.com', invited: false, player: null })
    for (const [name, args] of calls) expect((await rpc(name, args, stranger)).status, name).toBe(401)
    expect((await db.query('SELECT 1 FROM tango.players')).rows).toHaveLength(0)
  })

  it('says whether an email is invited before any code is sent', async () => {
    await runBy('asha@example.com')
    const check = (email: string | null) => rpc('check_email', { p_email: email })
    expect((await check(' Asha@Example.com ')).body).toEqual({ invited: true })
    const stranger = await check('stranger@example.com')
    expect([stranger.status, stranger.body]).toEqual([403, expect.objectContaining({ message: expect.stringContaining("isn't invited") })])
    for (const bad of ['asha', '', null]) expect((await check(bad)).status).toBe(400)
  })

  it('tidies names and refuses empty or long ones', async () => {
    const asha = await signIn('asha@example.com')
    const rename = (name: string | null) => rpc('rename', { p_name: name }, asha)
    expect((await rename('  Asha \n K ')).body).toEqual({ name: 'Asha K' })
    for (const bad of [' \n ', 'x'.repeat(25), null]) expect((await rename(bad)).status).toBe(400)
    expect(await playerOf(asha)).toMatchObject({ name: 'Asha K' })
  })
})

describe('signing up', () => {
  const event = (email: string, provider = 'email') => ({ user: { email, app_metadata: { provider } } })
  const check = async (email: string, provider?: string) =>
    (await db.query<{ answer: unknown }>('SELECT public.tango_check_signup($1::jsonb) AS answer', [JSON.stringify(event(email, provider))])).rows[0].answer
  const refused = { error: { http_code: 403, message: 'not_invited' } }

  it('lets Supabase make a user only for someone on the list, signing up by emailed code', async () => {
    await runBy('asha@example.com')
    await rpc('invite', { p_email: 'ben@example.com' }, await signIn('asha@example.com'))
    expect([await check(' Asha@Example.com '), await check('ben@example.com')]).toEqual([{}, {}])
    expect(await check('stranger@example.com')).toEqual(refused)
    expect(await check('ben@example.com', 'google')).toEqual(refused)
  })

  it('stays shut when nobody runs the list, even though a copy on your own computer then lets everyone play', async () => {
    expect(await check('anyone@example.com')).toEqual(refused)
  })

  it("leaves everyone else to the other app's own check", async () => {
    await runBy('asha@example.com')
    await db.exec(`CREATE FUNCTION public.check_invite(event jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"asked": "the other app"}'::jsonb $$`)
    try {
      expect(await check('stranger@example.com')).toEqual({ asked: 'the other app' })
      expect(await check('asha@example.com')).toEqual({})
    } finally {
      await db.exec('DROP FUNCTION public.check_invite(jsonb)')
    }
  })

  it('cannot be called from the website', async () => {
    expect((await callRpc(db, 'tango_check_signup', { p_event: event('asha@example.com') })).status).toBe(404)
  })
})

describe('invites', () => {
  let admin: Claims
  beforeEach(async () => {
    await runBy('asha@example.com')
    admin = await signIn('asha@example.com', 'Asha')
  })
  const invite = (email: string, who = admin) => rpc('invite', { p_email: email }, who)

  it('lets only invited people in, once the admin adds them', async () => {
    const ben = await verified('ben@example.com')
    expect((await rpc('session', {}, ben)).body).toMatchObject({ invited: false })
    expect((await invite(' Ben@Example.com ')).body).toEqual([
      { email: 'asha@example.com', name: 'Asha', joined: true, admin: true, level: 1, solved: 0, lastPlayed: null },
      { email: 'ben@example.com', name: null, joined: false, admin: false, level: null, solved: 0, lastPlayed: null },
    ])
    expect((await rpc('session', {}, ben)).body).toMatchObject({ invited: true, player: { admin: false } })
    expect((await invite('ben')).status).toBe(400)
  })

  it('shuts a removed friend out at once, and keeps their times', async () => {
    await invite('ben@example.com')
    const ben = await signIn('ben@example.com', 'Ben')
    await save(ben, 'level:1', solutionOf(1), 3000)
    const left = (await rpc('remove_friend', { p_email: 'ben@example.com' }, admin)).body as Friend[]
    expect(left.map((friend) => friend.email)).toEqual(['asha@example.com'])
    expect((await open(ben, 'level:1')).status).toBe(401)
    expect((await rpc('session', {}, ben)).body).toMatchObject({ invited: false, player: null })
    expect((await scores(admin)).top.map((score) => score.name)).toEqual(['Ben'])
  })

  it('shows the admin how far each friend has got', async () => {
    await invite('ben@example.com')
    await invite('cara@example.com')
    const ben = await signIn('ben@example.com')
    await rpc('rename', { p_name: 'Ben', p_start: 'medium' }, ben)
    await save(ben, 'level:11', solutionOf(11))
    await save(ben, 'level:12', level(12).givens)
    await save(ben, DAILY, solveByLogic(puzzleFor({ kind: 'daily', date: TODAY }))!)
    await signIn('cara@example.com', 'Cara')
    const seen = (await rpc('friends', {}, admin)).body as Friend[]
    expect(seen.slice(1)).toEqual([
      { email: 'ben@example.com', name: 'Ben', joined: true, admin: false, level: 12, solved: 2, lastPlayed: expect.any(String) },
      { email: 'cara@example.com', name: 'Cara', joined: true, admin: false, level: 1, solved: 0, lastPlayed: null },
    ])
    expect(Number.isNaN(Date.parse(seen[1].lastPlayed!))).toBe(false)
  })

  it('can never lock the admin out', async () => {
    await rpc('remove_friend', { p_email: 'asha@example.com' }, admin)
    expect((await rpc('friends', {}, admin)).status).toBe(200)
  })

  it('keeps the list to the admin', async () => {
    await invite('ben@example.com')
    const ben = await signIn('ben@example.com')
    expect((await rpc('friends', {}, ben)).status).toBe(403)
    expect((await invite('cara@example.com', ben)).status).toBe(403)
    expect((await rpc('remove_friend', { p_email: 'asha@example.com' }, ben)).status).toBe(403)
    expect((await rpc('check_email', { p_email: 'cara@example.com' })).status).toBe(403)
    expect([await playerOf(admin), await playerOf(ben)]).toMatchObject([{ admin: true }, { admin: false }])
  })

  it('lets anyone in when nobody runs the list, which is only for a copy on your own computer', async () => {
    await db.exec('DELETE FROM tango.settings')
    expect(await playerOf(await verified('stranger@example.com'))).toMatchObject({ admin: false })
    expect((await rpc('friends', {}, admin)).status).toBe(403)
  })
})

describe('progress', () => {
  let asha: Claims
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
    const setUp = (name: string, start: string) => rpc('rename', { p_name: name, p_start: start }, ben)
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
    const good = { p_key: 'level:1', p_board: text(level(1).givens), p_elapsed_ms: 1000, p_hints: 0, p_solved: false }
    expect((await rpc('save', good, asha)).status).toBe(200)
    const bad = [{ p_board: '012' }, { p_board: '3'.repeat(36) }, { p_board: null }, { p_elapsed_ms: -1 }, { p_elapsed_ms: 2_000_000_001 }, { p_hints: -1 }, { p_hints: null }]
    for (const change of bad) expect((await rpc('save', { ...good, ...change }, asha)).status, JSON.stringify(change)).toBe(400)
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
    expect((await rpc('overview', { p_today: '2026-12-26' }, asha)).status).toBe(403)
  })

  it('counts solved daily puzzles towards the streak', async () => {
    const daily = puzzleFor({ kind: 'daily', date: TODAY })
    await save(asha, DAILY, solveByLogic(daily)!, 5000)
    expect(await overview(asha)).toMatchObject({ daily: { status: 'solved', elapsedMs: 5000 }, streak: { current: 1, best: 1 } })
  })
})

describe('playing again', () => {
  let asha: Claims
  beforeEach(async () => void (asha = await signIn('asha@example.com', 'Asha')))
  const replay = (key: string, board = level(1).givens) => rpc('replay', { p_key: key, p_board: text(board) }, asha)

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
  expect((await callRpc(db, 'tango_game', { 'p_key); DROP TABLE tango.players; --': 1 })).status).toBe(404)
  expect((await callRpc(db, 'tango_ping', {})).body).toBe(true)
})
