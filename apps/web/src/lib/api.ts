import type { Difficulty } from '@tango/shared/generator'
import type { Board, Friend, Game, Overview, Player, Puzzle, Scores } from '@tango/shared/types'
import { readToken, storeToken } from './session.ts'

export type OpenGame = { puzzle: Puzzle; game: Game }
export type FoundEmail = { known: boolean; name: string | null; admin: boolean }
export type Snapshot = { board: Board; elapsedMs: number; hintsUsed: number }

/** `status` is 0 when the server could not be reached. */
export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = readToken()
  const headers = { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }
  let response: Response
  try {
    response = await fetch(`/api${path}`, { headers, ...init })
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection.")
  }
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null
  if (!response.ok || body === null) {
    throw new ApiError(response.status, body?.error ?? 'The server had a problem. Try again.')
  }
  return body
}

export const api = {
  session: () => request<{ player: Player | null }>('/session'),
  /** Whether an invited email has an account yet. */
  checkEmail: (email: string) => request<FoundEmail>('/login/check', { method: 'POST', body: JSON.stringify({ email }) }),
  /** `setup` comes with a new player's first sign-in. For the admin, `phone` carries their password. */
  login: async (email: string, phone: string, setup?: { name: string; start: Difficulty }) => {
    const body = JSON.stringify({ email, phone, ...setup })
    storeToken((await request<{ token: string }>('/login', { method: 'POST', body })).token)
  },
  /** Always signs this browser out. If the server can't be told, its copy of the login just runs out. */
  logout: async () => {
    await request('/logout', { method: 'POST' }).catch(() => {})
    storeToken(null)
  },
  /** `start` is only sent on the first visit. */
  rename: (name: string, start?: Difficulty) => request('/me', { method: 'PUT', body: JSON.stringify({ name, start }) }),
  friends: () => request<Friend[]>('/friends'),
  invite: (email: string) => request<Friend[]>('/friends', { method: 'POST', body: JSON.stringify({ email }) }),
  removeFriend: (email: string) => request<Friend[]>('/friends/remove', { method: 'POST', body: JSON.stringify({ email }) }),
  overview: () => request<Overview>(`/overview?today=${localToday()}`),
  open: (key: string) => request<OpenGame>(`/games/${key}`),
  replay: (key: string) => request<OpenGame>(`/games/${key}/replay`, { method: 'POST' }),
  scores: (key: string) => request<Scores>(`/games/${key}/scores`),
  save: (key: string, snapshot: Snapshot) =>
    request<Game>(`/games/${key}`, { method: 'PUT', body: JSON.stringify(snapshot), keepalive: true }),
}

/** The player's own calendar day, not UTC. */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : 'Something went wrong. Try again.'
