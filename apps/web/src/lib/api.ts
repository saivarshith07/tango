import type { Board, Game, Overview, Player, Puzzle, Scores } from '@tango/shared/types'

export type OpenGame = { puzzle: Puzzle; game: Game }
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
  let response: Response
  try {
    response = await fetch(`/api${path}`, { headers: { 'content-type': 'application/json' }, ...init })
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
  sendCode: (email: string) => request('/login/code', { method: 'POST', body: JSON.stringify({ email }) }),
  login: (email: string, code: string) => request('/login', { method: 'POST', body: JSON.stringify({ email, code }) }),
  logout: () => request('/logout', { method: 'POST' }),
  rename: (name: string) => request('/me', { method: 'PUT', body: JSON.stringify({ name }) }),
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
