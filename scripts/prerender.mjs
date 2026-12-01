// Writes the prerendered pages into dist/ after `vite build` (part of `pnpm build`): every question at /frage/<n>,
// the full catalog, the Bundesland and topic pages, their English twins under /en/, the noindex app shells, 404.html and sitemap.xml.
// The pages are drawn by the app's own view code (src/ui/view.ts, src/ui/pages.ts via src/seo/build.ts), loaded
// through Vite's module runner, so they resolve and compile exactly as in the app bundle.
// dist/index.html is the template, so every page loads the same hashed bundle and the app can take it over.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { runnerImport } from 'vite'

const root = join(import.meta.dirname, '..')
const dist = join(root, 'dist')
const json = path => JSON.parse(readFileSync(join(root, path), 'utf8'))

const { module: site } = await runnerImport('/src/seo/build.ts', { root, configFile: false, logLevel: 'warn' })
// The data goes through the app's own decoders first (site.decodeData), so a bad entry (after `pnpm data`) is
// named with its path, e.g. ["general-021"]["en"], instead of failing somewhere inside the page code.
const files = site.buildSite({
  template: readFileSync(join(dist, 'index.html'), 'utf8'),
  enTemplate: readFileSync(join(dist, 'en', 'index.html'), 'utf8'),
  ...site.decodeData({
    'public/data/questions.json': json('public/data/questions.json'),
    'public/data/en.json': json('public/data/en.json'),
    'public/data/explain.json': json('public/data/explain.json'),
  }),
})
for (const { file, content } of files) {
  mkdirSync(dirname(join(dist, file)), { recursive: true })
  writeFileSync(join(dist, file), content)
}
const count = re => files.filter(f => re.test(f.file)).length
console.log(`prerendered ${files.length} files: ${count(/^frage\//)} questions, ${count(/^bundesland\//)} Bundesländer, ${count(/^thema\//)} topics; English: ${count(/^en\/question\//)} questions, ${count(/^en\/state\//)} states, the catalog; sitemap.xml`)
