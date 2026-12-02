// Checks the built site in dist/ the way a search engine would meet it on GitHub Pages. Run after `pnpm build`:
//   node scripts/seo-check.mjs [dist]
// Every sitemap URL is a file with exactly one canonical (itself), one h1 (without a photo credit), no noindex and
// its own title and description; German question and Bundesland pages say the right answer in text; hreflang
// pairs name each other and match the sitemap; JSON-LD parses; app routes are noindex; every internal link resolves to a file; prev/next never point at the page itself; images have width and height;
// and every question is at most two clicks from home. Every linked PDF is a whole PDF, and /fragen-pdf links all of
// dist/pdf/ (one per Bundesland). The English pages (en/) are static pages in English, each
// paired with its German twin, without the app bundle; English questions carry Flashcard data whose question and
// answer are visible, and are at most two clicks from the English home.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { resolvePath } from './pages-resolve.mjs'
import { pdfInfo } from './pdf-info.mjs'

const SITE = 'https://hashemkhalifa.github.io/lid-trainer/'
const ROOT = new URL(SITE).pathname
const APP_ROUTES = ['lernen', 'ueben', 'pruefung', 'verlauf', '404']
const dist = process.argv[2] ?? join(import.meta.dirname, '..', 'dist')

const failures = []
const fail = (where, what) => failures.push(`${where || '/'}: ${what}`)
const read = file => readFileSync(file, 'utf8')

const walk = dir => readdirSync(dir).flatMap(name => {
  const full = join(dir, name)
  return statSync(full).isDirectory() ? walk(full) : [full]
})
/** dist/frage/21.html → 'frage/21', dist/en/index.html → 'en/', dist/index.html → '' */
const pathOfFile = file => relative(dist, file).replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '')
const attr = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null
const tags = (html, name) => html.match(new RegExp(`<${name}\\b[^>]*>`, 'g')) ?? []
const head = html => html.slice(0, html.indexOf('</head>'))
const decode = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

// ---- the pages ----
const htmlFiles = walk(dist).filter(f => f.endsWith('.html'))
const pages = new Map(htmlFiles.map(f => [pathOfFile(f), read(f)]))

// ---- sitemap ----
const sitemap = read(join(dist, 'sitemap.xml'))
const entries = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(([, body]) => ({
  loc: /<loc>([^<]*)<\/loc>/.exec(body)?.[1] ?? '',
  lastmod: /<lastmod>([^<]*)<\/lastmod>/.exec(body)?.[1] ?? '',
  alternates: [...body.matchAll(/<xhtml:link rel="alternate" hreflang="([^"]+)" href="([^"]+)"\/>/g)].map(m => `${m[1]} ${m[2]}`).sort(),
}))
if (entries.length === 0) fail('sitemap.xml', 'no <url> entries')
const indexable = new Set()
for (const e of entries) {
  if (!e.loc.startsWith(SITE)) { fail('sitemap.xml', `URL outside the site: ${e.loc}`); continue }
  const path = e.loc.slice(SITE.length)
  if (indexable.has(path)) fail('sitemap.xml', `listed twice: ${e.loc}`)
  indexable.add(path)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.lastmod)) fail(path, `sitemap lastmod is not a date: ${e.lastmod}`)
  const hit = resolvePath(dist, path)
  if (hit.status !== 200) fail(path, `sitemap URL is not served (status ${hit.status})`)
}

// ---- each indexable page ----
const titles = new Map()
const descriptions = new Map()
for (const path of indexable) {
  const html = pages.get(path)
  if (html === undefined) continue
  const h = head(html)
  const canonicals = tags(h, 'link').filter(t => attr(t, 'rel') === 'canonical')
  if (canonicals.length !== 1) fail(path, `${canonicals.length} canonical links`)
  else if (attr(canonicals[0], 'href') !== SITE + path) fail(path, `canonical ${attr(canonicals[0], 'href')} is not ${SITE + path}`)
  const robots = tags(h, 'meta').filter(t => attr(t, 'name') === 'robots').map(t => attr(t, 'content') ?? '')
  if (robots.some(r => r.includes('noindex'))) fail(path, 'indexable page says noindex')
  const h1s = html.match(/<h1[\s>]/g)?.length ?? 0
  if (h1s !== 1) fail(path, `${h1s} h1 elements`)
  // A photo credit (© …) belongs under the picture, not in the page's main heading.
  if (/<h1[^>]*>[^<]*©/.test(html)) fail(path, 'photo credit inside the h1')
  // The right answer is said in words on the page, not only by colour and a mark.
  if (/^(frage|bundesland)\//.test(path) && !html.includes('<span class="sr-only">richtige Antwort</span>')) fail(path, 'the right answer is not said in text')
  const title = decode(/<title>([^<]*)<\/title>/.exec(h)?.[1] ?? '')
  const description = decode(attr(tags(h, 'meta').find(t => attr(t, 'name') === 'description') ?? '', 'content') ?? '')
  if (!title) fail(path, 'no title')
  if (!description) fail(path, 'no meta description')
  if (description.length > 160) fail(path, `description has ${description.length} characters`)
  for (const [map, value, what] of [[titles, title, 'title'], [descriptions, description, 'description']]) {
    if (map.has(value)) fail(path, `same ${what} as ${map.get(value) || '/'}: ${value}`)
    else map.set(value, path)
  }
  // hreflang: the same set as the sitemap, and every target names this page back.
  const alternates = tags(h, 'link').filter(t => attr(t, 'rel') === 'alternate' && attr(t, 'hreflang'))
    .map(t => `${attr(t, 'hreflang')} ${attr(t, 'href')}`).sort()
  const listed = entries.find(e => e.loc === SITE + path)?.alternates ?? []
  if (alternates.join() !== listed.join()) fail(path, `hreflang in the page (${alternates.join(', ') || 'none'}) differs from the sitemap (${listed.join(', ') || 'none'})`)
  if (alternates.length && !alternates.some(a => a.startsWith('x-default '))) fail(path, 'hreflang without x-default')
  if (alternates.length && !alternates.some(a => a.endsWith(` ${SITE}${path}`))) fail(path, 'hreflang does not include the page itself')
  for (const a of alternates) {
    const target = a.split(' ')[1].slice(SITE.length)
    const back = pages.get(target)
    if (back === undefined) fail(path, `hreflang target ${target} is not a page`)
    else if (!head(back).includes(`hreflang="${a.split(' ')[0] === 'x-default' ? 'x-default' : a.split(' ')[0]}" href="${SITE}${target}"`)
      || !head(back).includes(`href="${SITE}${path}"`)) fail(path, `hreflang to ${target} is not reciprocal`)
  }
  // JSON-LD parses; question and hub pages carry their breadcrumbs.
  const lds = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m => m[1])
  for (const ld of lds) {
    try { JSON.parse(ld) } catch (e) { fail(path, `JSON-LD does not parse: ${e.message}`) }
  }
  if (/^(frage|bundesland|thema|en\/question|en\/state)\/|^(katalog|fragen-pdf|en\/catalog)$/.test(path) && !lds.some(ld => ld.includes('"BreadcrumbList"'))) fail(path, 'no BreadcrumbList')
  // Education Q&A (Flashcard) is for English pages only, and only where the question and answer are on the page.
  const quizzes = lds.flatMap(ld => { try { return [JSON.parse(ld)] } catch { return [] } }).filter(ld => ld['@type'] === 'Quiz')
  if (path.startsWith('en/question/')) {
    const card = quizzes[0]?.hasPart?.[0]
    const shown = decode(/<strong>Answer:<\/strong> ([^<]*)/.exec(html)?.[1] ?? '').trim()
    if (quizzes.length !== 1 || card?.eduQuestionType !== 'Flashcard' || !card.text || !card.acceptedAnswer?.text) fail(path, 'no Flashcard Quiz with a question and an accepted answer')
    else if (!decode(/<h1>([^<]*)<\/h1>/.exec(html)?.[1] ?? '').includes(card.text)) fail(path, 'the Flashcard question is not the visible h1')
    else if (!shown || !card.acceptedAnswer.text.startsWith(shown)) fail(path, `the Flashcard answer "${card.acceptedAnswer.text}" is not the visible answer "${shown}"`)
  } else if (quizzes.length) fail(path, 'Flashcard data outside an English question page')
  // English pages are English, and static: the German app must never take them over.
  if (path.startsWith('en/')) {
    if (!/<html lang="en">/.test(html)) fail(path, 'English page without <html lang="en">')
    if (/<script type="module"|<script[^>]*src="[^"]*assets\//.test(html)) fail(path, 'English page loads the app bundle')
  }
  // Images say their size, so nothing moves while they load.
  for (const img of tags(html.slice(html.indexOf('<body')), 'img')) {
    if (attr(img, 'src') && (!attr(img, 'width') || !attr(img, 'height'))) fail(path, `image without width/height: ${attr(img, 'src')}`)
  }
}

// ---- every page that names a canonical is in the sitemap (no orphaned indexable page) ----
for (const [path, html] of pages) {
  const canonical = tags(head(html), 'link').find(t => attr(t, 'rel') === 'canonical')
  const noindex = tags(head(html), 'meta').some(t => attr(t, 'name') === 'robots' && (attr(t, 'content') ?? '').includes('noindex'))
  if (canonical && !noindex && !indexable.has(path)) fail(path, 'indexable page missing from the sitemap')
}

// ---- app routes: served, noindex, no canonical, not listed ----
for (const name of APP_ROUTES) {
  const html = pages.get(name)
  if (html === undefined) { fail(name, 'missing'); continue }
  if (!/<meta name="robots" content="[^"]*noindex/.test(head(html))) fail(name, 'app route without noindex')
  if (/rel="canonical"/.test(head(html))) fail(name, 'app route with a canonical link')
  if (indexable.has(name)) fail(name, 'app route in the sitemap')
}
if (pages.has('frage')) fail('frage', 'frage.html and the directory frage/ both exist (GitHub Pages would redirect /frage)')

// ---- links ----
const links = new Map()
const pdfLinks = new Map()
for (const [path, html] of pages) {
  const base = attr(tags(head(html), 'base')[0] ?? '', 'href')
  const pageUrl = new URL(ROOT + path, SITE)
  const against = base ? new URL(base, pageUrl) : pageUrl
  const out = new Set()
  for (const a of tags(html, 'a')) {
    const href = attr(a, 'href')
    if (href === null || /^(#|mailto:|tel:|sms:|javascript:)/.test(href)) continue
    const url = new URL(decode(href), against)
    if (url.origin !== new URL(SITE).origin) continue
    if (!url.pathname.startsWith(ROOT) && url.pathname !== ROOT.slice(0, -1)) { fail(path, `link outside the site: ${href}`); continue }
    const target = decodeURIComponent(url.pathname.slice(ROOT.length))
    const hit = resolvePath(dist, target)
    if (hit.status !== 200) fail(path, `broken link ${href} (→ /${target}, status ${hit.status})`)
    const rel = attr(a, 'rel')
    if ((rel === 'prev' || rel === 'next') && target === path) fail(path, `${rel} links to the page itself`)
    if (target.endsWith('.pdf') && hit.status === 200) pdfLinks.set(target, [...(pdfLinks.get(target) ?? []), path])
    out.add(target)
  }
  links.set(path, out)
}

// ---- PDFs: every linked one is a whole PDF; /fragen-pdf links each of dist/pdf/ ----
for (const [target, from] of pdfLinks) {
  const { valid, pages: n, bytes } = pdfInfo(resolvePath(dist, target).file)
  if (!valid) fail(from[0], `linked PDF ${target} is not a whole PDF`)
  else if (n < 20 || bytes > 8 * 1024 * 1024) fail(target, `unexpected PDF: ${n} pages, ${bytes} bytes`)
}
{
  const hub = 'fragen-pdf'
  const written = (() => { try { return readdirSync(join(dist, 'pdf')).filter(f => f.endsWith('.pdf')) } catch { return [] } })()
  if (written.length !== 16) fail('pdf/', `${written.length} PDFs, expected one per Bundesland (16)`)
  if (!indexable.has(hub)) fail(hub, 'the PDF list is not in the sitemap')
  for (const f of written) {
    if (!links.get(hub)?.has(`pdf/${f}`)) fail(hub, `does not link pdf/${f}`)
  }
}

// ---- every question within two clicks of home ----
{
  const reached = new Set([''])
  let frontier = ['']
  for (let click = 0; click < 2; click++) {
    frontier = frontier.flatMap(p => [...(links.get(p) ?? [])].filter(t => !reached.has(t) && reached.add(t)))
  }
  const far = [...pages.keys()].filter(p => p.startsWith('frage/') && !reached.has(p))
  if (far.length) fail('', `${far.length} questions are more than two clicks from home, e.g. ${far.slice(0, 3).join(', ')}`)
}

// ---- every German question has its English twin, and every English question is two clicks from the English home ----
for (const path of indexable) {
  const slug = /^frage\/(.+)$/.exec(path)?.[1]
  if (slug === undefined) continue
  const twin = `en/question/${slug}`
  if (!indexable.has(twin)) fail(path, `no English twin ${twin} in the sitemap`)
  else if (!head(pages.get(path) ?? '').includes(`hreflang="en" href="${SITE}${twin}"`)) fail(path, `hreflang does not name ${twin}`)
}
{
  const reached = new Set(['en/'])
  let frontier = ['en/']
  for (let click = 0; click < 2; click++) {
    frontier = frontier.flatMap(p => [...(links.get(p) ?? [])].filter(t => !reached.has(t) && reached.add(t)))
  }
  const far = [...pages.keys()].filter(p => p.startsWith('en/question/') && !reached.has(p))
  if (far.length) fail('en/', `${far.length} English questions are more than two clicks from the English home, e.g. ${far.slice(0, 3).join(', ')}`)
}

const questionPages = [...indexable].filter(p => p.startsWith('frage/')).length
const englishPages = [...indexable].filter(p => p.startsWith('en/')).length
if (failures.length) {
  console.error(failures.slice(0, 60).join('\n'))
  if (failures.length > 60) console.error(`… and ${failures.length - 60} more`)
  console.error(`seo-check: ${failures.length} problems`)
  process.exit(1)
}
console.log(`seo-check: ok · ${indexable.size} indexable URLs (${questionPages} German questions, ${englishPages} English pages), ${pages.size} HTML files, ${[...links.values()].reduce((n, s) => n + s.size, 0)} internal links, ${pdfLinks.size} linked PDFs`)
