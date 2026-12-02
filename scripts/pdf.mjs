// Writes the 16 printable PDFs into dist/pdf/ after `vite build` (part of `pnpm build`, before prerender.mjs, whose
// /fragen-pdf page names their size): per Bundesland all 310 questions with their answers and explanations,
// dist/pdf/einbuergerungstest-<land>.pdf, A4 with page numbers. The page is src/seo/print.ts (loaded through
// Vite's module runner like prerender.mjs), drawn by Google Chrome (playwright-core, channel 'chrome') with the
// question images served from dist/ the way GitHub Pages serves them. One browser, a few pages in parallel.
// No Chrome, or any PDF that fails, fails the build.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { runnerImport } from 'vite'
import { startPagesServer } from './pages-server.mjs'
import { pdfInfo } from './pdf-info.mjs'

const root = join(import.meta.dirname, '..')
const dist = join(root, 'dist')
const out = join(dist, 'pdf')
const json = path => JSON.parse(readFileSync(join(root, path), 'utf8'))
const PARALLEL = 4

const runner = { root, configFile: false, logLevel: 'warn' }
const { module: print } = await runnerImport('/src/seo/print.ts', runner)
const { module: build } = await runnerImport('/src/seo/build.ts', runner)
const { module: route } = await runnerImport('/src/domain/route.ts', runner)
const { module: model } = await runnerImport('/src/domain/model.ts', runner)

const { catalog, explain } = build.decodeData({
  'public/data/questions.json': json('public/data/questions.json'),
  'public/data/en.json': json('public/data/en.json'),
  'public/data/explain.json': json('public/data/explain.json'),
})
const explanations = new Map(Object.entries(explain))
const codes = Object.keys(model.STATES)

const started = Date.now()
const server = await startPagesServer(0, dist)
const base = `http://127.0.0.1:${server.address().port}/lid-trainer/`
let browser
try {
  browser = await chromium.launch({ channel: 'chrome' })
} catch (e) {
  server.close()
  console.error(`pdf: Google Chrome is needed to write the PDFs (playwright-core, channel 'chrome'):\n${e.message}`)
  process.exit(1)
}

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const written = []
try {
  const queue = [...codes]
  const worker = async () => {
    const page = await browser.newPage()
    const broken = []
    page.on('requestfailed', r => broken.push(r.url()))
    page.on('response', r => { if (r.status() >= 400) broken.push(`${r.url()} (${r.status()})`) })
    for (let code = queue.shift(); code !== undefined; code = queue.shift()) {
      broken.length = 0
      const html = print.printDocument({ questions: catalog.questions, explain: explanations, code, version: catalog.version, base })
      // Served from the site's own origin (never written to dist/), so the images are same-origin and can be resampled.
      const at = `${base}__print/${code}.html`
      await page.route(at, r => r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }))
      await page.goto(at, { waitUntil: 'load' })
      await page.unroute(at)
      // Every picture must be there: a PDF with a missing image is a failed PDF.
      const missing = await page.evaluate(async () => {
        const imgs = [...document.images]
        await Promise.all(imgs.map(i => i.decode().catch(() => {})))
        return imgs.filter(i => !i.complete || i.naturalWidth === 0).map(i => i.src)
      })
      if (missing.length || broken.length) throw new Error(`${code}: images did not load: ${[...missing, ...broken].join(', ')}`)
      // Chrome would embed each picture at full resolution, losslessly: some MB per PDF. Printed a few cm wide, they
      // need about 200 dpi: resample to that, on white paper, as JPEG (which Chrome embeds as it is).
      await page.evaluate(async ({ dpi, quality }) => {
        for (const img of [...document.images]) {
          const box = img.getBoundingClientRect()
          const scale = Math.min(1, (box.width * dpi / 96) / img.naturalWidth)
          const w = Math.max(1, Math.round(img.naturalWidth * scale))
          const h = Math.max(1, Math.round(img.naturalHeight * scale))
          const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
          const ctx = canvas.getContext('2d')
          ctx.fillStyle = '#fff'
          ctx.fillRect(0, 0, w, h)
          ctx.imageSmoothingQuality = 'high'
          ctx.drawImage(img, 0, 0, w, h)
          img.src = canvas.toDataURL('image/jpeg', quality)
          await img.decode()
        }
      }, { dpi: 200, quality: 0.82 })
      const file = join(out, route.pdfPath(code).replace(/^pdf\//, ''))
      const pdf = await page.pdf({
        format: 'A4',
        margin: { top: '14mm', bottom: '16mm', left: '14mm', right: '14mm' },
        displayHeaderFooter: true,
        headerTemplate: '<span></span>',
        footerTemplate: print.printFooter(code),
        tagged: true,
        outline: false,
      })
      const { valid, pages } = pdfInfo(pdf)
      if (!valid) throw new Error(`${code}: Chrome did not return a whole PDF`)
      writeFileSync(file, pdf)
      written.push({ code, file, bytes: pdf.length, pages })
    }
    await page.close()
  }
  await Promise.all(Array.from({ length: PARALLEL }, worker))
} catch (e) {
  console.error(`pdf: ${e.stack ?? e}`)
  process.exitCode = 1
} finally {
  await browser.close()
  server.close()
}
if (process.exitCode) process.exit()

const mb = n => `${(n / 1024 / 1024).toFixed(1)} MB`
written.sort((a, b) => a.code.localeCompare(b.code))
const total = written.reduce((n, w) => n + w.bytes, 0)
console.log(`wrote ${written.length} PDFs in ${((Date.now() - started) / 1000).toFixed(1)} s, ${mb(total)} in all: `
  + written.map(w => `${w.code} ${w.pages} pages ${mb(w.bytes)}`).join(', '))
