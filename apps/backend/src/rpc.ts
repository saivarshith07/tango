import type { PGlite } from '@electric-sql/pglite'

export type Answer = { status: number; body: unknown }

/**
 * Calls one of the backend's functions the way Supabase's API does: arguments
 * by name, the result as JSON, and an HTTP status from the function's own errors.
 */
export async function callRpc(db: PGlite, name: string, args: Record<string, unknown>): Promise<Answer> {
  const names = Object.keys(args)
  if (!/^tango_[a-z_]+$/.test(name) || !names.every((arg) => /^p_[a-z_]+$/.test(arg))) return notFound
  const call = `SELECT public.${name}(${names.map((arg, i) => `${arg} => $${i + 1}`).join(', ')}) AS result`
  try {
    return await db.transaction(async (tx) => {
      const [{ result }] = (await tx.query<{ result: unknown }>(call, Object.values(args))).rows
      // A function can refuse without failing, so that what it already saved is kept.
      const [{ status }] = (await tx.query<{ status: string | null }>(`SELECT current_setting('response.status', true) AS status`)).rows
      return { status: Number(status) || 200, body: result }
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
