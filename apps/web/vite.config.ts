import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/**
 * The login token is readable by scripts, so only this site's own scripts may run, and it may only talk to its
 * backend. GitHub Pages can't send headers, so the rule goes in the page. Only when built: Vite's dev server needs
 * inline scripts.
 */
const contentSecurityPolicy = (backend: string): Plugin => ({
  name: 'tango-content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: `default-src 'self'; connect-src 'self' ${backend}`.trim() },
      injectTo: 'head-prepend',
    },
  ],
})

export default defineConfig(({ mode }) => ({
  // Relative, because online the site lives in a folder: https://<user>.github.io/tango/
  base: './',
  plugins: [react(), contentSecurityPolicy(loadEnv(mode, process.cwd()).VITE_SUPABASE_URL ?? '')],
  // `npm run dev` starts a stand-in for Supabase on 8787.
  server: { port: 5280, strictPort: true, proxy: { '/rest': process.env.TANGO_BACKEND ?? 'http://localhost:8787' } },
}))
