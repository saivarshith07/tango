import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import type { Player } from '@tango/shared/types'
import { claimSoloGames, transaction } from './database.ts'
import { RequestError } from './errors.ts'
import { RateLimiter } from './rateLimiter.ts'

const MINUTE = 60_000
const SESSION_LIFE_MS = 180 * 24 * 60 * MINUTE
const MAX_NAME = 24

export type SignedIn = Player & { id: number }

/** `invited` is null when anyone may sign in, which only local development allows. */
type Options = { db: DatabaseSync; invited: Set<string> | null; now?: () => number }

/**
 * Players sign in with their email and phone number. The first sign-in for an
 * email sets its number; after that the number has to match.
 */
export class Accounts {
  readonly #db: DatabaseSync
  readonly #invited: Set<string> | null
  readonly #now: () => number
  readonly #triesPerEmail = new RateLimiter(10, 15 * MINUTE)

  constructor({ db, invited, now = Date.now }: Options) {
    this.#db = db
    this.#invited = invited
    this.#now = now
  }

  /** Returns a new session token, creating the player on their first visit. */
  async signIn(emailInput: string, phoneInput: string): Promise<string> {
    const email = normalEmail(emailInput)
    if (!email) throw new RequestError(400, "That doesn't look like an email address.")
    const phone = normalPhone(phoneInput)
    if (!phone) throw new RequestError(400, "That doesn't look like a phone number.")
    if (!this.#triesPerEmail.allow(email, this.#now())) {
      throw new RequestError(429, 'Too many tries for that email. Wait 15 minutes.')
    }

    const known = this.#db.prepare('SELECT phone_hash FROM players WHERE email = ?').get(email)?.phone_hash
    const matches = known ? await isSamePhone(phone, String(known)) : true
    const phoneHash = known ? String(known) : await hashPhone(phone)
    if (!matches || !this.#isInvited(email)) throw noMatch()

    const token = randomBytes(32).toString('hex')
    transaction(this.#db, () => {
      const added = this.#db
        .prepare('INSERT INTO players (email, phone_hash) VALUES (?, ?) ON CONFLICT DO NOTHING')
        .run(email, phoneHash)
      if (added.changes) claimSoloGames(this.#db, Number(added.lastInsertRowid))
      else if (!known) this.#setFirstPhone(email, phoneHash)
      this.#db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(this.#now())
      this.#db
        .prepare('INSERT INTO sessions (token_hash, player_id, expires_at) SELECT ?, id, ? FROM players WHERE email = ?')
        .run(hashToken(token), this.#now() + SESSION_LIFE_MS, email)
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
      .get(hashToken(token), this.#now()) as SignedIn | undefined
    return row && this.#isInvited(row.email) ? { ...row } : null
  }

  signOut(token: string | undefined) {
    if (token) this.#db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token))
  }

  rename(playerId: number, input: string): string {
    const name = input.replace(/[\p{C}\s]+/gu, ' ').trim()
    if (!name || name.length > MAX_NAME) throw new RequestError(400, `Pick a name of 1 to ${MAX_NAME} characters.`)
    this.#db.prepare('UPDATE players SET name = ? WHERE id = ?').run(name, playerId)
    return name
  }

  /** Refuses if someone else set the number while this sign-in was being checked. */
  #setFirstPhone(email: string, phoneHash: string) {
    const set = this.#db
      .prepare('UPDATE players SET phone_hash = ? WHERE email = ? AND phone_hash IS NULL')
      .run(phoneHash, email)
    if (!set.changes) throw noMatch()
  }

  #isInvited(email: string) {
    return this.#invited === null || this.#invited.has(email)
  }
}

export function normalEmail(input: string): string | null {
  const email = input.trim().toLowerCase()
  return email.length <= 254 && /^[^\s@,<>"]+@[^\s@,<>"]+\.[^\s@,<>"]+$/.test(email) ? email : null
}

/** Keeps the last 10 digits, so +91 98765 43210, 098765 43210 and 9876543210 are the same number. */
export function normalPhone(input: string): string | null {
  if (!/^[\d\s()+.-]+$/.test(input)) return null
  const digits = input.replace(/\D/g, '').replace(/^0+/, '')
  return digits.length >= 7 && digits.length <= 15 ? digits.slice(-10) : null
}

/** One message for a wrong number and an uninvited email, so the guest list stays private. */
const noMatch = () =>
  new RequestError(401, "That email and phone number don't match, or the email isn't invited.")

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

// Phone numbers are easy to guess in bulk, so they get a slow, salted hash.
const slowHash = promisify<string, Buffer, number, Buffer>(scrypt)

async function hashPhone(phone: string): Promise<string> {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await slowHash(phone, salt, 32)).toString('hex')}`
}

async function isSamePhone(phone: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'))
  return timingSafeEqual(await slowHash(phone, salt, 32), hash)
}
