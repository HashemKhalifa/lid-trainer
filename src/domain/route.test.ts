import { describe, expect, it } from 'vitest'
import type { Session } from './model'
import { type Route, formatRoute, idOfSlug, parseRoute, routeOf, slugOf } from './route'

const BASE = '/lid-trainer/'
const parse = (path: string, search = '') => parseRoute(path, search, BASE)
/** Splits a formatted URL back into pathname and search, as `location` would. */
const roundTrip = (r: Route) => {
  const url = new URL(formatRoute(r, BASE), 'https://example.org')
  return parseRoute(url.pathname, url.search, BASE)
}
const HOME: Route = { _tag: 'home' }
const CATALOG: Route = { _tag: 'catalog', query: '', filter: 'all', page: 0 }

describe('question slugs: general → number, state → <code>-<n>', () => {
  it('maps ids to slugs', () => {
    expect(slugOf('general-021')).toBe('21')
    expect(slugOf('general-300')).toBe('300')
    expect(slugOf('BY-03')).toBe('by-3')
    expect(slugOf('NW-10')).toBe('nw-10')
  })

  it('maps slugs to ids, case-insensitively', () => {
    expect(idOfSlug('21')).toBe('general-021')
    expect(idOfSlug('by-3')).toBe('BY-03')
    expect(idOfSlug('BY-3')).toBe('BY-03')
    expect(idOfSlug('by-03')).toBe('BY-03')
  })

  it('rejects what is not a question', () => {
    for (const slug of ['', '0', 'abc', 'xx-3', 'by-0', 'by-', '-3', '1.5', '21a', '1000', 'by-100']) {
      expect(idOfSlug(slug), slug).toBeNull()
    }
    expect(slugOf('nonsense')).toBeNull()
  })
})

describe('parseRoute', () => {
  it('the app root is home, with or without its trailing slash', () => {
    expect(parse('/lid-trainer/')).toEqual(HOME)
    expect(parse('/lid-trainer')).toEqual(HOME)
    expect(parse('/lid-trainer/index.html')).toEqual(HOME)
  })

  it('reads the catalog with its search, filter and 1-based page', () => {
    expect(parse('/lid-trainer/katalog')).toEqual(CATALOG)
    expect(parse('/lid-trainer/katalog', '?suche=Wappen&filter=neu&seite=2'))
      .toEqual({ _tag: 'catalog', query: 'Wappen', filter: 'new', page: 1 })
    expect(parse('/lid-trainer/katalog', '?filter=falsch')).toMatchObject({ filter: 'weak' })
    expect(parse('/lid-trainer/katalog', '?filter=lernend')).toMatchObject({ filter: 'learning' })
    expect(parse('/lid-trainer/katalog', '?filter=sicher')).toMatchObject({ filter: 'mastered' })
    expect(parse('/lid-trainer/katalog', '?filter=gemerkt')).toMatchObject({ filter: 'marked' })
  })

  it('a trailing slash (GitHub Pages adds one) changes nothing', () => {
    expect(parse('/lid-trainer/katalog/', '?seite=3')).toEqual({ ...CATALOG, page: 2 })
    expect(parse('/lid-trainer/frage/21/')).toEqual({ _tag: 'question', id: 'general-021' })
    expect(parse('/lid-trainer/katalog.html')).toEqual(CATALOG)
  })

  it('bad search params fall back to their defaults and never throw', () => {
    for (const seite of ['abc', '0', '-1', '1.5', '', 'Infinity']) {
      expect(parse('/lid-trainer/katalog', `?seite=${seite}`), seite).toEqual(CATALOG)
    }
    expect(parse('/lid-trainer/katalog', '?filter=alles&seite=2')).toEqual({ ...CATALOG, page: 1 })
    expect(parse('/lid-trainer/katalog', '?filter=new')).toEqual(CATALOG)
    expect(parse('/lid-trainer/katalog', '?%%%=1&seite=%E0%A4%A')).toEqual(CATALOG)
  })

  it('decodes percent-encoded and plus-encoded search text', () => {
    expect(parse('/lid-trainer/katalog', '?suche=B%C3%BCrger%20%26%20Staat')).toMatchObject({ query: 'Bürger & Staat' })
    expect(parse('/lid-trainer/katalog', '?suche=Wahl+Recht')).toMatchObject({ query: 'Wahl Recht' })
  })

  it('reads one question', () => {
    expect(parse('/lid-trainer/frage/21')).toEqual({ _tag: 'question', id: 'general-021' })
    expect(parse('/lid-trainer/frage/by-3')).toEqual({ _tag: 'question', id: 'BY-03' })
    expect(parse('/lid-trainer/frage/xx-3')).toEqual(HOME)
    expect(parse('/lid-trainer/frage')).toEqual(HOME)
  })

  it('reads sessions: learn by question label, practice and exam by 1-based position', () => {
    expect(parse('/lid-trainer/lernen')).toEqual({ _tag: 'learn', id: null })
    expect(parse('/lid-trainer/lernen/57')).toEqual({ _tag: 'learn', id: 'general-057' })
    expect(parse('/lid-trainer/lernen/be-10')).toEqual({ _tag: 'learn', id: 'BE-10' })
    expect(parse('/lid-trainer/ueben')).toEqual({ _tag: 'practice', index: null })
    expect(parse('/lid-trainer/ueben/3')).toEqual({ _tag: 'practice', index: 2 })
    expect(parse('/lid-trainer/pruefung/12')).toEqual({ _tag: 'exam', index: 11 })
    expect(parse('/lid-trainer/pruefung/0')).toEqual(HOME)
    expect(parse('/lid-trainer/ueben/by-3')).toEqual(HOME)
  })

  it('reads result screens and the exam history', () => {
    expect(parse('/lid-trainer/lernen/ergebnis')).toEqual({ _tag: 'result', mode: 'learn' })
    expect(parse('/lid-trainer/ueben/ergebnis')).toEqual({ _tag: 'result', mode: 'practice' })
    expect(parse('/lid-trainer/pruefung/ergebnis')).toEqual({ _tag: 'result', mode: 'exam' })
    expect(parse('/lid-trainer/verlauf')).toEqual({ _tag: 'verlauf' })
  })

  it('anything else is home', () => {
    for (const path of ['/lid-trainer/xyz', '/lid-trainer/katalog/2', '/lid-trainer/frage/21/22', '/elsewhere/katalog', '/', '/lid-trainer/%E0%A4%A', '/lid-trainer/verlauf/1']) {
      expect(parse(path), path).toEqual(HOME)
    }
  })

  it('accepts a base without its trailing slash', () => {
    expect(parseRoute('/lid-trainer/katalog', '', '/lid-trainer')).toEqual(CATALOG)
    expect(parseRoute('/katalog', '', '/')).toEqual(CATALOG)
  })
})

describe('formatRoute', () => {
  it('omits defaults from the URL', () => {
    expect(formatRoute(HOME, BASE)).toBe('/lid-trainer/')
    expect(formatRoute(CATALOG, BASE)).toBe('/lid-trainer/katalog')
    expect(formatRoute({ ...CATALOG, page: 1, filter: 'new' }, BASE)).toBe('/lid-trainer/katalog?filter=neu&seite=2')
    expect(formatRoute({ _tag: 'learn', id: null }, BASE)).toBe('/lid-trainer/lernen')
  })

  it('writes umlaut-free slugs and encodes the search text', () => {
    expect(formatRoute({ _tag: 'question', id: 'BY-03' }, BASE)).toBe('/lid-trainer/frage/by-3')
    expect(formatRoute({ _tag: 'practice', index: 0 }, BASE)).toBe('/lid-trainer/ueben/1')
    expect(formatRoute({ _tag: 'exam', index: 11 }, BASE)).toBe('/lid-trainer/pruefung/12')
    expect(formatRoute({ _tag: 'result', mode: 'exam' }, BASE)).toBe('/lid-trainer/pruefung/ergebnis')
    expect(formatRoute({ ...CATALOG, query: 'Bürger & Staat' }, BASE)).toMatch(/^\/lid-trainer\/katalog\?suche=[\w%+-]+$/)
  })

  it('a relative base gives relative links (for hrefs under <base href>)', () => {
    expect(formatRoute({ _tag: 'question', id: 'general-021' }, '')).toBe('frage/21')
  })

  it('round-trips: parse(format(r)) equals r', () => {
    const routes: ReadonlyArray<Route> = [
      HOME, CATALOG, { _tag: 'verlauf' },
      { _tag: 'catalog', query: 'Bürger & Staat? #1 100% a+b', filter: 'marked', page: 4 },
      { _tag: 'catalog', query: '  leading space', filter: 'weak', page: 0 },
      { _tag: 'catalog', query: '', filter: 'mastered', page: 1 },
      { _tag: 'question', id: 'general-001' }, { _tag: 'question', id: 'TH-10' },
      { _tag: 'learn', id: null }, { _tag: 'learn', id: 'general-300' }, { _tag: 'learn', id: 'SH-01' },
      { _tag: 'practice', index: null }, { _tag: 'practice', index: 19 },
      { _tag: 'exam', index: null }, { _tag: 'exam', index: 32 },
      { _tag: 'result', mode: 'learn' }, { _tag: 'result', mode: 'practice' }, { _tag: 'result', mode: 'exam' },
    ]
    for (const r of routes) expect(roundTrip(r), JSON.stringify(r)).toEqual(r)
  })
})

describe('routeOf: the URL is a projection of what is on screen', () => {
  const browse = { query: '', filter: 'all', page: 0 } as const
  const session = (over: Partial<Session>): Session => ({
    mode: 'learn', ids: ['general-001', 'general-057', 'BY-03'], index: 1, picks: [null, null, null], deadline: null, result: null, ...over,
  })

  it('home when nothing is open', () => {
    expect(routeOf({ _tag: 'main' }, browse, null)).toEqual(HOME)
  })

  it('a learn session names its current question; practice and exam their position', () => {
    expect(routeOf({ _tag: 'main' }, browse, session({}))).toEqual({ _tag: 'learn', id: 'general-057' })
    expect(routeOf({ _tag: 'main' }, browse, session({ mode: 'practice' }))).toEqual({ _tag: 'practice', index: 1 })
    expect(routeOf({ _tag: 'main' }, browse, session({ mode: 'exam', index: 2 }))).toEqual({ _tag: 'exam', index: 2 })
  })

  it('a finished session shows its result', () => {
    expect(routeOf({ _tag: 'main' }, browse, session({ mode: 'exam', result: { score: 20, total: 33 } })))
      .toEqual({ _tag: 'result', mode: 'exam' })
  })

  it('the catalog, a question and the history cover any session behind them', () => {
    const s = session({})
    expect(routeOf({ _tag: 'browse' }, { query: 'x', filter: 'new', page: 2 }, s))
      .toEqual({ _tag: 'catalog', query: 'x', filter: 'new', page: 2 })
    expect(routeOf({ _tag: 'question', id: 'BY-03', overCatalog: true }, browse, s)).toEqual({ _tag: 'question', id: 'BY-03' })
    expect(routeOf({ _tag: 'verlauf' }, browse, s)).toEqual({ _tag: 'verlauf' })
  })
})
