import { parseKey, puzzleFor } from '@tango/shared/catalog'
import type { Difficulty } from '@tango/shared/generator'
import { overviewOf, type PlayerProgress } from '@tango/shared/progress'
import { isSolved, respectsGivens } from '@tango/shared/rules'
import type { Board, Friend, Game, Overview, Player, Puzzle, Scores } from '@tango/shared/types'
import { db } from './backend.ts'

export type OpenGame = { puzzle: Puzzle; game: Game }
export type Snapshot = { board: Board; elapsedMs: number; hintsUsed: number }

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

const NOT_INVITED = "This email isn't invited. Ask the person who runs Tango to add it."

/** Calls one of the backend's `tango_` functions as whoever is signed in. */
async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error, status } = await db.rpc(`tango_${name}`, args)
  if (!error) return data as T
  if (!status) throw new ApiError(0, "Can't reach the server. Check your connection.")
  // Only messages the backend wrote for players are shown; anything else is the database talking.
  const written = error.code?.startsWith('PT')
  throw new ApiError(written ? Number(error.code.slice(2)) : status, written ? error.message : 'The server had a problem. Try again.')
}

type AuthFailure = { name?: string; message: string; status?: number; code?: string }

/** Says what went wrong with a code, in words for the player. */
function signInFailure(error: AuthFailure): ApiError {
  if (error.name === 'AuthRetryableFetchError' && !error.status) return new ApiError(0, "Can't reach the server. Check your connection.")
  if (error.message.includes('not_invited')) return new ApiError(403, NOT_INVITED)
  if (error.code === 'otp_expired') return new ApiError(401, 'That code is wrong or too old. Use the newest email, or send a new code.')
  if (error.code?.endsWith('rate_limit')) return new ApiError(429, 'Too many tries. Wait a minute, then try again.')
  return new ApiError(error.status ?? 500, 'Something went wrong. Please try again.')
}

/** `signedIn` with `invited` false is someone whose email is not on the list. */
export type Session = { signedIn: boolean; email: string | null; invited: boolean; player: Player | null }

const puzzleOf = (key: string): Puzzle => {
  const ref = parseKey(key)
  if (!ref) throw new ApiError(404, 'There is no such puzzle.')
  return puzzleFor(ref)
}

const toGame = (stored: StoredGame): Game => ({ ...stored, board: [...stored.board].map(Number) as Board })

export const api = {
  session: async (): Promise<Session> => {
    const { data } = await db.auth.getSession()
    if (!data.session) return { signedIn: false, email: null, invited: false, player: null }
    return { signedIn: true, ...(await call<Omit<Session, 'signedIn'>>('session')) }
  },
  /** Emails a sign-in code. Someone who isn't invited is told so here, and gets no email. */
  sendCode: async (email: string) => {
    await call('check_email', { p_email: email })
    const { error } = await db.auth.signInWithOtp({ email: email.trim() })
    if (error) throw signInFailure(error)
  },
  logIn: async (email: string, code: string) => {
    const { error } = await db.auth.verifyOtp({ email: email.trim(), token: code, type: 'email' })
    if (error) throw signInFailure(error)
  },
  /** Only this device; the person stays signed in on their others. It works offline too. */
  logout: async () => {
    await db.auth.signOut({ scope: 'local' })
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
    return toGame(await call<StoredGame>('save', args))
  },
}

/** The player's own calendar day, not UTC. */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Something went wrong. Try again.'
