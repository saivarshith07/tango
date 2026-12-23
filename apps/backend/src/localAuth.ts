import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto'
import type { PGlite } from '@electric-sql/pglite'
import type { Answer, Claims } from './rpc.ts'

/** Not a secret: tokens signed with it only open the copy on this computer. */
const SIGNING_KEY = 'tango-on-this-computer'
const HOUR_S = 3600

type User = { id: string; email: string }

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
const sign = (text: string) => createHmac('sha256', SIGNING_KEY).update(text).digest('base64url')
const refuse = (status: number, error_code: string, msg: string): Answer => ({ status, body: { code: status, error_code, msg } })

/** The claims in a token this stand-in issued, or null when it is missing, forged or too old. */
export function claimsOf(token: string | undefined): Claims | null {
  const [head, payload, signature] = (token ?? '').split('.')
  if (!head || !payload || !signature) return null
  const expected = sign(`${head}.${payload}`)
  if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Claims & { exp: number }
  return claims.exp > Date.now() / 1000 ? claims : null
}

/**
 * Stands in for Supabase's sign-in service on your own computer: the same few addresses, and codes shown in
 * the terminal where a real one would be emailed. `fixedCode` is for trying the site without reading them.
 */
export class LocalAuth {
  readonly #db: PGlite
  readonly #fixedCode: string | undefined
  readonly #codes = new Map<string, string>()

  constructor(db: PGlite, fixedCode?: string) {
    this.#db = db
    this.#fixedCode = fixedCode
  }

  async handle(method: string, path: string, body: Record<string, unknown>, bearer: string | undefined): Promise<Answer> {
    const email = String(body.email ?? '').trim().toLowerCase()
    if (method === 'POST' && path === '/auth/v1/otp') return this.#sendCode(email)
    if (method === 'POST' && path === '/auth/v1/verify') return this.#checkCode(email, String(body.token ?? ''))
    if (method === 'POST' && path.startsWith('/auth/v1/token')) return this.#refresh(String(body.refresh_token ?? ''))
    const claims = claimsOf(bearer)
    if (!claims) return refuse(401, 'no_authorization', 'Not signed in')
    if (method === 'GET' && path === '/auth/v1/user') return { status: 200, body: userJson({ id: claims.sub, email: claims.email }) }
    if (method === 'POST' && path.startsWith('/auth/v1/logout')) {
      await this.#db.query('DELETE FROM auth.refresh_tokens WHERE user_id = $1', [claims.sub])
      return { status: 204, body: null }
    }
    return refuse(404, 'not_found', 'Not found')
  }

  async #sendCode(email: string): Promise<Answer> {
    const [{ invited }] = (await this.#db.query<{ invited: boolean }>('SELECT tango.is_invited($1) AS invited', [email])).rows
    if (!invited) return refuse(403, 'hook_rejected', 'not_invited')
    const code = this.#fixedCode ?? String(randomInt(1_000_000)).padStart(6, '0')
    this.#codes.set(email, code)
    console.log(`Sign-in code for ${email}: ${code}`)
    return { status: 200, body: {} }
  }

  async #checkCode(email: string, code: string): Promise<Answer> {
    if (!code || this.#codes.get(email) !== code) return refuse(403, 'otp_expired', 'Token has expired or is invalid')
    this.#codes.delete(email)
    const { rows } = await this.#db.query<User>(
      'INSERT INTO auth.users (email) VALUES ($1) ON CONFLICT (email) DO UPDATE SET email = excluded.email RETURNING id, email',
      [email],
    )
    return { status: 200, body: await this.#session(rows[0]) }
  }

  async #refresh(token: string): Promise<Answer> {
    const { rows } = await this.#db.query<User>(
      `DELETE FROM auth.refresh_tokens r USING auth.users u WHERE r.token = $1 AND u.id = r.user_id RETURNING u.id, u.email`,
      [token],
    )
    if (!rows[0]) return refuse(400, 'refresh_token_not_found', 'Invalid Refresh Token')
    return { status: 200, body: await this.#session(rows[0]) }
  }

  async #session(user: User) {
    const now = Math.floor(Date.now() / 1000)
    const claims = { sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', iat: now, exp: now + HOUR_S, amr: [{ method: 'otp', timestamp: now }] }
    const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}`
    const refresh_token = randomBytes(24).toString('base64url')
    await this.#db.query('INSERT INTO auth.refresh_tokens (token, user_id) VALUES ($1, $2)', [refresh_token, user.id])
    return { access_token: `${unsigned}.${sign(unsigned)}`, token_type: 'bearer', expires_in: HOUR_S, expires_at: now + HOUR_S, refresh_token, user: userJson(user) }
  }
}

const userJson = ({ id, email }: User) => ({
  id, email, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {}, created_at: new Date(0).toISOString(),
})
