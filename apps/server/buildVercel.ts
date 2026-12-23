import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { build } from 'vite'
import { CONTENT_SECURITY_POLICY } from './src/app.ts'
import { readConfig } from './src/config.ts'
import { createTables, openPostgres } from './src/database.ts'

/** Writes Vercel's Build Output: the web app as plain files, and the API as one function next to the database. */
const OUT = '.vercel/output'
const API = `${OUT}/functions/api.func`
const REGION = 'bom1' // Mumbai, the same as the Supabase project.

const { database } = readConfig({ ...process.env, NODE_ENV: 'production' })
if ('url' in database) {
  const db = openPostgres(database.url, database.ca)
  await createTables(db)
  await db.close()
}

rmSync(OUT, { recursive: true, force: true })
await build({ root: 'apps/web' })
mkdirSync(API, { recursive: true })
cpSync('apps/web/dist', `${OUT}/static`, { recursive: true })
await build({
  configFile: false,
  ssr: { noExternal: true },
  build: {
    ssr: 'apps/server/src/vercel.ts',
    outDir: API,
    rollupOptions: { external: ['pg-native'], output: { entryFileNames: 'index.mjs' } },
  },
})

const write = (path: string, value: unknown) => writeFileSync(path, JSON.stringify(value, null, 2))
write(`${API}/.vc-config.json`, { runtime: 'nodejs24.x', handler: 'index.mjs', launcherType: 'Nodejs', regions: [REGION] })
write(`${OUT}/config.json`, {
  version: 3,
  routes: [
    {
      src: '/(.*)',
      headers: { 'content-security-policy': CONTENT_SECURITY_POLICY, 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' },
      continue: true,
    },
    { src: '/assets/(.*)', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
    { src: '/api/(.*)', dest: '/api' },
    { handle: 'filesystem' },
  ],
})
