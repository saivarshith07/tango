import { normalEmail } from './accounts.ts'

export type Config = {
  port: number
  /** Without a URL, the database is a folder on this computer. */
  database: { url: string; ca?: string } | { folder: string }
  invited: Set<string> | null
}

/** Reads settings, and lists everything that's wrong at once instead of one per restart. */
export function readConfig(env: Record<string, string | undefined>): Config {
  const production = env.NODE_ENV === 'production'
  const problems: string[] = []

  const listed = (env.TANGO_INVITED_EMAILS ?? '').split(',').map((text) => text.trim()).filter(Boolean)
  const invited = listed.flatMap((text) => normalEmail(text) ?? [])
  if (invited.length !== listed.length) problems.push('TANGO_INVITED_EMAILS has something that is not an email address.')
  if (production && !listed.length) problems.push('Set TANGO_INVITED_EMAILS to the emails that may sign in, separated by commas.')

  if (production && !env.DATABASE_URL) problems.push('Set DATABASE_URL to the Postgres connection string.')

  if (problems.length) throw new Error(problems.join('\n'))
  return {
    port: Number(env.PORT ?? 8787),
    database: env.DATABASE_URL
      ? { url: env.DATABASE_URL, ca: env.DATABASE_CA }
      : { folder: env.TANGO_DB ?? './data/local-db' },
    invited: invited.length ? new Set(invited) : null,
  }
}
