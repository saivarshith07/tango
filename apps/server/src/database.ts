import { rootCertificates } from 'node:tls'
import pg from 'pg'
import { SUPABASE_ROOT_CA } from './supabaseCa.ts'

/** The little of Postgres that Tango needs, so tests and local play can use one that runs inside Node. */
export interface Database {
  query<Row>(sql: string, values?: unknown[]): Promise<Row[]>
  /** All of `work` happens, or none of it. */
  transaction<Result>(work: (db: Pick<Database, 'query'>) => Promise<Result>): Promise<Result>
  close(): Promise<void>
}

/**
 * The tables have a schema of their own. Supabase puts everything in the `public`
 * schema on the internet through its Data API, and these must stay behind the server.
 */
const TABLES = `
  CREATE TABLE IF NOT EXISTS tango.players (
    id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email      text NOT NULL UNIQUE,
    name       text,
    phone_hash text,
    created_at timestamptz NOT NULL DEFAULT now()
  );

  ALTER TABLE tango.players ADD COLUMN IF NOT EXISTS start_level integer;

  CREATE TABLE IF NOT EXISTS tango.invites (
    email      text PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now()
  );

  CREATE TABLE IF NOT EXISTS tango.sessions (
    token_hash text PRIMARY KEY,
    player_id  integer NOT NULL REFERENCES tango.players (id) ON DELETE CASCADE,
    expires_at bigint NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tango.login_tries (
    email      text PRIMARY KEY,
    tries      integer NOT NULL,
    started_at bigint NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tango.games (
    player_id  integer NOT NULL REFERENCES tango.players (id) ON DELETE CASCADE,
    key        text NOT NULL,
    board      text NOT NULL,
    elapsed_ms integer NOT NULL,
    hints_used integer NOT NULL,
    status     text NOT NULL CHECK (status IN ('playing', 'solved')),
    best_ms    integer,
    best_hints integer,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, key)
  );

  CREATE INDEX IF NOT EXISTS games_by_best ON tango.games (key, best_ms) WHERE best_ms IS NOT NULL;
`

/** Safe to run again: it only adds what is missing. */
export async function createTables(db: Database) {
  // Asked first, because a login that may only use this schema is not allowed to run CREATE SCHEMA at all.
  const [{ missing }] = await db.query<{ missing: boolean }>(`SELECT to_regnamespace('tango') IS NULL AS missing`)
  if (missing) await db.query('CREATE SCHEMA tango')
  for (const statement of TABLES.split(';').filter((text) => text.trim())) await db.query(statement)
}

/** The server must prove itself with a certificate from a public authority, or from Supabase. */
export function openPostgres(url: string): Database {
  const ssl = { ca: [...rootCertificates, SUPABASE_ROOT_CA] }
  const pool = new pg.Pool({ connectionString: url, ssl, max: 3, idleTimeoutMillis: 5000, connectionTimeoutMillis: 10_000 })
  // An idle connection the database closed is replaced on the next query. Without a listener it would end the app.
  pool.on('error', (error) => console.warn('Database connection closed:', error.message))

  return {
    query: async <Row>(sql: string, values?: unknown[]) => (await pool.query(sql, values)).rows as Row[],
    async transaction(work) {
      const client = await pool.connect()
      let broken = false
      try {
        await client.query('BEGIN')
        const result = await work({
          query: async <Row>(sql: string, values?: unknown[]) => (await client.query(sql, values)).rows as Row[],
        })
        await client.query('COMMIT')
        return result
      } catch (error) {
        await client.query('ROLLBACK').catch(() => (broken = true))
        throw error
      } finally {
        client.release(broken)
      }
    },
    close: () => pool.end(),
  }
}
