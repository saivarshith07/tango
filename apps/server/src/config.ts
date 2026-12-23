import { normalEmail } from './accounts.ts'

export type Config = {
  port: number
  /** Without a URL, the database is a folder on this computer. */
  database: { url: string; ca?: string } | { folder: string }
  /** Runs the guest list. Without one, anyone may sign in. */
  admin: string | null
}

/** Reads settings, and lists everything that's wrong at once instead of one per restart. */
export function readConfig(env: Record<string, string | undefined>): Config {
  const production = env.NODE_ENV === 'production'
  const problems: string[] = []

  const admin = env.TANGO_ADMIN_EMAIL?.trim() ? normalEmail(env.TANGO_ADMIN_EMAIL) : undefined
  if (admin === null) problems.push('TANGO_ADMIN_EMAIL is not an email address.')
  if (production && admin === undefined) problems.push('Set TANGO_ADMIN_EMAIL to your own email. You invite everyone else in the app.')
  if (production && !env.DATABASE_URL) problems.push('Set DATABASE_URL to the Postgres connection string.')

  if (problems.length) throw new Error(problems.join('\n'))
  return {
    port: Number(env.PORT ?? 8787),
    database: env.DATABASE_URL
      ? { url: env.DATABASE_URL, ca: env.DATABASE_CA }
      : { folder: env.TANGO_DB ?? './data/local-db' },
    admin: admin ?? null,
  }
}
