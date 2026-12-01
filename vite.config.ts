import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Absolute, so the bundles load at any depth (/lid-trainer/frage/by-3). The one place the root is named:
  // index.html gets it as <base href="%BASE_URL%">, the app as import.meta.env.BASE_URL.
  // GitHub Pages has no SPA fallback: scripts/prerender.mjs (run by `pnpm build` after this) writes a file for every
  // path the app can be opened at, prerendered pages for search engines and noindex shells for the app routes.
  base: '/lid-trainer/',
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
