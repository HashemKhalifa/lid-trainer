import { Option, Schema } from 'effect'
import type { Mode, Session } from './model'
import { STATES, StateCode } from './model'
import type { CatalogFilter } from './rules'

/**
 * Clean, German URLs for every screen, relative to the app root (`/lid-trainer/` on GitHub Pages):
 *
 *   /                                   home
 *   /katalog?suche=…&filter=neu&seite=2 catalog (defaults are left out)
 *   /frage/21, /frage/by-3              one question with its answer
 *   /lernen, /lernen/57                 learn session; 57 is the official label of the current card
 *   /ueben/3, /pruefung/12              practice / exam session; the number is the 1-based position
 *   /<lernen|ueben|pruefung>/ergebnis   the result of that session
 *   /verlauf                            exam history
 *   /bundesland/bayern, /thema/geschichte  prerendered pages (scripts/prerender.mjs); the app leaves them in place
 *   /fragen-pdf                         prerendered page listing the printable PDFs (/pdf/einbuergerungstest-<land>.pdf)
 *   /?land=by                           home, choosing that Bundesland once (the link on a Bundesland page)
 *
 * Anything else parses as home. Parsing never throws: a bad parameter falls back to its default.
 */

export type { CatalogFilter }

export type Route =
  | { readonly _tag: 'home' }
  /** `page` is 0-based here, like the catalog's own state; the URL shows it 1-based. */
  | { readonly _tag: 'catalog'; readonly query: string; readonly filter: CatalogFilter; readonly page: number }
  | { readonly _tag: 'question'; readonly id: string }
  /** `id` is the current card's question id; null means "wherever the session is". */
  | { readonly _tag: 'learn'; readonly id: string | null }
  /** `index` is 0-based, like `Session.index`; null means "wherever the session is". */
  | { readonly _tag: 'practice'; readonly index: number | null }
  | { readonly _tag: 'exam'; readonly index: number | null }
  | { readonly _tag: 'result'; readonly mode: Mode }
  | { readonly _tag: 'verlauf' }
  | { readonly _tag: 'state'; readonly code: StateCode }
  | { readonly _tag: 'topic'; readonly topic: Topic }
  /** /fragen-pdf: the prerendered list of the 16 printable PDFs. */
  | { readonly _tag: 'pdfs' }

const HOME: Route = { _tag: 'home' }

// ---- Question ids ↔ slugs: general-021 ↔ 21, BY-03 ↔ by-3 ----

const isStateCode = Schema.is(StateCode)

export const slugOf = (id: string): string | null => {
  const general = /^general-(\d+)$/.exec(id)
  if (general) return String(Number(general[1]))
  const local = /^([A-Z]{2})-(\d+)$/.exec(id)
  return local ? `${local[1]!.toLowerCase()}-${Number(local[2])}` : null
}

export const idOfSlug = (slug: string): string | null => {
  const general = /^(\d{1,3})$/.exec(slug)
  if (general) {
    const n = Number(general[1])
    return n >= 1 ? `general-${String(n).padStart(3, '0')}` : null
  }
  const local = /^([a-z]{2})-(\d{1,2})$/i.exec(slug)
  if (!local) return null
  const code = local[1]!.toUpperCase()
  const n = Number(local[2])
  return isStateCode(code) && n >= 1 ? `${code}-${String(n).padStart(2, '0')}` : null
}

// ---- Bundesländer and topics ↔ slugs: Baden-Württemberg ↔ baden-wuerttemberg ----

/** Lowercase ASCII words joined by hyphens; umlauts spelled out (ü → ue), so URLs need no encoding. */
export const slugify = (name: string) =>
  name.toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export const stateSlug = (code: StateCode) => slugify(STATES[code])
const STATE_OF_SLUG: ReadonlyMap<string, StateCode> =
  new Map(Object.keys(STATES).filter(isStateCode).map(code => [stateSlug(code), code]))
export const stateOfSlug = (slug: string): StateCode | null => STATE_OF_SLUG.get(slug.toLowerCase()) ?? null

/**
 * The printable PDF of a Bundesland's 310 questions (written by scripts/pdf.mjs at build time), relative to the
 * app root: pdf/einbuergerungstest-bayern.pdf.
 */
export const pdfPath = (code: StateCode) => `pdf/einbuergerungstest-${stateSlug(code)}.pdf`
const PDF_HUB = 'fragen-pdf'

/** The topics of the general questions, as named in data/explain.json (state questions have the topic "Bundesland"). */
export const TOPICS = [
  'Grundrechte & Verfassung', 'Staat & Politik', 'Wahlen & Parteien', 'Recht & Alltag', 'Geschichte', 'Europa & Welt', 'Gesellschaft & Familie',
] as const
export type Topic = typeof TOPICS[number]
export const topicSlug = (topic: Topic) => slugify(topic)
export const topicOfSlug = (slug: string): Topic | null => TOPICS.find(t => topicSlug(t) === slug.toLowerCase()) ?? null
export const isTopic = (name: string): name is Topic => (TOPICS as ReadonlyArray<string>).includes(name)

/** `?land=by` on home chooses that Bundesland once; anything else is no choice. */
export const landOf = (search: string): StateCode | null => {
  const land = new URLSearchParams(search).get('land')?.toUpperCase() ?? ''
  return isStateCode(land) ? land : null
}

// ---- Search params, validated with Schema; anything invalid is simply the default ----

const FILTER_SLUG: Record<Exclude<CatalogFilter, 'all'>, string> = {
  weak: 'falsch', new: 'neu', learning: 'lernend', mastered: 'sicher', marked: 'gemerkt',
}
const FilterSlug = Schema.Literals(['falsch', 'neu', 'lernend', 'sicher', 'gemerkt'])
const FILTER_OF = Object.fromEntries(Object.entries(FILTER_SLUG).map(([k, v]) => [v, k])) as Record<typeof FilterSlug.Type, CatalogFilter>

/** A 1-based position or page number in the URL. */
const Position = Schema.NumberFromString.pipe(Schema.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(1)))
const decodePosition = Schema.decodeUnknownOption(Position)
const decodeFilter = Schema.decodeUnknownOption(FilterSlug)

/** "3" → 2 (0-based), anything else → null. Strings like "" or "1.5" or "Infinity" are not positions. */
const positionOf = (raw: string | null | undefined) =>
  raw == null || !/^\d+$/.test(raw) ? null : Option.getOrNull(Option.map(decodePosition(raw), n => n - 1))

const catalogOf = (search: string): Route => {
  const params = new URLSearchParams(search)
  return {
    _tag: 'catalog',
    query: params.get('suche') ?? '',
    filter: Option.match(decodeFilter(params.get('filter')), { onNone: () => 'all', onSome: f => FILTER_OF[f] }),
    page: positionOf(params.get('seite')) ?? 0,
  }
}

// ---- Paths ----

const MODE_SLUG: Record<Mode, string> = { learn: 'lernen', practice: 'ueben', exam: 'pruefung' }
const MODE_OF: Record<string, Mode> = { lernen: 'learn', ueben: 'practice', pruefung: 'exam' }

const withSlash = (base: string) => (base.endsWith('/') ? base : `${base}/`)

/** The path segments below the app root, or null when the path is outside it or malformed. */
const segmentsOf = (pathname: string, base: string): ReadonlyArray<string> | null => {
  const root = withSlash(base)
  if (pathname === root.slice(0, -1)) return []
  if (!pathname.startsWith(root)) return null
  try {
    // Empty segments drop out, so a trailing slash (GitHub Pages adds one to directories) changes nothing.
    return pathname.slice(root.length).split('/').filter(Boolean).map(s => decodeURIComponent(s).toLowerCase())
  } catch {
    return null
  }
}

const sessionRoute = (mode: Mode, rest: ReadonlyArray<string>): Route => {
  if (rest.length === 0) return mode === 'learn' ? { _tag: 'learn', id: null } : { _tag: mode, index: null }
  if (rest.length > 1) return HOME
  if (rest[0] === 'ergebnis') return { _tag: 'result', mode }
  if (mode === 'learn') {
    const id = idOfSlug(rest[0]!)
    return id ? { _tag: 'learn', id } : HOME
  }
  const index = positionOf(rest[0])
  return index === null ? HOME : { _tag: mode, index }
}

/**
 * Whether the app may take over a page at this path. The English pages under en/ are static (they load no app
 * bundle); should the app ever start on one (a dev server's fallback), it leaves it alone instead of reading it as home.
 */
export const appOwns = (pathname: string, base: string) => {
  const segments = segmentsOf(pathname, base)
  return segments === null || segments[0] !== 'en'
}

export const parseRoute = (pathname: string, search: string, base: string): Route => {
  const segments = segmentsOf(pathname, base)
  if (segments === null) return HOME
  // GitHub Pages serves /katalog from katalog.html; accept the file name itself too.
  const [head, ...rest] = segments.map((s, i) => (i === 0 ? s.replace(/\.html$/, '') : s))
  if (head === undefined || head === 'index') return HOME
  if (head === 'katalog') return rest.length ? HOME : catalogOf(search)
  if (head === 'verlauf') return rest.length ? HOME : { _tag: 'verlauf' }
  if (head === PDF_HUB) return rest.length ? HOME : { _tag: 'pdfs' }
  if (head === 'bundesland' || head === 'thema') {
    if (rest.length !== 1) return HOME
    if (head === 'thema') {
      const topic = topicOfSlug(rest[0]!)
      return topic ? { _tag: 'topic', topic } : HOME
    }
    const code = stateOfSlug(rest[0]!)
    return code ? { _tag: 'state', code } : HOME
  }
  if (head === 'frage') {
    const id = rest.length === 1 ? idOfSlug(rest[0]!) : null
    return id ? { _tag: 'question', id } : HOME
  }
  const mode = MODE_OF[head]
  return mode ? sessionRoute(mode, rest) : HOME
}

const pathOf = (r: Route): string => {
  switch (r._tag) {
    case 'home': return ''
    case 'verlauf': return 'verlauf'
    case 'pdfs': return PDF_HUB
    case 'state': return `bundesland/${stateSlug(r.code)}`
    case 'topic': return `thema/${topicSlug(r.topic)}`
    case 'question': return `frage/${slugOf(r.id) ?? ''}`
    case 'result': return `${MODE_SLUG[r.mode]}/ergebnis`
    case 'learn': {
      const slug = r.id === null ? null : slugOf(r.id)
      return slug === null ? 'lernen' : `lernen/${slug}`
    }
    case 'practice':
    case 'exam': return r.index === null ? MODE_SLUG[r._tag] : `${MODE_SLUG[r._tag]}/${r.index + 1}`
    case 'catalog': {
      const params = new URLSearchParams()
      if (r.query) params.set('suche', r.query)
      if (r.filter !== 'all') params.set('filter', FILTER_SLUG[r.filter])
      if (r.page > 0) params.set('seite', String(r.page + 1))
      const search = params.toString()
      return search ? `katalog?${search}` : 'katalog'
    }
  }
}

/** The URL for a route below `base`. An empty base gives a relative link, for hrefs resolved by `<base href>`. */
export const formatRoute = (r: Route, base: string) => (base === '' ? pathOf(r) : withSlash(base) + pathOf(r))

// ---- What is on screen → its route ----

/** The screens that are not a session. A session shows on 'main'; the others cover it. */
export type Screen =
  | { readonly _tag: 'main' }
  | { readonly _tag: 'browse' }
  /** `overCatalog`: opened from the catalog, so it is one layer above it (back returns to the list). */
  | { readonly _tag: 'question'; readonly id: string; readonly overCatalog: boolean }
  | { readonly _tag: 'verlauf' }
  /** A prerendered page (a Bundesland, a topic, the PDF list, the full catalog) that the app leaves as it was served. */
  | { readonly _tag: 'static'; readonly route: Route }

export interface CatalogView {
  readonly query: string
  readonly filter: CatalogFilter
  readonly page: number
}

/** The URL is a projection of the app state, never a second source of truth. */
export const routeOf = (screen: Screen, browse: CatalogView, session: Session | null): Route => {
  switch (screen._tag) {
    case 'browse': return { _tag: 'catalog', query: browse.query, filter: browse.filter, page: browse.page }
    case 'question': return { _tag: 'question', id: screen.id }
    case 'verlauf': return { _tag: 'verlauf' }
    case 'static': return screen.route
    case 'main': break
  }
  if (session === null) return HOME
  if (session.result !== null) return { _tag: 'result', mode: session.mode }
  if (session.mode === 'learn') return { _tag: 'learn', id: session.ids[session.index] ?? null }
  return { _tag: session.mode, index: session.index }
}
