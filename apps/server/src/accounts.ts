import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { FIRST_LEVEL } from '@tango/shared/catalog'
import type { Difficulty } from '@tango/shared/generator'
import type { Friend, Player } from '@tango/shared/types'
import type { Database } from './database.ts'
import { RequestError } from './errors.ts'

const MINUTE = 60_000
const SESSION_LIFE_MS = 180 * 24 * 60 * MINUTE
const MAX_TRIES = 10
const TRIES_WINDOW_MS = 15 * MINUTE
const MAX_NAME = 24

export type SignedIn = Omit<Player, 'admin'> & { id: number; startLevel: number }

/** `admin` runs the guest list. Without one anyone may sign in, which only local development allows. */
type Options = { db: Database; admin: string | null; now?: () => number }

/**
 * Players sign in with their email and phone number. The first sign-in for an
 * email sets its number; after that the number has to match. An email is one
 * player: a different number does not make a second account.
 */
export class Accounts {
  readonly #db: Database
  readonly #admin: string | null
  readonly #now: () => number

  constructor({ db, admin, now = Date.now }: Options) {
    this.#db = db
    this.#admin = admin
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
    if (!matches || !(await this.#isInvited(email))) throw noMatch()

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
      `SELECT players.id, email, name, COALESCE(start_level, 1) AS "startLevel" FROM tango.sessions JOIN tango.players ON players.id = player_id
       WHERE token_hash = $1 AND expires_at > $2`,
      [hashToken(token), this.#now()],
    )
    return player && (await this.#isInvited(player.email)) ? player : null
  }

  async signOut(token: string | undefined) {
    if (token) await this.#db.query('DELETE FROM tango.sessions WHERE token_hash = $1', [hashToken(token)])
  }

  /** `start` is the difficulty a new player begins at. It is asked once, so a later answer changes nothing. */
  async rename(playerId: number, input: string, start = ''): Promise<string> {
    const name = input.replace(/[\p{C}\s]+/gu, ' ').trim()
    if (!name || name.length > MAX_NAME) throw new RequestError(400, `Pick a name of 1 to ${MAX_NAME} characters.`)
    if (start && !(start in FIRST_LEVEL)) throw new RequestError(400, 'Pick easy, medium or hard.')
    const startLevel = start ? FIRST_LEVEL[start as Difficulty] : null
    await this.#db.query(
      'UPDATE tango.players SET name = $1, start_level = COALESCE(start_level, $3::integer) WHERE id = $2',
      [name, playerId, startLevel],
    )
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

  isAdmin(email: string) {
    return email === this.#admin
  }

  /** Everyone who may sign in, the admin first. */
  async friends(): Promise<Friend[]> {
    const rows = await this.#db.query<{ email: string; name: string | null; joined: boolean }>(
      `SELECT invited.email, players.name, players.id IS NOT NULL AS joined
       FROM (SELECT email FROM tango.invites UNION SELECT $1::text WHERE $1 IS NOT NULL) AS invited
       LEFT JOIN tango.players ON players.email = invited.email ORDER BY invited.email`,
      [this.#admin],
    )
    const friends = rows.map((row) => ({ ...row, admin: this.isAdmin(row.email) }))
    return [...friends.filter((friend) => friend.admin), ...friends.filter((friend) => !friend.admin)]
  }

  async invite(input: string): Promise<void> {
    const email = normalEmail(input)
    if (!email) throw new RequestError(400, "That doesn't look like an email address.")
    await this.#db.query('INSERT INTO tango.invites (email) VALUES ($1) ON CONFLICT DO NOTHING', [email])
  }

  /** Signs them out at once. Their times stay on the leaderboards. */
  async removeInvite(input: string): Promise<void> {
    await this.#db.query('DELETE FROM tango.invites WHERE email = $1', [normalEmail(input)])
  }

  /** Read on every request, so removing someone takes effect at once. */
  async #isInvited(email: string): Promise<boolean> {
    if (this.#admin === null || this.isAdmin(email)) return true
    return (await this.#db.query('SELECT 1 FROM tango.invites WHERE email = $1', [email])).length > 0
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
