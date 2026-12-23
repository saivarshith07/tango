import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { Player } from '@tango/shared/types'
import type { Database } from './database.ts'
import { RequestError } from './errors.ts'

const MINUTE = 60_000
const SESSION_LIFE_MS = 180 * 24 * 60 * MINUTE
const MAX_TRIES = 10
const TRIES_WINDOW_MS = 15 * MINUTE
const MAX_NAME = 24

export type SignedIn = Player & { id: number }

/** `invited` is null when anyone may sign in, which only local development allows. */
type Options = { db: Database; invited: Set<string> | null; now?: () => number }

/**
 * Players sign in with their email and phone number. The first sign-in for an
 * email sets its number; after that the number has to match.
 */
export class Accounts {
  readonly #db: Database
  readonly #invited: Set<string> | null
  readonly #now: () => number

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
    if ((await this.#countTry(email)) > MAX_TRIES) {
      throw new RequestError(429, 'Too many tries for that email. Wait 15 minutes.')
    }

    const [player] = await this.#db.query<{ phone_hash: string | null }>(
      'SELECT phone_hash FROM tango.players WHERE email = $1',
      [email],
    )
    const known = player?.phone_hash
    const matches = known ? await isSamePhone(phone, known) : true
    const phoneHash = known ?? (await hashPhone(phone))
    if (!matches || !this.#isInvited(email)) throw noMatch()

    const token = randomBytes(32).toString('hex')
    await this.#db.transaction(async (db) => {
      const added = await db.query(
        'INSERT INTO tango.players (email, phone_hash) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING id',
        [email, phoneHash],
      )
      if (!added.length && !known) {
        // Refuses if someone else set the number while this sign-in was being checked.
        const set = await db.query(
          'UPDATE tango.players SET phone_hash = $1 WHERE email = $2 AND phone_hash IS NULL RETURNING id',
          [phoneHash, email],
        )
        if (!set.length) throw noMatch()
      }
      await db.query('DELETE FROM tango.sessions WHERE expires_at < $1', [this.#now()])
      await db.query(
        `INSERT INTO tango.sessions (token_hash, player_id, expires_at)
         SELECT $1, id, $2 FROM tango.players WHERE email = $3`,
        [hashToken(token), this.#now() + SESSION_LIFE_MS, email],
      )
    })
    return token
  }

  /** Taking an email off the guest list ends its sessions too. */
  async playerFor(token: string | undefined): Promise<SignedIn | null> {
    if (!token) return null
    const [player] = await this.#db.query<SignedIn>(
      `SELECT players.id, email, name FROM tango.sessions JOIN tango.players ON players.id = player_id
       WHERE token_hash = $1 AND expires_at > $2`,
      [hashToken(token), this.#now()],
    )
    return player && this.#isInvited(player.email) ? player : null
  }

  async signOut(token: string | undefined) {
    if (token) await this.#db.query('DELETE FROM tango.sessions WHERE token_hash = $1', [hashToken(token)])
  }

  async rename(playerId: number, input: string): Promise<string> {
    const name = input.replace(/[\p{C}\s]+/gu, ' ').trim()
    if (!name || name.length > MAX_NAME) throw new RequestError(400, `Pick a name of 1 to ${MAX_NAME} characters.`)
    await this.#db.query('UPDATE tango.players SET name = $1 WHERE id = $2', [name, playerId])
    return name
  }

  /** Counted in the database, because a host may run several copies of the server at once. */
  async #countTry(email: string): Promise<number> {
    await this.#db.query('DELETE FROM tango.login_tries WHERE started_at <= $1', [this.#now() - TRIES_WINDOW_MS])
    const [{ tries }] = await this.#db.query<{ tries: number }>(
      `INSERT INTO tango.login_tries (email, tries, started_at) VALUES ($1, 1, $2)
       ON CONFLICT (email) DO UPDATE SET tries = login_tries.tries + 1 RETURNING tries`,
      [email, this.#now()],
    )
    return tries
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
