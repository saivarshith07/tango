import { normalEmail } from './accounts.ts'

export type Config = {
  production: boolean
  port: number
  database: string
  invited: Set<string> | null
  smtp: { url: string; from: string } | null
}

/** Reads settings, and lists everything that's wrong at once instead of one per restart. */
export function readConfig(env: Record<string, string | undefined>): Config {
  const production = env.NODE_ENV === 'production'
  const problems: string[] = []

  const listed = (env.TANGO_INVITED_EMAILS ?? '').split(',').map((text) => text.trim()).filter(Boolean)
  const invited = listed.flatMap((text) => normalEmail(text) ?? [])
  if (invited.length !== listed.length) problems.push('TANGO_INVITED_EMAILS has something that is not an email address.')
  if (production && !listed.length) problems.push('Set TANGO_INVITED_EMAILS to the emails that may sign in, separated by commas.')

  const { SMTP_URL: url, MAIL_FROM: from } = env
  if (production ? !url || !from : !url !== !from) problems.push('Set both SMTP_URL and MAIL_FROM, so login codes can be emailed.')

  if (problems.length) throw new Error(problems.join('\n'))
  return {
    production,
    port: Number(env.PORT ?? 8787),
    database: env.TANGO_DB ?? './data/tango.db',
    invited: invited.length ? new Set(invited) : null,
    smtp: url && from ? { url, from } : null,
  }
}
