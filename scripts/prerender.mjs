// Writes the prerendered pages into dist/ after `vite build` (part of `pnpm build`): every question at /frage/<n>,
// the full catalog, the Bundesland and topic pages, the list of PDFs (/fragen-pdf), their English twins under /en/, the noindex app shells, 404.html and sitemap.xml.
// The pages are drawn by the app's own view code (src/ui/view.ts, src/ui/pages.ts via src/seo/build.ts), loaded
// through Vite's module runner, so they resolve and compile exactly as in the app bundle.
// dist/index.html is the template, so every page loads the same hashed bundle and the app can take it over.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { runnerImport } from 'vite'
import { pdfInfo } from './pdf-info.mjs'

const root = join(import.meta.dirname, '..')
const dist = join(root, 'dist')
const json = path => JSON.parse(readFileSync(join(root, path), 'utf8'))

const { module: site } = await runnerImport('/src/seo/build.ts', { root, configFile: false, logLevel: 'warn' })
const { module: route } = await runnerImport('/src/domain/route.ts', { root, configFile: false, logLevel: 'warn' })
const { module: model } = await runnerImport('/src/domain/model.ts', { root, configFile: false, logLevel: 'warn' })
// /fragen-pdf names each PDF's length and size: scripts/pdf.mjs must have written all 16 before.
const pdfs = new Map(Object.keys(model.STATES).map(code => {
  const file = join(dist, route.pdfPath(code))
  let info
  try { info = pdfInfo(file) } catch { throw new Error(`prerender: ${file} is missing (run scripts/pdf.mjs after vite build, or pnpm build)`) }
  if (!info.valid) throw new Error(`prerender: ${file} is not a whole PDF`)
  return [code, { bytes: info.bytes, pages: info.pages }]
}))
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
  pdfs,
})
for (const { file, content } of files) {
  mkdirSync(dirname(join(dist, file)), { recursive: true })
  writeFileSync(join(dist, file), content)
}
const count = re => files.filter(f => re.test(f.file)).length
console.log(`prerendered ${files.length} files: ${count(/^frage\//)} questions, ${count(/^bundesland\//)} Bundesländer, ${count(/^thema\//)} topics, the PDF list; English: ${count(/^en\/question\//)} questions, ${count(/^en\/state\//)} states, the catalog; sitemap.xml`)
