import type { PGlite } from '@electric-sql/pglite'

export type Answer = { status: number; body: unknown }

/** Who Supabase says is calling: what it puts in a signed-in person's token. */
export type Claims = { sub: string; email: string; role: string; amr: { method: string }[] }

/**
 * Calls one of the backend's functions the way Supabase's API does: arguments by name, the caller's
 * claims where the database can read them, the result as JSON, and an HTTP status from the function's own errors.
 */
export async function callRpc(db: PGlite, name: string, args: Record<string, unknown>, claims: Claims | null = null): Promise<Answer> {
  const names = Object.keys(args)
  if (!/^tango_[a-z_]+$/.test(name) || !names.every((arg) => /^p_[a-z_]+$/.test(arg))) return notFound
  // Supabase only lets its own sign-in service call this one.
  if (name === 'tango_check_signup') return notFound
  const call = `SELECT public.${name}(${names.map((arg, i) => `${arg} => $${i + 1}`).join(', ')}) AS result`
  try {
    return await db.transaction(async (tx) => {
      await tx.query(`SELECT set_config('request.jwt.claims', $1, true)`, [claims ? JSON.stringify(claims) : ''])
      const [{ result }] = (await tx.query<{ result: unknown }>(call, Object.values(args))).rows
      return { status: 200, body: result }
    })
  } catch (error) {
    const { code, message } = error as { code?: string; message: string }
    const status = /^PT(\d{3})$/.exec(code ?? '')?.[1]
    if (status) return { status: Number(status), body: { code, message } }
    if (code === '42883') return notFound // No function with that name and those arguments.
    console.error(error)
    return { status: 500, body: { code, message: 'The database had a problem.' } }
  }
}

const notFound: Answer = { status: 404, body: { code: 'PGRST202', message: 'Not found.' } }
