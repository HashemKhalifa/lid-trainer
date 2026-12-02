import { Effect, type Schema } from 'effect'
import { initialState } from '../domain/app'
import { decodeCatalog, decodeExplanations, decodeTranslations } from '../domain/catalog'
import { crumbsOf, pageLabel } from '../domain/links'
import { completedAnswer, splitCredit } from '../domain/text'
import type { Catalog, Explanations, StateCode, Translations } from '../domain/model'
import { STATES } from '../domain/model'
import { type Topic, TOPICS, formatRoute } from '../domain/route'
import { type PdfInfo, homeLinks, katalogCrumbs, katalogPage, pdfHubCrumbs, pdfHubPage, pdfHubPath, stateCrumbs, statePage, topicCrumbs, topicPage } from '../ui/pages'
import { type Catalog as ViewCatalog, type Prefs, questionPage } from '../ui/view'
import {
  EN_CATALOG, enAnswerText, enCatalogBody, enCatalogCrumbs, enCrumbs, enDescription, enDocument, enHomeLinks, enLabel,
  enQuestionBody, enQuestionPath, enStateBody, enStateCrumbs, enStatePath, enTitle, EN_STATES, flashcardLd,
} from './english'
import {
  type Alternates, CONTENT_DATE, type PageRef, alternatesOf, breadcrumbLd, clip, fileOf, headHtml, noindexHead,
  questionDescription, questionTitle, sitemapXml, withApp, withHead,
} from './site'
import { catalogDate } from './print'

/**
 * Every file the build writes next to the app (run by scripts/prerender.mjs after `vite build`, which supplies
 * dist/index.html as the template, so the hashed bundle URLs are right):
 *
 *   frage/<n>.html (460)          a question with its answer and explanation: the app's own /frage view, prerendered
 *   katalog.html                  every question with its answer, linked
 *   bundesland/<land>.html (16)   a Bundesland's 10 questions in full, and a way into the app with it chosen
 *   thema/<thema>.html (7)        the general questions on one topic
 *   fragen-pdf.html               the 16 printable PDFs (dist/pdf/, written before by scripts/pdf.mjs from src/seo/print.ts)
 *   lernen.html, ueben.html, pruefung.html, verlauf.html   the app shell, noindex (GitHub Pages serves /lernen from it)
 *   404.html                      the app shell, noindex; GitHub Pages serves it, with status 404, for any other path
 *   sitemap.xml                   every indexable page, with hreflang pairs
 *   index.html                    home, with links to the pages above added to its "Über diese App" text
 *   en/question/<n>.html (460), en/state/<land>.html (16), en/catalog.html
 *                                 the English twins (src/seo/english.ts): static pages without the app bundle
 *   en/index.html                 the English home, with links to the English catalog and states added
 */

export interface SiteInput {
  /** dist/index.html after `vite build`. */
  readonly template: string
  /** dist/en/index.html after `vite build`: the English home, whose stylesheet the English pages share. */
  readonly enTemplate: string
  readonly catalog: Catalog
  readonly en: Translations
  readonly explain: Explanations
  /** The PDFs scripts/pdf.mjs wrote, for their size on /fragen-pdf; left out in unit tests. */
  readonly pdfs?: ReadonlyMap<StateCode, PdfInfo>
}

/**
 * The three data files, checked by the app's own decoders: a file that does not match fails here, naming the file
 * and the entry's path, e.g. ["general-021"]["en"]. Keys are the files' paths, for the message.
 */
export const decodeData = (raw: {
  readonly 'public/data/questions.json': unknown
  readonly 'public/data/en.json': unknown
  readonly 'public/data/explain.json': unknown
}): Pick<SiteInput, 'catalog' | 'en' | 'explain'> => {
  const decoded = <A>(path: keyof typeof raw, decode: (u: unknown) => Effect.Effect<A, Schema.SchemaError>) =>
    Effect.runSync(decode(raw[path]).pipe(
      Effect.mapError(e => new Error(`prerender: ${path} does not match its schema:\n${e.message}`)),
    ))
  return {
    catalog: decoded('public/data/questions.json', decodeCatalog),
    en: decoded('public/data/en.json', decodeTranslations),
    explain: decoded('public/data/explain.json', decodeExplanations),
  }
}

export interface OutFile { readonly file: string; readonly content: string }

/** One indexable page. `render` is absent for a page that exists already and is only listed (home, /en/). */
export interface SitePage extends PageRef {
  readonly render?: (alternates: Alternates) => string
}

const PREFS: Prefs = { en: false, theme: 'system' }
const BRAND = 'LiD Trainer'

/** Pages written elsewhere that belong in the sitemap: the home page and the English home page (en/index.html). */
const EXISTING: ReadonlyArray<SitePage> = [{ path: '', lang: 'de' }, { path: 'en/', lang: 'en', twin: '' }]

/**
 * katalog.html also answers /katalog?suche=… and a reload of the app's catalog, which the app replaces with its own
 * catalog once the questions are loaded. Until then the served full list would flash (and, being long, give scroll
 * restoration somewhere to land), so it is hidden before the first paint (style.css: .app-only). The test matches
 * the app's (src/main.ts applyRoute): any query, or an entry the app pushed. render() lifts it on take-over.
 */
const APP_ONLY = `<script>try{var s=history.state;if(location.search.length>1||(s&&s.lid>0))document.documentElement.classList.add('app-only')}catch(e){}</script>`

/** The app routes: indexable never, deep-linkable always. */
const APP_ROUTES = ['lernen', 'ueben', 'pruefung', 'verlauf']

const viewCatalog = (input: SiteInput): ViewCatalog => ({
  questions: input.catalog.questions,
  byId: new Map(input.catalog.questions.map(q => [q.id, q])),
  en: new Map(Object.entries(input.en)),
})

/** The German pages: every question, the full catalog, the 16 Bundesländer and the topics. */
export const germanPages = (input: SiteInput): ReadonlyArray<SitePage> => {
  const catalog = viewCatalog(input)
  const explain = new Map(Object.entries(input.explain))
  const page = (path: string, render: (alternates: Alternates) => string): SitePage => ({ path, lang: 'de', render })

  // Near-identical questions can share answer and explanation opening; the second also says its question (or, when
  // the description already completes an unfinished question with its answer, its number, so nothing is said twice).
  const described = new Set<string>()
  const questions = catalog.questions.map(q => {
    const ex = explain.get(q.id)
    if (!ex) throw new Error(`prerender: no explanation for ${q.id} in data/explain.json`)
    const plain = questionDescription(q, ex.de)
    const answer = q.a[q.s] ?? ''
    const which = completedAnswer(q.q, answer) === answer.trim() ? splitCredit(q.q).text : `${pageLabel(q)}.`
    const description = described.has(plain) ? questionDescription(q, `${which} ${ex.de}`) : plain
    described.add(description)
    return page(formatRoute({ _tag: 'question', id: q.id }, ''), alternates => withApp(withHead(input.template, headHtml({
      title: questionTitle(q),
      description,
      path: formatRoute({ _tag: 'question', id: q.id }, ''),
      alternates,
      jsonLd: [breadcrumbLd(crumbsOf(q))],
    })), questionPage(initialState, q, catalog, PREFS, false, explain), 'question'))
  })

  const total = catalog.questions.length
  const katalog = page('katalog', alternates => withApp(withHead(input.template, headHtml({
    title: `Fragenkatalog Einbürgerungstest: alle ${total} Fragen mit Antworten | ${BRAND}`,
    description: `Alle ${total} offiziellen Fragen aus dem BAMF-Katalog für den Test „Leben in Deutschland“ mit der richtigen Antwort: 300 allgemeine Fragen und je 10 pro Bundesland.`,
    path: 'katalog',
    alternates,
    jsonLd: [breadcrumbLd(katalogCrumbs)],
  }) + `\n${APP_ONLY}`), katalogPage(catalog, explain), 'static'))

  const states = (Object.keys(STATES) as StateCode[]).map(code => {
    const path = formatRoute({ _tag: 'state', code }, '')
    const name = STATES[code]
    return page(path, alternates => withApp(withHead(input.template, headHtml({
      title: `Einbürgerungstest ${name}: alle 310 Fragen mit Antworten | ${BRAND}`,
      description: clip(`Die 10 Fragen für ${name} im Test „Leben in Deutschland“ mit Lösungen und Erklärungen, dazu die 300 allgemeinen Fragen. Kostenlos üben, auch offline.`, 155),
      path,
      alternates,
      jsonLd: [breadcrumbLd(stateCrumbs(code))],
    })), statePage(catalog, explain, code), 'static'))
  })

  const topics = TOPICS.map((topic: Topic) => {
    const path = formatRoute({ _tag: 'topic', topic }, '')
    const count = catalog.questions.filter(q => q.state === null && explain.get(q.id)?.topic === topic).length
    if (count === 0) throw new Error(`prerender: no question has the topic ${topic}`)
    return page(path, alternates => withApp(withHead(input.template, headHtml({
      title: `${topic}: ${count} Fragen zum Einbürgerungstest mit Antworten | ${BRAND}`,
      description: clip(`Alle ${count} Fragen zum Thema ${topic} aus dem Test „Leben in Deutschland“, jeweils mit der richtigen Antwort. Kostenlos und offline üben.`, 155),
      path,
      alternates,
      jsonLd: [breadcrumbLd(topicCrumbs(topic))],
    })), topicPage(catalog, explain, topic), 'static'))
  })

  const pdfs = page(pdfHubPath, alternates => withApp(withHead(input.template, headHtml({
    title: `Einbürgerungstest Fragen als PDF: alle 310 Fragen je Bundesland | ${BRAND}`,
    description: clip('Den Fragenkatalog zum Einbürgerungstest als PDF zum Ausdrucken: für jedes Bundesland alle 310 Fragen mit markierter richtiger Antwort und kurzer Erklärung.', 155),
    path: pdfHubPath,
    alternates,
    jsonLd: [breadcrumbLd(pdfHubCrumbs)],
  })), pdfHubPage(catalogDate(input.catalog.version), input.pdfs ?? null), 'static'))

  return [...questions, katalog, ...states, ...topics, pdfs]
}

/**
 * The English pages, each the twin of a German one (`twin`), so both get their hreflang pair in the <head> and the
 * sitemap. Static pages (src/seo/english.ts): the English home's style, the root as <base>, no app bundle.
 */
export const englishPages = (input: SiteInput): ReadonlyArray<SitePage> => {
  const data = {
    questions: input.catalog.questions,
    en: new Map(Object.entries(input.en)),
    explain: new Map(Object.entries(input.explain)),
  }
  const base = /<base href="([^"]+)">/.exec(input.template)?.[1]
  const style = /<style>([\s\S]*?)<\/style>/.exec(input.enTemplate)?.[1]
  if (!base) throw new Error('prerender: the template has no <base href>')
  if (!style) throw new Error('prerender: en/index.html has no <style>')
  const page = (path: string, twin: string, head: (alternates: Alternates) => string, body: () => string): SitePage =>
    ({ path, lang: 'en', twin, render: alternates => enDocument({ base, style, head: head(alternates), body: body() }) })

  const described = new Set<string>()
  const questions = input.catalog.questions.map(q => {
    const t = data.en.get(q.id)
    const ex = data.explain.get(q.id)
    if (!t || !ex) throw new Error(`prerender: no English translation or explanation for ${q.id}`)
    // Some translated questions read alike (e.g. the "neighbouring country" ones); a repeated description says which one.
    const plain = enDescription(q, t, ex.en)
    const description = described.has(plain) ? clip(`${enLabel(q)}. ${plain}`, 155) : plain
    described.add(description)
    const path = enQuestionPath(q)
    return page(path, formatRoute({ _tag: 'question', id: q.id }, ''), alternates => headHtml({
      title: enTitle(q, t),
      description,
      path,
      alternates,
      lang: 'en',
      jsonLd: [breadcrumbLd(enCrumbs(q)), flashcardLd(enLabel(q), [{ question: t.q, answer: enAnswerText(q, t, ex.en) }])],
    }), () => enQuestionBody(data, q))
  })

  const states = (Object.keys(STATES) as StateCode[]).map(code => {
    const path = enStatePath(code)
    const name = EN_STATES[code]
    return page(path, formatRoute({ _tag: 'state', code }, ''), alternates => headHtml({
      title: `German citizenship test ${name}: all 310 questions in English | ${BRAND}`,
      description: clip(`The 10 questions for ${name} in the German citizenship test (Leben in Deutschland) in English, with answers and explanations, plus the 300 general questions. Free, also offline.`, 155),
      path,
      alternates,
      lang: 'en',
      jsonLd: [breadcrumbLd(enStateCrumbs(code))],
    }), () => enStateBody(data, code))
  })

  const total = input.catalog.questions.length
  const catalog = page(EN_CATALOG, 'katalog', alternates => headHtml({
    title: `All ${total} German citizenship test questions in English, with answers | ${BRAND}`,
    description: `All ${total} official questions of the German citizenship test (Einbürgerungstest) in English, each with its correct answer: 300 general, 10 per state.`,
    path: EN_CATALOG,
    alternates,
    lang: 'en',
    jsonLd: [breadcrumbLd(enCatalogCrumbs)],
  }), () => enCatalogBody(data))

  return [...questions, ...states, catalog]
}

/** Home's "Über diese App" text gets the links to the catalog, the Bundesländer and the topics. */
const MARKER = '<!-- seo:links -->'

export const buildSite = (input: SiteInput): ReadonlyArray<OutFile> => {
  const pages = [...EXISTING, ...germanPages(input), ...englishPages(input)]
  const paths = new Set<string>()
  for (const p of pages) {
    if (paths.has(p.path)) throw new Error(`prerender: two pages at ${p.path}`)
    paths.add(p.path)
  }
  const alternates = alternatesOf(pages)
  const files: OutFile[] = pages.flatMap(p => p.render ? [{ file: fileOf(p.path), content: p.render(alternates.get(p.path) ?? []) }] : [])

  const shell = withHead(input.template, noindexHead(), { keep: true })
  files.push(...['404', ...APP_ROUTES].map(name => ({ file: `${name}.html`, content: shell })))

  // dist/index.html is template and output at once: a second run over a built dist/ finds the marker replaced.
  const again = '(was dist/ already prerendered? run `vite build` first, or `pnpm build`)'
  if (!input.template.includes(MARKER)) throw new Error(`prerender: dist/index.html has no ${MARKER} in its #about text ${again}`)
  files.push({ file: 'index.html', content: input.template.replace(MARKER, homeLinks()) })
  if (!input.enTemplate.includes(MARKER)) throw new Error(`prerender: dist/en/index.html has no ${MARKER} ${again}`)
  files.push({ file: 'en/index.html', content: input.enTemplate.replace(MARKER, enHomeLinks()) })

  files.push({
    file: 'sitemap.xml',
    content: sitemapXml(pages.map(p => ({ path: p.path, alternates: alternates.get(p.path) ?? [] })), CONTENT_DATE),
  })
  // GitHub Pages answers /frage with a redirect to /frage/ when a directory frage/ exists, so frage.html would never be served.
  const written = new Set(files.map(f => f.file))
  for (const f of written) {
    if (!f.endsWith('.html')) continue
    const dir = f.replace(/\.html$/, '/')
    if ([...written].some(o => o.startsWith(dir))) throw new Error(`prerender: ${f} and the directory ${dir} would both exist`)
  }
  return files
}
