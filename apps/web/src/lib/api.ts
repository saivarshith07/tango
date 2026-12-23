import { parseKey, puzzleFor } from '@tango/shared/catalog'
import type { Difficulty } from '@tango/shared/generator'
import { overviewOf, type PlayerProgress } from '@tango/shared/progress'
import { isSolved, respectsGivens } from '@tango/shared/rules'
import type { Board, Friend, Game, Overview, Player, Puzzle, Scores } from '@tango/shared/types'
import { readToken, storeToken } from './session.ts'

export type OpenGame = { puzzle: Puzzle; game: Game }
export type Snapshot = { board: Board; elapsedMs: number; hintsUsed: number }
export type FoundEmail = { known: boolean; name: string | null; admin: boolean }

/** The backend keeps a board as 36 digits. */
type StoredGame = Omit<Game, 'board'> & { board: string }

/** `status` is 0 when the backend could not be reached. */
export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Online these point at Supabase. Left empty, calls go to the stand-in that `npm run dev` starts. */
const BACKEND: string = import.meta.env?.VITE_SUPABASE_URL ?? ''
const KEY: string = import.meta.env?.VITE_SUPABASE_KEY ?? ''

/** Calls one of the backend's `tango_` functions. `withToken` adds the login token as `p_token`. */
async function call<T>(name: string, args: Record<string, unknown> = {}, { withToken = true, keepalive = false } = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${BACKEND}/rest/v1/rpc/tango_${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(KEY && { apikey: KEY }) },
      body: JSON.stringify(withToken ? { p_token: readToken(), ...args } : args),
      keepalive,
    })
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.")
  }
  const body = (await response.json().catch(() => undefined)) as (T & { code?: string; message?: string }) | undefined
  if (response.ok && body !== undefined) return body
  // Only messages the backend wrote for players are shown; anything else is the database talking.
  const written = body?.code === undefined || body.code.startsWith('PT')
  throw new ApiError(response.status, (written && body?.message) || 'The server had a problem. Try again.')
}

const puzzleOf = (key: string): Puzzle => {
  const ref = parseKey(key)
  if (!ref) throw new ApiError(404, 'There is no such puzzle.')
  return puzzleFor(ref)
}

const toGame = (stored: StoredGame): Game => ({ ...stored, board: [...stored.board].map(Number) as Board })

export const api = {
  session: async (): Promise<{ player: Player | null }> => (readToken() ? call('session') : { player: null }),
  /** Whether an invited email has an account yet. */
  checkEmail: (email: string) => call<FoundEmail>('check_email', { p_email: email }, { withToken: false }),
  /** `secret` is a friend's phone number or the admin's password. `setup` comes with a new player's first sign-in. */
  login: async (email: string, secret: string, setup?: { name: string; start: Difficulty }) => {
    const args = { p_email: email, p_secret: secret, p_name: setup?.name, p_start: setup?.start }
    const { token } = await call<{ token?: string }>('sign_in', args, { withToken: false })
    if (!token) throw new ApiError(401, "That didn't work. Check what you typed and try again.")
    storeToken(token)
  },
  /** Always signs this browser out. If the backend can't be told, its copy of the login just runs out. */
  logout: async () => {
    await call('sign_out').catch(() => {})
    storeToken(null)
  },
  /** `start` is only sent on the first visit. */
  rename: (name: string, start?: Difficulty) => call('rename', { p_name: name, p_start: start }),
  friends: () => call<Friend[]>('friends'),
  invite: (email: string) => call<Friend[]>('invite', { p_email: email }),
  removeFriend: (email: string) => call<Friend[]>('remove_friend', { p_email: email }),
  overview: async (): Promise<Overview> => {
    const today = localToday()
    return overviewOf(await call<PlayerProgress>('overview', { p_today: today }), today)
  },
  /** The puzzle is built here from its key; the backend only keeps the player's progress on it. */
  open: async (key: string): Promise<OpenGame> => {
    const puzzle = puzzleOf(key)
    const stored = await call<StoredGame | null>('game', { p_key: key })
    const fresh: Game = { key, board: puzzle.givens, elapsedMs: 0, hintsUsed: 0, status: 'playing', best: null }
    const game = stored ? toGame(stored) : fresh
    // A puzzle changes if its difficulty is retuned. A board half-filled for the old one starts again, keeping its time.
    const stale = game.status === 'playing' && !respectsGivens(puzzle, game.board)
    return { puzzle, game: stale ? { ...game, board: puzzle.givens } : game }
  },
  replay: async (key: string): Promise<OpenGame> => {
    const puzzle = puzzleOf(key)
    return { puzzle, game: toGame(await call<StoredGame>('replay', { p_key: key, p_board: puzzle.givens.join('') })) }
  },
  scores: (key: string) => call<Scores>('scores', { p_key: key }),
  save: async (key: string, { board, elapsedMs, hintsUsed }: Snapshot): Promise<Game> => {
    const args = { p_key: key, p_board: board.join(''), p_elapsed_ms: elapsedMs, p_hints: hintsUsed, p_solved: isSolved(puzzleOf(key), board) }
    return toGame(await call<StoredGame>('save', args, { keepalive: true }))
  },
}

/** The player's own calendar day, not UTC. */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Something went wrong. Try again.'
