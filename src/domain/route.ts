import { Option, Schema } from 'effect'
import type { Mode, Session } from './model'
import { StateCode } from './model'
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

export const parseRoute = (pathname: string, search: string, base: string): Route => {
  const segments = segmentsOf(pathname, base)
  if (segments === null) return HOME
  // GitHub Pages serves /katalog from katalog.html; accept the file name itself too.
  const [head, ...rest] = segments.map((s, i) => (i === 0 ? s.replace(/\.html$/, '') : s))
  if (head === undefined || head === 'index') return HOME
  if (head === 'katalog') return rest.length ? HOME : catalogOf(search)
  if (head === 'verlauf') return rest.length ? HOME : { _tag: 'verlauf' }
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
    case 'main': break
  }
  if (session === null) return HOME
  if (session.result !== null) return { _tag: 'result', mode: session.mode }
  if (session.mode === 'learn') return { _tag: 'learn', id: session.ids[session.index] ?? null }
  return { _tag: session.mode, index: session.index }
}
