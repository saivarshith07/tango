import { mkdirSync, readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

/** The backend itself: the same SQL that runs in Supabase. */
const BACKEND = new URL('../tango.sql', import.meta.url)

/**
 * Postgres inside Node with Tango's backend loaded, kept in a folder, or in memory
 * without one. Stands in for Supabase on your own computer and in tests.
 */
export async function openLocal(folder?: string): Promise<PGlite> {
  if (folder) mkdirSync(folder, { recursive: true })
  const db = await PGlite.create(folder, { extensions: { pgcrypto } })
  await db.exec(readFileSync(BACKEND, 'utf8'))
  return db
}
