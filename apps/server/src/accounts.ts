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
const MIN_PASSWORD = 8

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

  /** The first step of signing in: says whether this email has an account yet. Refuses emails that aren't invited. */
  async lookUp(emailInput: string): Promise<{ known: boolean; name: string | null; admin: boolean }> {
    const email = await this.#invitedEmail(emailInput)
    const [player] = await this.#db.query<{ name: string | null; phone_hash: string | null }>(
      'SELECT name, phone_hash FROM tango.players WHERE email = $1',
      [email],
    )
    return { known: Boolean(player?.phone_hash), name: player?.name ?? null, admin: this.isAdmin(email) }
  }

  /**
   * Returns a new session token. A first sign-in creates the player, with the
   * name and starting difficulty from `setup` when the sign-in page sent them.
   * The admin can change who plays, so in place of a phone number they give a password.
   */
  async signIn(emailInput: string, phoneInput: string, setup?: { name: string; start: string }): Promise<string> {
    const email = await this.#invitedEmail(emailInput)
    const phone = this.isAdmin(email) ? passwordOf(phoneInput) : normalPhone(phoneInput)
    if (!phone) throw new RequestError(400, "That doesn't look like a phone number.")
    if ((await this.#countTry(email)) > MAX_TRIES) {
      throw new RequestError(429, 'Too many tries for that email. Wait 15 minutes.')
    }

    const [player] = await this.#db.query<{ phone_hash: string | null }>(
      'SELECT phone_hash FROM tango.players WHERE email = $1',
      [email],
    )
    const known = player?.phone_hash
    if (known && !(await isSamePhone(phone, known))) throw this.isAdmin(email) ? wrongPassword() : wrongPhone()
    const fresh = known
      ? null
      : { phoneHash: await hashPhone(phone), name: setup ? tidyName(setup.name) : null, startLevel: startLevelOf(setup?.start) }

    const token = randomBytes(32).toString('hex')
    await this.#db.transaction(async (db) => {
      if (fresh) {
        const values = [email, fresh.phoneHash, fresh.name, fresh.startLevel]
        const added = await db.query(
          `INSERT INTO tango.players (email, phone_hash, name, start_level) VALUES ($1, $2, $3, $4::integer)
           ON CONFLICT DO NOTHING RETURNING id`,
          values,
        )
        // Someone whose number was cleared sets a new one. Refuses if another sign-in set it a moment ago.
        const reset = added.length
          ? added
          : await db.query(
              `UPDATE tango.players SET phone_hash = $2, name = COALESCE($3, name),
                 start_level = COALESCE(start_level, $4::integer)
               WHERE email = $1 AND phone_hash IS NULL RETURNING id`,
              values,
            )
        if (!reset.length) throw wrongPhone()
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
    const name = tidyName(input)
    await this.#db.query(
      'UPDATE tango.players SET name = $1, start_level = COALESCE(start_level, $3::integer) WHERE id = $2',
      [name, playerId, startLevelOf(start)],
    )
    return name
  }

  async #invitedEmail(input: string): Promise<string> {
    const email = normalEmail(input)
    if (!email) throw new RequestError(400, "That doesn't look like an email address.")
    if (!(await this.#isInvited(email))) {
      throw new RequestError(403, "This email isn't invited. Ask the person who runs Tango to add it.")
    }
    return email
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

const wrongPhone = () => new RequestError(401, "That phone number doesn't match this email.")

const wrongPassword = () => new RequestError(401, "That password isn't right.")

function passwordOf(input: string): string {
  if (input.length < MIN_PASSWORD || input.length > 72) {
    throw new RequestError(400, `Use a password of at least ${MIN_PASSWORD} characters.`)
  }
  return input
}

function tidyName(input: string): string {
  const name = input.replace(/[\p{C}\s]+/gu, ' ').trim()
  if (!name || name.length > MAX_NAME) throw new RequestError(400, `Pick a name of 1 to ${MAX_NAME} characters.`)
  return name
}

function startLevelOf(start = ''): number | null {
  if (start && !(start in FIRST_LEVEL)) throw new RequestError(400, 'Pick easy, medium or hard.')
  return start ? FIRST_LEVEL[start as Difficulty] : null
}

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
