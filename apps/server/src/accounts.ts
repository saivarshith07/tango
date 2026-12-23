import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Player } from '@tango/shared/types'
import { claimSoloGames, transaction } from './database.ts'
import { RequestError } from './errors.ts'
import type { Mailer } from './mailer.ts'
import { RateLimiter } from './rateLimiter.ts'

const MINUTE = 60_000
const CODE_LIFE_MS = 10 * MINUTE
const MAX_TRIES = 5
const SESSION_LIFE_MS = 180 * 24 * 60 * MINUTE
const MAX_NAME = 24

export type SignedIn = Player & { id: number }

/** `invited` is null when anyone may sign in, which only local development allows. */
type Options = { db: DatabaseSync; mailer: Mailer; invited: Set<string> | null; now?: () => number }

export class Accounts {
  readonly #db: DatabaseSync
  readonly #mailer: Mailer
  readonly #invited: Set<string> | null
  readonly #now: () => number
  readonly #codesPerEmail = new RateLimiter(5, 60 * MINUTE)

  constructor({ db, mailer, invited, now = Date.now }: Options) {
    this.#db = db
    this.#mailer = mailer
    this.#invited = invited
    this.#now = now
  }

  /** Answers the same way whether or not the email is invited, so the guest list stays private. */
  async sendCode(input: string): Promise<void> {
    const email = normalEmail(input)
    if (!email) throw new RequestError(400, "That doesn't look like an email address.")
    if (!this.#codesPerEmail.allow(email, this.#now())) {
      throw new RequestError(429, 'Too many codes for that email. Try again in an hour.')
    }
    if (!this.#isInvited(email)) return

    const code = String(randomInt(1_000_000)).padStart(6, '0')
    this.#db
      .prepare('INSERT OR REPLACE INTO login_codes (email, code_hash, expires_at) VALUES (?, ?, ?)')
      .run(email, hash(email + code), this.#now() + CODE_LIFE_MS)
    try {
      await this.#mailer.send(email, `${code} is your Tango code`, `Your Tango code is ${code}. It works for 10 minutes.`)
    } catch (error) {
      console.error('Could not send a login code:', error)
      throw new RequestError(502, "We couldn't send the email. Try again in a minute.")
    }
  }

  /** Returns a new session token, creating the player on their first visit. */
  verify(input: string, code: string): string {
    const email = normalEmail(input)
    const row = email && this.#db.prepare('SELECT * FROM login_codes WHERE email = ?').get(email)
    const usable = row && Number(row.expires_at) > this.#now() && Number(row.tries) < MAX_TRIES
    if (!email || !usable || !this.#isInvited(email)) throw wrongCode()

    this.#db.prepare('UPDATE login_codes SET tries = tries + 1 WHERE email = ?').run(email)
    if (!sameHash(hash(email + code.trim()), String(row.code_hash))) throw wrongCode()

    const token = randomBytes(32).toString('hex')
    transaction(this.#db, () => {
      this.#db.prepare('DELETE FROM login_codes WHERE email = ? OR expires_at < ?').run(email, this.#now())
      this.#db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(this.#now())
      const added = this.#db.prepare('INSERT INTO players (email) VALUES (?) ON CONFLICT DO NOTHING').run(email)
      if (added.changes) claimSoloGames(this.#db, Number(added.lastInsertRowid))
      this.#db
        .prepare('INSERT INTO sessions (token_hash, player_id, expires_at) SELECT ?, id, ? FROM players WHERE email = ?')
        .run(hash(token), this.#now() + SESSION_LIFE_MS, email)
    })
    return token
  }

  /** Taking an email off the guest list ends its sessions too. */
  playerFor(token: string | undefined): SignedIn | null {
    if (!token) return null
    const row = this.#db
      .prepare(
        `SELECT players.id, email, name FROM sessions JOIN players ON players.id = player_id
         WHERE token_hash = ? AND expires_at > ?`,
      )
      .get(hash(token), this.#now()) as SignedIn | undefined
    return row && this.#isInvited(row.email) ? { ...row } : null
  }

  signOut(token: string | undefined) {
    if (token) this.#db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash(token))
  }

  rename(playerId: number, input: string): string {
    const name = input.replace(/[\p{C}\s]+/gu, ' ').trim()
    if (!name || name.length > MAX_NAME) throw new RequestError(400, `Pick a name of 1 to ${MAX_NAME} characters.`)
    this.#db.prepare('UPDATE players SET name = ? WHERE id = ?').run(name, playerId)
    return name
  }

  #isInvited(email: string) {
    return this.#invited === null || this.#invited.has(email)
  }
}

export function normalEmail(input: string): string | null {
  const email = input.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@,<>"]+@[^\s@,<>"]+\.[^\s@,<>"]+$/.test(email) ? email : null
}

const wrongCode = () => new RequestError(401, 'That code is wrong or has expired.')
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
const sameHash = (a: string, b: string) => timingSafeEqual(Buffer.from(a), Buffer.from(b))
