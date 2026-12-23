import { afterEach, describe, expect, it, vi } from 'vitest'
import { puzzleFor } from '@tango/shared/catalog'
import type { Hint } from '@tango/shared/hints'
import { solveByLogic } from '@tango/shared/solver'
import { EMPTY, MOON, SUN, type Board } from '@tango/shared/types'
import { ApiError, api, localToday, type Snapshot } from './api.ts'
import { daysAgo, formatTime, hintsLabel, initialsOf, nameFromEmail } from './format.ts'
import { gameReducer, startState, type GameAction, type GameState } from './gameReducer.ts'
import { isHome } from './route.ts'
import { Saver } from './saver.ts'
import { readToken, storeToken } from './session.ts'

const puzzle = puzzleFor({ kind: 'level', level: 1 })
const solution = solveByLogic(puzzle)!
const free = puzzle.givens.indexOf(EMPTY)
const given = puzzle.givens.findIndex((cell) => cell !== EMPTY)
const start = (board: Board = puzzle.givens) =>
  startState({ puzzle, game: { key: 'level:1', board, elapsedMs: 0, hintsUsed: 0, status: 'playing', best: null } })
const play = (state: GameState, ...actions: GameAction[]) => actions.reduce(gameReducer, state)

describe('game', () => {
  it('cycles a cell through sun, moon and empty', () => {
    const tap = { type: 'tap', cell: free } as const
    expect(play(start(), tap).board[free]).toBe(SUN)
    expect(play(start(), tap, tap).board[free]).toBe(MOON)
    expect(play(start(), tap, tap, tap).board[free]).toBe(EMPTY)
  })

  it('leaves given cells alone', () => {
    expect(play(start(), { type: 'tap', cell: given })).toEqual(start())
  })

  it('undoes moves, including a clear', () => {
    const tapped = play(start(), { type: 'tap', cell: free })
    expect(play(tapped, { type: 'undo' }).board).toEqual(puzzle.givens)
    const cleared = play(tapped, { type: 'clear' })
    expect(cleared.board).toEqual(puzzle.givens)
    expect(play(cleared, { type: 'undo' }).board).toEqual(tapped.board)
  })

  it('places a hint and counts it', () => {
    const hint = { cell: free, value: solution[free] as 1 | 2, rule: 'three' as const, because: [] }
    const state = play(start(), { type: 'hint', hint }, { type: 'applyHint' })
    expect(state).toMatchObject({ hint: null, hintsUsed: 1 })
    expect(state.board[free]).toBe(solution[free])
  })

  it('charges for a hint once per board', () => {
    const hint: Hint = { cell: free, value: SUN, rule: 'three', because: [] }
    const ask: GameAction = { type: 'hint', hint }
    const reopened = play(start(), ask, { type: 'closeHint' }, ask)
    expect(reopened).toMatchObject({ hintsUsed: 1, hint })
    expect(play(reopened, { type: 'tap', cell: free }, ask).hintsUsed).toBe(2)
  })

  it('is solved by the last right move, then stops accepting moves', () => {
    const almost = solution.map((cell, i) => (i === free ? EMPTY : cell))
    const taps = Array(solution[free]).fill({ type: 'tap', cell: free }) as GameAction[]
    const done = play(start(almost), ...taps)
    expect(done.solved).toBe(true)
    expect(play(done, { type: 'clear' })).toBe(done)
  })
})

describe('saver', () => {
  const snap = (elapsedMs: number): Snapshot => ({ board: [], elapsedMs, hintsUsed: 0 })

  it('sends one at a time and skips to the newest', async () => {
    const sent: number[] = []
    const release: (() => void)[] = []
    const status = vi.fn()
    const saver = new Saver((s) => new Promise<void>((done) => (sent.push(s.elapsedMs), release.push(done))), status)
    saver.queue(snap(1))
    saver.queue(snap(2))
    saver.queue(snap(3))
    expect(sent).toEqual([1])
    release[0]()
    await vi.waitFor(() => expect(sent).toEqual([1, 3]))
    release[1]()
    await vi.waitFor(() => expect(status.mock.calls).toEqual([['saved']]))
  })

  it('retries when the server is unreachable', async () => {
    const send = vi.fn().mockRejectedValueOnce(new ApiError(0, 'offline')).mockResolvedValue(null)
    const status = vi.fn()
    new Saver(send, status, 1).queue(snap(1))
    await vi.waitFor(() => expect(status.mock.calls).toEqual([['retrying'], ['saved']]))
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('does not retry a save the server refused', async () => {
    const send = vi.fn().mockRejectedValue(new ApiError(400, 'bad'))
    const status = vi.fn()
    new Saver(send, status, 1).queue(snap(1))
    await vi.waitFor(() => expect(status.mock.calls).toEqual([['refused']]))
    expect(send).toHaveBeenCalledTimes(1)
  })
})

it('formats times and dates', () => {
  expect([0, 65_000, 3_661_000].map(formatTime)).toEqual(['0:00', '1:05', '1:01:01'])
  expect(localToday(new Date(2027, 0, 5, 23, 59))).toBe('2027-01-05')
})

it('labels hints and shortens names', () => {
  expect([0, 1, 2].map(hintsLabel)).toEqual(['No hints', '1 hint', '2 hints'])
  expect(['Asha', 'asha k', 'Ana Maria Lopez', '😀 Sam'].map(initialsOf)).toEqual(['A', 'AK', 'AL', '😀S'])
})

it('says how long ago someone played, by calendar days', () => {
  const now = new Date(2027, 0, 10, 0, 30)
  const played = (day: number, hour: number, minute: number) => daysAgo(new Date(2027, 0, day, hour, minute).toISOString(), now)
  expect([played(10, 0, 5), played(9, 23, 55), played(5, 12, 0)]).toEqual(['today', 'yesterday', '5 days ago'])
})

it('suggests a name from an email', () => {
  const emails = ['asha.k+games@example.com', 'ben_lee92@example.com', 'sam@example.com', '123@example.com']
  expect(emails.map(nameFromEmail)).toEqual(['Asha K', 'Ben Lee', 'Sam', ''])
})

it('starts a half-finished board again when its puzzle has changed, and keeps the time', async () => {
  const stored = (board: Board) => ({ key: 'level:1', board: board.join(''), elapsedMs: 9000, hintsUsed: 1, status: 'playing', best: null })
  const open = async (board: Board) => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(stored(board))))
    return (await api.open('level:1')).game
  }
  const mine = puzzle.givens.map((cell, i) => (i === free ? SUN : cell))
  const fromAnOlderPuzzle = puzzle.givens.map((cell, i) => (i === given ? EMPTY : cell))
  expect(await open(mine)).toMatchObject({ board: mine, elapsedMs: 9000 })
  expect(await open(fromAnOlderPuzzle)).toMatchObject({ board: puzzle.givens, elapsedMs: 9000, hintsUsed: 1 })
  vi.unstubAllGlobals()
})

describe('login token', () => {
  afterEach(() => void vi.unstubAllGlobals())

  it('is kept in localStorage until sign out', () => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
      removeItem: (key: string) => kept.delete(key),
    })
    storeToken('abc')
    expect([...kept.values()]).toEqual(['abc'])
    expect(readToken()).toBe('abc')
    storeToken(null)
    expect(kept.size).toBe(0)
    expect(readToken()).toBeNull()
  })

  it('is removed on sign out even when the server cannot be reached', async () => {
    const kept = new Map([['tango.token', 'abc']])
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      removeItem: (key: string) => kept.delete(key),
    })
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')))
    await api.logout()
    expect(kept.size).toBe(0)
  })

  it('still works for this visit when storage is blocked', () => {
    const blocked = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    storeToken('abc')
    expect(readToken()).toBe('abc')
    expect(warn).toHaveBeenCalledOnce()
    storeToken(null)
    expect(readToken()).toBeNull()
  })
})

it('treats the levels page as home', () => {
  expect(['/', '/levels', '/levels/7', '/daily', '/name'].map(isHome)).toEqual([true, true, false, false, false])
})
