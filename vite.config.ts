import { copyFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/**
 * GitHub Pages has no SPA fallback. It serves /katalog from katalog.html (status 200) and any other
 * unknown path, like /frage/21, from 404.html. Both are copies of the app shell; the router reads the URL.
 * The copies keep the canonical link to the root, so search engines see one page.
 */
const ROUTE_PAGES = ['404', 'katalog', 'lernen', 'ueben', 'pruefung', 'verlauf']
const routePages = (): Plugin => ({
  name: 'lid-route-pages',
  apply: 'build',
  writeBundle({ dir }) {
    if (!dir) return
    for (const name of ROUTE_PAGES) copyFileSync(join(dir, 'index.html'), join(dir, `${name}.html`))
  },
})

export default defineConfig({
  // Absolute, so the bundles load at any depth (/lid-trainer/frage/by-3). The one place the root is named:
  // index.html gets it as <base href="%BASE_URL%">, the app as import.meta.env.BASE_URL.
  base: '/lid-trainer/',
  plugins: [routePages()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        en: resolve(import.meta.dirname, 'en/index.html'),
      },
    },
  },
  test: { include: ['src/**/*.test.ts'] },
})
