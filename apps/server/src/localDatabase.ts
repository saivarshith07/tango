import { mkdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import type { Database } from './database.ts'

/** Postgres inside Node, kept in a folder, or in memory without one. For local play and tests: nothing to install. */
export async function openLocal(folder?: string): Promise<Database> {
  if (folder) mkdirSync(folder, { recursive: true })
  const lite = await PGlite.create(folder)
  return {
    query: async <Row>(sql: string, values?: unknown[]) => (await lite.query<Row>(sql, values)).rows,
    transaction: (work) =>
      lite.transaction((tx) =>
        work({ query: async <Row>(sql: string, values?: unknown[]) => (await tx.query<Row>(sql, values)).rows }),
      ),
    close: () => lite.close(),
  }
}
