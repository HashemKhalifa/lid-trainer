import { pageLabel } from '../domain/links'
import type { Question } from '../domain/model'
import { completedAnswer, isBareLabel, splitCredit } from '../domain/text'
import { esc } from '../ui/html'

/**
 * Pure helpers for the prerendered pages (scripts/prerender.mjs): titles, descriptions, the <head>, JSON-LD,
 * hreflang pairs and the sitemap. Paths are relative to the app root, without a leading slash: '' is home,
 * 'frage/21' a question, 'en/' the English home. They are also the extensionless canonical URLs.
 */

/** The live app root. Canonical URLs, hreflang, og:url and the sitemap are absolute against it. */
export const SITE = 'https://hashemkhalifa.github.io/lid-trainer/'
/**
 * <lastmod> of every sitemap entry: the day the pages' content last changed (the printable PDFs and their links arrived).
 * Bump it with the content, never per build, or search engines learn to ignore it.
 */
export const CONTENT_DATE = '2026-12-02'
const BRAND = 'LiD Trainer'
const OG_IMAGE = `${SITE}og-image.png`

export const absolute = (path: string) => SITE + path

/** GitHub Pages serves /x from x.html (200) and /x/ from x/index.html. Never both x.html and x/ (that is a 301). */
export const fileOf = (path: string) => (path === '' || path.endsWith('/') ? `${path}index.html` : `${path}.html`)

/** At most `max` characters, cut after the last whole word, with … when anything was dropped. */
export const clip = (text: string, max: number) => {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (clean.length <= max) return clean
  const end = clean.lastIndexOf(' ', max - 1)
  const head = end > 0 ? clean.slice(0, end) : clean.slice(0, max - 1)
  return `${head.replace(/[\s,;:.–—-]+$/, '')}…`
}

/** An unfinished question ("…, weil ...") ends in one ellipsis character; a photo credit (© …) is not part of a title. */
const questionText = (q: Question) => splitCredit(q.q).text.replace(/\s*\.\.\.\s*$/, ' …')

/** "Frage 21: In Deutschland dürfen Menschen offen etwas gegen die… – Antwort | LiD Trainer" */
export const questionTitle = (q: Question) => `${pageLabel(q)}: ${clip(questionText(q), 60)} – Antwort | ${BRAND}`

/**
 * "<lead> <answer>. <explanation>", at most 155 characters: the answer is what the searcher wants. An unfinished
 * question's answer comes with the end of the question ("Alle Staatsgewalt geht vom Volke aus."), and a picture
 * label ("Bild 1") with the explanation that says what it shows ("Bild 1 – Bild 1 zeigt …").
 */
export const answerDescription = (lead: string, question: string, answer: string, explanation: string) => {
  const said = isBareLabel(answer) ? `${answer.trim()} –` : completedAnswer(question, answer)
  return clip(`${lead} ${said}${/[.!?…–]$/.test(said) ? '' : '.'} ${explanation}`, 155)
}

export const questionDescription = (q: Question, explanation: string) =>
  answerDescription('Richtige Antwort:', q.q, q.a[q.s] ?? '', explanation)

// ---- hreflang ----

export type Lang = 'de' | 'en'
export interface PageRef {
  readonly path: string
  readonly lang: Lang
  /** For an English page: the path of the German page it translates. The pair then names each other. */
  readonly twin?: string
}
export type Alternates = ReadonlyArray<{ readonly hreflang: 'de' | 'en' | 'x-default'; readonly path: string }>

/** Every page's hreflang links: [de, en, x-default → de] for a twin pair, none for a page without a twin. */
export const alternatesOf = (pages: ReadonlyArray<PageRef>): ReadonlyMap<string, Alternates> => {
  const byPath = new Map(pages.map(p => [p.path, p]))
  const out = new Map<string, Alternates>(pages.map(p => [p.path, []]))
  for (const page of pages) {
    if (page.twin === undefined) continue
    const twin = byPath.get(page.twin)
    if (!twin) throw new Error(`hreflang: ${page.path} names a twin that is not a page: ${page.twin}`)
    if (page.lang !== 'en' || twin.lang !== 'de') throw new Error(`hreflang: ${page.path} must be English and its twin ${twin.path} German`)
    const pair: Alternates = [{ hreflang: 'de', path: twin.path }, { hreflang: 'en', path: page.path }, { hreflang: 'x-default', path: twin.path }]
    out.set(page.path, pair)
    out.set(twin.path, pair)
  }
  return out
}

// ---- JSON-LD ----

export const breadcrumbLd = (crumbs: ReadonlyArray<{ readonly name: string; readonly path: string }>) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: absolute(c.path) })),
})

/** `<` is written as \u003c, so no text in the data can end the script element early. */
export const ldScript = (data: object) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`

// ---- <head> ----

export interface Head {
  readonly title: string
  readonly description: string
  readonly path: string
  readonly alternates: Alternates
  readonly jsonLd: ReadonlyArray<object>
  readonly lang?: Lang
}

export const headHtml = (h: Head) => {
  const url = absolute(h.path)
  const lang = h.lang ?? 'de'
  return [
    `<title>${esc(h.title)}</title>`,
    `<meta name="description" content="${esc(h.description)}">`,
    `<link rel="canonical" href="${url}">`,
    ...h.alternates.map(a => `<link rel="alternate" hreflang="${a.hreflang}" href="${absolute(a.path)}">`),
    '<meta name="robots" content="index, follow, max-image-preview:large">',
    '<meta property="og:type" content="website">',
    `<meta property="og:locale" content="${lang === 'de' ? 'de_DE' : 'en_US'}">`,
    `<meta property="og:site_name" content="${BRAND}">`,
    `<meta property="og:title" content="${esc(h.title)}">`,
    `<meta property="og:description" content="${esc(h.description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:image" content="${OG_IMAGE}">`,
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${esc(h.title)}">`,
    `<meta name="twitter:description" content="${esc(h.description)}">`,
    `<meta name="twitter:image" content="${OG_IMAGE}">`,
    ...h.jsonLd.map(ldScript),
  ].join('\n')
}

/** App routes (/lernen, /ueben, …) and the 404 page: kept out of the index, said in the HTML itself. */
export const noindexHead = () => '<meta name="robots" content="noindex">'

// The home page's head (dist/index.html) is the template; these are the tags a page brings its own of.
const INDEXING = [
  /<link rel="canonical"[^>]*>\n?/g,
  /<link rel="alternate"[^>]*>\n?/g,
  /<meta name="robots"[^>]*>\n?/g,
  /<script type="application\/ld\+json">[\s\S]*?<\/script>\n?/g,
]
const DESCRIBING = [
  /<title>[\s\S]*?<\/title>\n?/g,
  /<meta name="description"[^>]*>\n?/g,
  /<meta property="og:[^"]*"[^>]*>\n?/g,
  /<meta name="twitter:[^"]*"[^>]*>\n?/g,
]

/**
 * The template with the page's own head. `keep`: keep the home page's title and description (an app route,
 * which only drops what would make it indexable).
 */
export const withHead = (template: string, head: string, o: { readonly keep?: boolean } = {}) => {
  if (!/<link rel="canonical"/.test(template) || !/<\/head>/.test(template)) throw new Error('prerender: the template has no canonical link or </head>')
  const stripped = [...INDEXING, ...(o.keep ? [] : DESCRIBING)].reduce((html, re) => html.replace(re, ''), template)
  return stripped.replace('</head>', `${head}\n</head>`)
}

const APP = /<main id="app">[\s\S]*?<\/main>/
const ABOUT = /<section id="about"[\s\S]*?<\/section>\n?/

/**
 * The prerendered view inside #app, marked for the app (src/main.ts): "question" it draws again identically,
 * "static" it leaves in place. The home page's "Über diese App" text is not part of other pages.
 */
export const withApp = (template: string, html: string, kind: 'question' | 'static') => {
  if (!APP.test(template)) throw new Error('prerender: the template has no <main id="app">')
  return template
    .replace(APP, () => `<main id="app" data-screen="${kind}" data-prerendered="${kind}">${html}</main>`)
    .replace(ABOUT, '')
}

// ---- sitemap ----

export interface SitemapEntry { readonly path: string; readonly alternates: Alternates }

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

export const sitemapXml = (entries: ReadonlyArray<SitemapEntry>, lastmod: string) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.map(e => [
  '  <url>',
  `    <loc>${xml(absolute(e.path))}</loc>`,
  `    <lastmod>${lastmod}</lastmod>`,
  ...e.alternates.map(a => `    <xhtml:link rel="alternate" hreflang="${a.hreflang}" href="${xml(absolute(a.path))}"/>`),
  '  </url>',
].join('\n')).join('\n')}
</urlset>
`
