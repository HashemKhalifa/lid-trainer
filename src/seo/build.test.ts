import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import IMAGE_SIZES from '../ui/image-sizes.json'
import { APP_TITLE, AUDIO } from '../ui/view'
import { buildSite, decodeData } from './build'
import { SITE } from './site'

const root = join(import.meta.dirname, '../..')
const json = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'))
const catalog = json('public/data/questions.json')
// The real home page, as Vite would leave it apart from the bundle tags.
const template = readFileSync(join(root, 'index.html'), 'utf8').replace('%BASE_URL%', '/lid-trainer/')
const enTemplate = readFileSync(join(root, 'en/index.html'), 'utf8')
const files = buildSite({ template, enTemplate, catalog, en: json('public/data/en.json'), explain: json('public/data/explain.json') })
const byFile = new Map(files.map(f => [f.file, f.content]))
const pages = files.filter(f => f.file.endsWith('.html'))

describe('the prerendered site (real data)', () => {
  it('writes a page for every question, the catalog, each Bundesland and topic, and the app shells', () => {
    expect(files.filter(f => /^frage\/[\w-]+\.html$/.test(f.file))).toHaveLength(460)
    expect(byFile.has('frage/21.html') && byFile.has('frage/by-3.html') && byFile.has('frage/th-10.html')).toBe(true)
    expect(files.filter(f => f.file.startsWith('bundesland/'))).toHaveLength(16)
    expect(byFile.has('bundesland/baden-wuerttemberg.html') && byFile.has('bundesland/thueringen.html')).toBe(true)
    expect(files.filter(f => f.file.startsWith('thema/'))).toHaveLength(7)
    for (const name of ['katalog', '404', 'lernen', 'ueben', 'pruefung', 'verlauf', 'index']) expect(byFile.has(`${name}.html`), name).toBe(true)
    expect(byFile.has('frage.html')).toBe(false)
  })

  it('lists exactly the indexable pages in the sitemap, home and /en/ as a hreflang pair', () => {
    const sitemap = byFile.get('sitemap.xml')!
    expect(sitemap.match(/<loc>/g)).toHaveLength(2 + 460 + 1 + 16 + 7 + 1 + 460 + 16 + 1)
    expect(sitemap).toContain(`<loc>${SITE}fragen-pdf</loc>`)
    expect(sitemap).toContain(`<loc>${SITE}frage/by-3</loc>`)
    expect(sitemap).toContain(`<loc>${SITE}en/question/by-3</loc>`)
    expect(sitemap).not.toContain('lernen')
    // Each pair is listed under both of its URLs: home + en/, 460 questions, 16 states, the catalog.
    expect(sitemap.match(/hreflang="en"/g)).toHaveLength(2 * (1 + 460 + 16 + 1))
  })

  it('gives every indexable page its own title and description', () => {
    const indexable = pages.filter(f => !f.content.includes('content="noindex"') && f.file !== 'index.html')
    const titles = indexable.map(f => /<title>([^<]*)<\/title>/.exec(f.content)?.[1])
    const descriptions = indexable.map(f => /<meta name="description" content="([^"]*)"/.exec(f.content)?.[1])
    expect(new Set(titles).size).toBe(indexable.length)
    expect(new Set(descriptions).size).toBe(indexable.length)
  })

  it('a question page: one h1 with the question, the answer marked, the explanation, links on', () => {
    const page = byFile.get('frage/21.html')!
    expect(page.match(/<h1[ >]/g)).toHaveLength(1)
    expect(page).toContain('<h1 lang="de">Welches ist das Wappen der Bundesrepublik Deutschland?</h1>')
    expect(page).toContain('<link rel="canonical" href="https://hashemkhalifa.github.io/lid-trainer/frage/21">')
    expect(page).toMatch(/class="answer\s+right/)
    expect(page).toContain('Erklärung')
    expect(page).toContain('rel="prev" href="frage/20"')
    expect(page).toContain('rel="next" href="frage/22"')
    expect(page).toContain('"@type":"BreadcrumbList"')
    expect(page).not.toContain('id="about"')
    expect(page).toContain('data-prerendered="question"')
  })

  it('first and last questions have no link beyond the end', () => {
    expect(byFile.get('frage/1.html')).not.toContain('rel="prev"')
    expect(byFile.get('frage/300.html')).not.toContain('rel="next"')
    expect(byFile.get('frage/by-10.html')).not.toContain('rel="next"')
  })

  it('app routes and 404 are noindex, with no canonical', () => {
    for (const name of ['404', 'lernen', 'verlauf']) {
      const page = byFile.get(`${name}.html`)!
      expect(page).toContain('<meta name="robots" content="noindex">')
      expect(page).not.toContain('rel="canonical"')
    }
  })

  it('home links the catalog, every Bundesland and every topic', () => {
    const home = byFile.get('index.html')!
    expect(home).toContain('href="katalog"')
    expect(home.match(/href="bundesland\//g)).toHaveLength(16)
    expect(home.match(/href="thema\//g)).toHaveLength(7)
  })

  it('the PDF list (/fragen-pdf): static, indexable without a hreflang pair, a link to each of the 16 PDFs', () => {
    const page = byFile.get('fragen-pdf.html')!
    expect(page).toContain('data-prerendered="static"')
    expect(page).toContain(`<link rel="canonical" href="${SITE}fragen-pdf">`)
    expect(page).not.toContain('hreflang=')
    expect(page.match(/<h1[\s>]/g)).toHaveLength(1)
    const pdfs = [...page.matchAll(/href="(pdf\/einbuergerungstest-[a-z-]+\.pdf)" type="application\/pdf" target="_blank" rel="noopener"/g)].map(m => m[1])
    expect(new Set(pdfs).size).toBe(16)
    expect(pdfs).toContain('pdf/einbuergerungstest-baden-wuerttemberg.pdf')
    expect(page).toMatch(/Stand \d{2}\.\d{2}\.\d{4}\./)
  })

  it('home, the catalog and each Bundesland page link the PDFs', () => {
    expect(byFile.get('index.html')).toContain('href="fragen-pdf"')
    expect(byFile.get('katalog.html')).toContain('href="fragen-pdf"')
    expect(byFile.get('bundesland/bayern.html')).toContain('href="pdf/einbuergerungstest-bayern.pdf"')
    expect(byFile.get('bundesland/bayern.html')).toContain('href="fragen-pdf"')
  })

  it('every question image has a known size', () => {
    const sizes: Record<string, unknown> = IMAGE_SIZES
    for (const q of catalog.questions) for (const src of q.img) expect(sizes[src], src).toBeDefined()
  })

  it('an English question page: static, its own twin pair, the answer visible, Flashcard and breadcrumb data', () => {
    const page = byFile.get('en/question/21.html')!
    expect(page.startsWith('<!doctype html>\n<html lang="en">')).toBe(true)
    expect(page).toContain(`<link rel="canonical" href="${SITE}en/question/21">`)
    expect(page).toContain(`<link rel="alternate" hreflang="de" href="${SITE}frage/21">`)
    expect(page).toContain(`<link rel="alternate" hreflang="x-default" href="${SITE}frage/21">`)
    expect(byFile.get('frage/21.html')).toContain(`<link rel="alternate" hreflang="en" href="${SITE}en/question/21">`)
    expect(page.match(/<h1[ >]/g)).toHaveLength(1)
    expect(page).toContain('<h1>Which is the coat of arms of the Federal Republic of Germany?</h1>')
    expect(page).toContain('German original:</span> Welches ist das Wappen der Bundesrepublik Deutschland?')
    expect(page).toContain('Practise all 310 questions in the app')
    expect(page).toContain('<strong>Answer:</strong> Image 1')
    expect(page).toContain('"eduQuestionType":"Flashcard"')
    expect(page).toContain('"@type":"BreadcrumbList"')
    expect(page).toContain('rel="next" href="en/question/22"')
    expect(page).not.toMatch(/<script type="module"|assets\//)
  })

  it('English state pages and the English catalog, each paired with its German page', () => {
    expect(files.filter(f => /^en\/question\/[\w-]+\.html$/.test(f.file))).toHaveLength(460)
    expect(files.filter(f => f.file.startsWith('en/state/'))).toHaveLength(16)
    const bayern = byFile.get('en/state/bayern.html')!
    expect(bayern).toContain(`hreflang="de" href="${SITE}bundesland/bayern"`)
    expect(bayern).toContain('href="./?land=by"')
    expect(bayern.match(/<article class="question/g)).toHaveLength(10)
    const catalogPage = byFile.get('en/catalog.html')!
    expect(catalogPage).toContain(`hreflang="de" href="${SITE}katalog"`)
    expect(catalogPage.match(/href="en\/question\//g)).toHaveLength(460)
  })

  it('a photo credit is printed under the question, never inside its h1', () => {
    const page = byFile.get('frage/55.html')!
    expect(page).toContain('<h1 lang="de">Was zeigt dieses Bild?</h1>')
    expect(page).toContain('<p class="credit muted" lang="de">© Deutscher Bundestag/Achim Melde</p>')
    for (const f of pages) expect(/<h1[^>]*>[^<]*©/.test(f.content), f.file).toBe(false)
  })

  it('says the right answer in words, not only with a mark: a hidden label, and picture answers explained', () => {
    const page = byFile.get('frage/bw-6.html')!
    expect(page).toContain('<span class="sr-only">richtige Antwort</span>')
    expect(page).not.toContain('aria-label="richtig"')
    expect(byFile.get('frage/21.html')).toMatch(/alt="Bild 1: Bild 1 zeigt das Bundeswappen[^"]*"/)
    expect(byFile.get('katalog.html')).toMatch(/Antwort:<\/span> Bild 1 – Bild 1 zeigt das Bundeswappen/)
    expect(byFile.get('en/catalog.html')).toMatch(/Answer:<\/span> Image 1 – /)
  })

  it('a question page keeps the Vorlesen button\'s room in its markup, as the app draws it; the static lists have none', () => {
    if (!AUDIO) expect(byFile.get('frage/21.html')).not.toContain('speak-toggle')
    else expect(byFile.get('frage/21.html')).toContain('<button class="speak-toggle" data-action="speak" data-arg="general-021" aria-pressed="false" aria-label="Vorlesen"')
    for (const file of ['katalog.html', 'bundesland/bayern.html', 'thema/geschichte.html']) expect(byFile.get(file), file).not.toContain('speak-toggle')
  })

  it('an English page shows the German original only where it differs', () => {
    const page = byFile.get('en/question/165.html')!
    expect(page).toContain('<strong>Answer:</strong> Konrad Adenauer</p>')
    expect(page).not.toContain('<small lang="de">Konrad Adenauer</small>')
    expect(byFile.get('en/question/21.html')).toContain('<small lang="de">Bild 1</small>')
  })

  it('katalog.html hides its full list before the first paint when the app will replace it (any query, or an app entry)', () => {
    const page = byFile.get('katalog.html')!
    expect(page).toContain("location.search.length>1||(s&&s.lid>0))document.documentElement.classList.add('app-only')")
    expect(byFile.get('frage/21.html')).not.toContain('app-only')
  })

  it('the home page serves one h1, in its "Über diese App" text', () => {
    expect(byFile.get('index.html')!.match(/<h1[ >]/g)).toHaveLength(1)
  })

  it('the app title the screens get back to is index.html\'s <title>', () => {
    expect(/<title>([^<]*)<\/title>/.exec(template)?.[1]).toBe(APP_TITLE)
  })

  it('a second run over an already prerendered dist/ says so', () => {
    const home = byFile.get('index.html')!
    expect(() => buildSite({ template: home, enTemplate, catalog, en: json('public/data/en.json'), explain: json('public/data/explain.json') }))
      .toThrow(/already prerendered/)
  })

  it('data that does not match its schema fails with the file and the entry, before any page is drawn', () => {
    const raw = {
      'public/data/questions.json': catalog,
      'public/data/en.json': json('public/data/en.json'),
      'public/data/explain.json': { ...json('public/data/explain.json'), 'general-021': { topic: 'Geschichte', de: 'x' } },
    }
    expect(() => decodeData(raw)).toThrow(/explain\.json[\s\S]*general-021[\s\S]*en/)
    const en = json('public/data/en.json')
    const short = { ...en, 'general-021': { ...en['general-021'], a: en['general-021'].a.slice(0, 3) } }
    expect(() => buildSite({ template, enTemplate, catalog, en: short, explain: json('public/data/explain.json') }))
      .toThrow('general-021 has 3 English answers')
  })

  it('the English home links the English catalog and every state (relative to en/, it has no <base>)', () => {
    const home = byFile.get('en/index.html')!
    expect(home).toContain('href="catalog"')
    expect(home.match(/href="state\//g)).toHaveLength(16)
    expect(home).not.toContain('<base')
  })
})
