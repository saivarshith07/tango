import { mkdirSync, readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

/** The backend itself: the same SQL that runs in Supabase. */
const BACKEND = new URL('../tango.sql', import.meta.url)

/** The parts of Supabase the backend leans on: who is signed in, as its API tells the database. */
const SUPABASE_STANDIN = `
  CREATE SCHEMA IF NOT EXISTS auth;
  CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE);
  CREATE TABLE IF NOT EXISTS auth.refresh_tokens (
    token text PRIMARY KEY, user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE);
  CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE
    AS $$ SELECT nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
  CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
    AS $$ SELECT (auth.jwt() ->> 'sub')::uuid $$;
`

/**
 * Postgres inside Node with Tango's backend loaded, kept in a folder, or in memory
 * without one. Stands in for Supabase on your own computer and in tests.
 */
export async function openLocal(folder?: string): Promise<PGlite> {
  if (folder) mkdirSync(folder, { recursive: true })
  const db = await PGlite.create(folder)
  await db.exec(SUPABASE_STANDIN)
  await db.exec(readFileSync(BACKEND, 'utf8'))
  return db
}
