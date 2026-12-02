import './style.css'
import { Effect, Schema } from 'effect'
import { type Action, update } from './domain/app'
import { decodeCatalog, decodeExplanations, decodeTranslations } from './domain/catalog'
import { swipeAction } from './domain/nav'
import { type Route, type Screen, appOwns, formatRoute, landOf, parseRoute, routeOf } from './domain/route'
import type { AppState, Choice, Explanation, Session } from './domain/model'
import { STATES, StateCode } from './domain/model'
import { type CatalogFilter, PRACTICE_SIZE, composeExam, learnQueue, poolFor, smartPick, statePractice, statusOf } from './domain/rules'
import { jumpTarget } from './domain/search'
import { dailyPlan, goalPool, dayOf, formatDay, parseDay, startOf } from './domain/plan'
import { readAloud } from './domain/speech'
import { Store, deviceLayer, exportBackup, importBackup } from './services/Store'
import { installSwipes } from './ui/gestures'
import { createSpeech } from './ui/speech'
import * as view from './ui/view'

const isStateCode = Schema.is(StateCode)
/** The app root (/lid-trainer/), from vite.config.ts; index.html gets the same value as <base href>. */
const BASE = import.meta.env.BASE_URL
const MAIN: Screen = { _tag: 'main' }
const BROWSE: Screen = { _tag: 'browse' }
const PREFETCH_AHEAD = 3
const PREFETCH_CONCURRENCY = 4

const $ = (id: string) => document.getElementById(id) as HTMLElement

// Display preferences live under their own key, apart from study progress.
const PREFS_KEY = 'lid.ui'
const loadPrefs = (): view.Prefs => {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}')
    const obj = typeof raw === 'object' && raw !== null ? raw as Record<string, unknown> : {}
    const theme = obj.theme === 'light' || obj.theme === 'dark' ? obj.theme : 'system'
    return { en: obj.en === true, theme }
  } catch {
    return { en: false, theme: 'system' }
  }
}

// index.html applies the saved theme before first paint; this keeps it in sync after a change.
const applyTheme = (theme: view.Theme) => {
  const root = document.documentElement
  if (theme === 'system') delete root.dataset.theme
  else root.dataset.theme = theme
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')) {
    if (theme === 'system') meta.content = meta.media.includes('dark') ? '#131312' : '#fcf9f3'
    else meta.content = dark ? '#131312' : '#fcf9f3'
  }
}
const savePrefs = (prefs: view.Prefs) => {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)) } catch { /* private mode: keep it for this visit */ }
}

const getJson = (url: string) => Effect.tryPromise(() => fetch(url).then(r => r.json() as Promise<unknown>))

// Questions and translations load in parallel. Translations are optional: the app works without them.
const loadCatalog = Effect.all([
  getJson('data/questions.json').pipe(Effect.flatMap(decodeCatalog)),
  getJson('data/en.json').pipe(Effect.flatMap(decodeTranslations), Effect.orElseSucceed(() => ({}))),
], { concurrency: 'unbounded' }).pipe(
  Effect.map(([{ questions }, en]): view.Catalog => ({
    questions,
    byId: new Map(questions.map(q => [q.id, q])),
    en: new Map(Object.entries(en)),
  })),
)

// Explanations (data/explain.json) are only shown on a question's own page, so they load when one opens, never
// before the app starts. Null when they could not be loaded: the page then shows the question without them.
const loadExplain = getJson('data/explain.json').pipe(
  Effect.flatMap(decodeExplanations),
  Effect.map((e): ReadonlyMap<string, Explanation> => new Map(Object.entries(e))),
  Effect.orElseSucceed(() => null),
)

// Decoded images stay in the browser cache; each URL is fetched once.
const prefetched = new Set<string>()
const preload = (src: string) =>
  Effect.promise(() => {
    prefetched.add(src)
    const img = new Image()
    img.src = src
    return img.decode().catch(() => prefetched.delete(src))
  })

const prefetchAhead = (s: Session, catalog: view.Catalog) =>
  Effect.forEach(
    s.ids.slice(s.index, s.index + 1 + PREFETCH_AHEAD)
      .flatMap(id => catalog.byId.get(id)?.img ?? [])
      .filter(src => !prefetched.has(src)),
    preload,
    { concurrency: PREFETCH_CONCURRENCY, discard: true },
  )

const program = Effect.gen(function* () {
  const store = yield* Store
  // A page the build prerendered (scripts/prerender.mjs) arrives with its content already in #app:
  //  - "question" (/frage/21): the app draws the same view again, without animation, scroll or flash;
  //  - "static" (/bundesland/bayern, /thema/…, /fragen-pdf, the full list at /katalog): the app leaves it as served.
  const served = $('app').dataset.prerendered
  const servedRoute = parseRoute(location.pathname, location.search, BASE)
  const staticHtml = served === 'static' ? $('app').innerHTML : null
  // The page's own title belongs to the page it was served as; every other screen has the app's (see render).
  const servedUrl = formatRoute(servedRoute, BASE)
  const servedTitle = document.title
  // A question page's explanation starts loading now, beside the questions, but the app does not wait for it:
  // until it arrives the served page (which has it) stays, and taps already work.
  let explainLoad: Promise<ReadonlyMap<string, Explanation> | null> | null = null
  const fetchExplain = () => (explainLoad ??= Effect.runPromise(loadExplain))
  if (servedRoute._tag === 'question') void fetchExplain()
  const catalog = yield* loadCatalog
  const reduce = update(catalog.byId)

  let state: AppState = yield* store.load
  if (state.session && !state.session.ids.every(id => catalog.byId.has(id))) state = { ...state, session: null }

  /** What covers the main screen (home or the session): the catalog, one question or the exam history. */
  let screen: Screen = MAIN
  let browse: view.BrowseState = { query: '', filter: 'all', page: 0 }
  let prefs = loadPrefs()
  applyTheme(prefs.theme)
  // Whether the browser promised to keep our storage; the backup card says so quietly. Unknown until it answers.
  let persisted: boolean | null = null
  /** The exam-date form on home is open. Any other screen closes it. */
  let editingExam = false
  let lastPosition = ''
  let positionChangedAt = 0
  // A second tap that lands on the card that just replaced the one you tapped is a double tap, not an answer.
  const DOUBLE_TAP_MS = 400
  const tapGuarded = new Set(['choose', 'next'])

  const pool = () => poolFor(catalog.questions, state.state)
  /** The catalog page on screen: browse.page clamped to the pages the current search and filter have. */
  const shownPage = () => view.browsePages(state, catalog, browse).page

  let explain: ReadonlyMap<string, Explanation> | null = null
  let explainLoading = false
  const wantExplain = () => {
    if (explain !== null || explainLoading) return
    explainLoading = true
    void fetchExplain().then(loaded => {
      explainLoading = false
      explain = loaded
      // A failed load may be tried again by the next question.
      if (!loaded) explainLoad = null
      if (loaded && screen._tag === 'question') render()
    })
  }
  /** Whether the next render takes over a prerendered page rather than drawing a new screen. */
  let hydrating = served !== undefined
  /**
   * The served question page (its id) while the app keeps its markup because the explanation has not arrived: the
   * app's own drawing would leave the explanation, topic and related questions out until then.
   */
  let keptQuestion: string | null = null

  // ---- Vorlesen ----
  // The speaker button reads the card on screen (src/domain/speech.ts says what). Any new screen or card, and the app
  // going to the background, stops it. Its state lives on the buttons, so a reading survives a redraw of the same card
  // (an answer, Merken, EN).
  const speech = createSpeech(() => syncSpeak())
  /** The question being read, while it is. */
  let speakingId: string | null = null
  /** The card (render position) whose question was read before its answer was shown: the next tap reads the rest. */
  let heardBefore: string | null = null
  function syncSpeak() {
    document.documentElement.classList.toggle('can-speak', speech.ready())
    if (!speech.speaking()) speakingId = null
    for (const btn of document.querySelectorAll<HTMLButtonElement>('#app .speak-toggle')) {
      const on = speakingId !== null && btn.dataset.arg === speakingId
      btn.classList.toggle('on', on)
      // A toggle keeps its name (WAI-ARIA APG): only aria-pressed says it reads; the tooltip may say what a tap does.
      btn.setAttribute('aria-pressed', String(on))
      btn.title = on ? 'Stopp' : 'Vorlesen'
    }
  }
  const stopSpeaking = () => { if (speech.speaking()) speech.stop() }
  /** The question card on screen that may be read aloud, and whether its answer shows. Never in the exam. */
  const speakable = (): { readonly id: string; readonly revealed: boolean } | null => {
    if (screen._tag === 'question') return { id: screen.id, revealed: true }
    const s = state.session
    if (screen._tag !== 'main' || !s || s.result !== null || s.mode === 'exam') return null
    const id = s.ids[s.index]
    return id === undefined ? null : { id, revealed: s.mode === 'learn' || s.picks[s.index] != null }
  }
  /** Tap (or V): reads the card, or stops when it is reading. Synchronous, inside the tap: iOS speaks only then. */
  const toggleSpeak = (id: string | undefined) => {
    if (speech.speaking()) return stopSpeaking()
    const card = speakable()
    const q = card && card.id === id ? catalog.byId.get(card.id) : undefined
    if (!card || !q || !speech.ready()) return
    const onlyReveal = card.revealed && heardBefore === lastPosition
    const pieces = readAloud(q, { revealed: card.revealed, explanation: explain?.get(q.id)?.de, onlyReveal })
    // The question was heard before its answer showed: this tap reads only the rest, once; later taps read the whole card.
    if (!card.revealed) heardBefore = lastPosition
    else if (onlyReveal) heardBefore = null
    speakingId = q.id
    const run = speech.speak(pieces)
    syncSpeak()
    // The explanation is not here yet (it loads with the first question page or session card): read it once it is.
    if (card.revealed && explain === null) {
      void fetchExplain().then(loaded => {
        const de = loaded?.get(q.id)?.de
        if (de) speech.append(run, readAloud(q, { revealed: true, explanation: de, onlyReveal: true }).slice(1))
      })
    }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') stopSpeaking() })
  addEventListener('pagehide', stopSpeaking)

  let lastCard: { readonly first: string; readonly index: number } | null = null
  // Keyboard users keep their place: after a new screen or card, focus lands on the next useful control.
  // Touch users never get programmatic focus (it would open the iOS keyboard on the catalog search).
  let keyboardUser = false
  document.addEventListener('keydown', e => { if (e.key === 'Tab' || e.key.startsWith('Arrow') || e.key === 'Enter' || (e.key >= '1' && e.key <= '4')) keyboardUser = true }, true)
  document.addEventListener('pointerdown', () => { keyboardUser = false }, true)
  // In priority order (one selector list would pick by document order, i.e. the close button).
  const FOCUS_ORDER = ['button.answer:not(.chosen)', '.dock .primary', '.exam-dock .primary', '.actions button', '#search']
  const focusBest = (root: HTMLElement) => {
    for (const sel of FOCUS_ORDER) {
      const target = root.querySelector<HTMLElement>(sel)
      if (target) return target.focus({ preventScroll: true })
    }
  }

  /** The local day home was last drawn for: its countdown, Tagesziel and the date field's min belong to that day. */
  let renderedDay = formatDay(dayOf(Date.now()))
  const renderedAt = () => {
    const now = Date.now()
    renderedDay = formatDay(dayOf(now))
    return now
  }
  /** Home after local midnight (or back from the background on a new day) shows the new day, not yesterday's plan. */
  const refreshHomeIfNewDay = () => {
    if (document.visibilityState === 'visible' && state.session === null && screen._tag === 'main' && formatDay(dayOf(Date.now())) !== renderedDay) render()
  }
  const armMidnight = () => {
    const now = Date.now()
    const today = dayOf(now)
    setTimeout(() => { refreshHomeIfNewDay(); armMidnight() }, startOf({ ...today, d: today.d + 1 }) - now + 1000)
  }

  const render = () => {
    const s = state.session
    if (screen._tag !== 'main' || s !== null) editingExam = false
    const position = `${screen._tag}:${screen._tag === 'question' ? screen.id : ''}:${s?.ids[0] ?? ''}:${s?.index ?? ''}:${s?.result !== null}`
    const moved = position !== lastPosition
    // A new screen or card ends the reading of the last one.
    if (moved) { stopSpeaking(); heardBefore = null }
    const app = $('app')
    const hydrate = hydrating
    hydrating = false
    // A served page the app keeps (a question, a static page) stays put; any other screen replaces it like a new one
    // (e.g. /katalog?seite=3 served the full list), from the top.
    const tookOver = hydrate && screen._tag !== 'static' && screen._tag !== 'question'
    // Only a new screen or card eases in; re-rendering the same card (an answer, a toggle) stays still.
    // After the system's own back animation (iOS edge swipe) we don't animate a second time, nor over a page that is already there.
    app.classList.toggle('enter', moved && !systemAnimated && (!hydrate || tookOver))
    systemAnimated = false
    // Moving within a session slides the next card in from the side it came from, like turning a page.
    const card = s && s.result === null && screen._tag === 'main' ? { first: s.ids[0] ?? '', index: s.index } : null
    app.dataset.from = card && lastCard && card.first === lastCard.first && card.index !== lastCard.index
      ? (card.index > lastCard.index ? 'next' : 'prev') : ''
    lastCard = card
    app.dataset.screen = screen._tag
    const asked = screen._tag === 'question' ? catalog.byId.get(screen.id) : undefined
    // Redrawing the same card (Merken, a filter chip, EN) replaces the focused control; a keyboard user keeps their place on its twin.
    const prev = document.activeElement
    const keep = !moved && keyboardUser && prev instanceof HTMLElement && app.contains(prev) && prev.dataset.action
      ? `[data-action="${CSS.escape(prev.dataset.action)}"]` + (prev.dataset.arg !== undefined ? `[data-arg="${CSS.escape(prev.dataset.arg)}"]` : ':not([data-arg])')
      : null
    if (screen._tag === 'question') wantExplain()
    // Where cards can be read aloud, the explanation is read after the answer: have it ready before the tap.
    else if (speech.ready() && s && s.result === null && s.mode !== 'exam') wantExplain()
    const html =
      screen._tag === 'browse' ? view.browse(state, catalog, browse, prefs)
      : screen._tag === 'question' && asked ? view.questionPage(state, asked, catalog, prefs, screen.overCatalog, explain)
      : screen._tag === 'static' && staticHtml !== null ? staticHtml
      : screen._tag === 'verlauf' ? view.verlauf(state)
      : s === null ? view.home(state, catalog, prefs, persisted, { now: renderedAt(), editingExam })
      : s.result !== null ? view.result(s, catalog, prefs)
      : view.session(state, s, catalog, prefs)
    const waiting = screen._tag === 'question' && explain === null ? screen.id : null
    if (hydrate) {
      delete app.dataset.prerendered
      document.documentElement.classList.remove('app-only')
      // The served question has its explanation; the app's drawing does not yet. Keep the page until it arrives.
      if (waiting !== null) keptQuestion = waiting
      // Identical markup (a first visit) keeps the served nodes: the heading and images are not painted twice.
      // A returning visitor's page differs only in place (status, Merken), so replacing it shifts nothing.
      else if (!sameMarkup(app, html)) app.innerHTML = html
    } else if (keptQuestion !== null && screen._tag === 'question' && screen.id === keptQuestion) {
      // Still the served page: a tap before the explanation came (Merken, EN) redraws only the card.
      if (waiting !== null) replaceCard(app, html)
      else {
        keptQuestion = null
        if (!sameMarkup(app, html)) app.innerHTML = html
      }
    } else {
      keptQuestion = null
      app.innerHTML = html
    }
    $('confirm').innerHTML = ''
    dialogLayer = false
    // The crawlable "Über diese App" text belongs to the home screen only.
    const about = document.getElementById('about')
    if (about) about.hidden = !(screen._tag === 'main' && s === null)
    if (moved && (!hydrate || tookOver)) {
      scrollTo(0, 0)
      positionChangedAt = performance.now()
      if (keyboardUser) focusBest(app)
    } else if (keep) app.querySelector<HTMLElement>(keep)?.focus({ preventScroll: true })
    lastPosition = position
    syncSpeak()
    updateClock()
    if (s && s.result === null) Effect.runFork(prefetchAhead(s, catalog))
    syncHistory()
    // After the sync, so a bookmark or a home-screen icon made now gets the title of what is on screen. (urlNow, not
    // location: a closing layer rewrites the URL only after its popstate.) Canonical and robots stay as served.
    document.title = urlNow() === servedUrl ? servedTitle : view.APP_TITLE
  }

  // ---- Back navigation ----
  // An open view (a session, the catalog, a question, the history) owns one history entry, the zoomed
  // image one more. Then the iOS edge swipe (also in the home-screen app), Android's back gesture and the
  // browser's back button close them, with no gesture code of ours. Never one entry per card.
  // Safari and Chrome skip entries pushed without a tap or key press (WebKit 248303), so we only ever push
  // while handling one; anything else waits for the next tap. Going back needs no such permission.
  //
  // ---- URLs ----
  // The URL is a projection of what is on screen (routeOf), written on every sync. How a change maps:
  //  - A new layer while handling a tap/key (home → Lernen, catalog → Frage, a zoom, a tapped dialog):
  //    pushState({lid: depth+1}, url). The pushed URL is the screen at that moment; a zoom or dialog
  //    entry repeats its view's URL.
  //  - Anything else on the same layer: replaceState(history.state, url), keeping {lid}. That is every
  //    card change, answer, result, search keystroke (debounced), filter chip and page turn.
  //  - A layer closed (X, Esc, a finished leave): history.go(back) as before; the URL of the entry we land
  //    on is rewritten by the sync that follows its popstate (selfPop), never by the closing render.
  //  - Showing a view with no entry for it (cold deep link, reload, or the exam's "leave?" question after
  //    back): replace the current entry's URL; the entry itself is pushed lazily on the next tap.
  //  - Arriving on an entry deeper than the screen (browser forward, or a reload of a deep entry): open
  //    what its URL names (applyRoute). That never pushes; if the URL names nothing that still exists
  //    (a session that is gone), the sync steps back to the entry below, whose URL is the right one.
  // So entry n always has {lid: n}, and the entry at depth 0 is home once the user has tapped anything.
  const zoom = $('zoom')
  const inView = () => screen._tag !== 'main' || state.session !== null
  /** Entries the open views own: a question opened from the catalog sits one layer above the catalog. */
  const viewDepth = () => (screen._tag === 'question' && screen.overCatalog ? 2 : inView() ? 1 : 0)
  // A dialog opened by a tap gets its own entry too, so back closes the dialog and keeps the view's entry.
  let dialogLayer = false
  const wantedDepth = () => viewDepth() + (zoom.hidden ? 0 : 1) + (dialogLayer ? 1 : 0)
  const depthOf = (st: unknown) =>
    typeof st === 'object' && st !== null && 'lid' in st && typeof st.lid === 'number' ? st.lid : 0
  let depth = depthOf(history.state)
  let selfPop = false
  let userInput = false
  let systemAnimated = false
  const urlNow = () => formatRoute(routeOf(screen, browse, state.session), BASE)
  function syncHistory() {
    const want = wantedDepth()
    // Entry 0 is home once the user has tapped: a cold deep link's entry becomes / under the view's new entry,
    // so going back onto it later closes the view, and a depth-0 entry that still names a view is an untapped deep link.
    const home = formatRoute({ _tag: 'home' }, BASE)
    if (userInput && depth === 0 && want > 0 && location.pathname + location.search !== home) {
      try { history.replaceState(history.state, '', home) } catch { /* Safari replace limit */ }
    }
    if (userInput) while (depth < want) history.pushState({ lid: ++depth }, '', urlNow())
    if (want < depth) {
      // Leave the URL alone until we are back on the right entry; its popstate syncs again.
      if (!selfPop) {
        selfPop = true
        history.go(want - depth)
      }
      return
    }
    const url = urlNow()
    if (url === location.pathname + location.search) return
    // Safari throws after 100 replaces in 30 s; the next change writes the URL again.
    try { history.replaceState(history.state, '', url) } catch { /* keep the old URL for now */ }
  }
  // Typing writes ?suche= once the fingers rest, not per keystroke (see Safari's limit above).
  let urlTimer: ReturnType<typeof setTimeout> | undefined
  const syncSoon = () => {
    clearTimeout(urlTimer)
    urlTimer = setTimeout(syncHistory, 300)
  }
  /** Runs a handler for a tap or key press, the only time a history entry may be added. */
  const asUser = (handler: () => void) => {
    userInput = true
    try {
      syncHistory()
      handler()
    } finally {
      userInput = false
    }
  }
  window.addEventListener('popstate', e => {
    depth = depthOf(e.state)
    if (selfPop) {
      selfPop = false
      // Back on the catalog's entry from a question that was reloaded: the entry's URL still knows the
      // search and page that this fresh page load forgot. (Otherwise it already equals the screen.)
      const landed = parseRoute(location.pathname, location.search, BASE)
      if (screen._tag === 'browse' && landed._tag === 'catalog' && formatRoute(landed, BASE) !== urlNow()) {
        applyRoute(landed, depth)
        render()
      }
      return syncHistory()
    }
    systemAnimated = (e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition === true
    if (depth > wantedDepth()) {
      // The user went forward: reopen what that entry shows. Zoom and dialogs are not restored.
      applyRoute(parseRoute(location.pathname, location.search, BASE), depth)
      render()
    }
    // The user went back: close the topmost layer, as the X would. An exam with answers asks first;
    // its entry comes back with the next tap ("Weiter schreiben").
    else if (!zoom.hidden && depth < wantedDepth()) closeZoom()
    else if ($('confirm').innerHTML && dialogLayer && depth < wantedDepth()) confirm('')
    else if ($('confirm').innerHTML && !inView()) confirm('')
    else if (inView() && depth < viewDepth()) {
      // Back from a question onto the catalog's entry (e.g. after a reload): that entry's URL still knows the
      // search, filter and page, so reopen it from there instead of from this page load's defaults.
      const landed = parseRoute(location.pathname, location.search, BASE)
      if (screen._tag === 'question' && screen.overCatalog && depth === 1 && landed._tag === 'catalog') {
        applyRoute(landed, depth)
        render()
      } else {
        // A jump of several entries (long-press back menu) closes every view above the landed one. Stop when a
        // leave changes nothing: an exam with answers asks first.
        let before: number
        do { before = viewDepth(); actions.leave!(undefined) }
        while (inView() && depth < viewDepth() && viewDepth() < before)
      }
    }
    systemAnimated = false
    syncHistory()
  })

  const openZoom = (src: string) => {
    zoom.querySelector('img')!.src = src
    zoom.classList.remove('full')
    zoom.style.transform = ''
    zoom.hidden = false
    syncHistory()
  }
  function closeZoom() {
    zoom.hidden = true
    zoom.classList.remove('full')
    zoom.style.transform = ''
    zoom.style.opacity = ''
    syncHistory()
  }

  /** Applies an action and saves; true when something changed. `dispatch` also redraws. */
  const set = (action: Action) => {
    const next = reduce(state, action)
    if (next === state) return false
    state = next
    Effect.runFork(store.save(state))
    return true
  }
  const dispatch = (action: Action) => { if (set(action)) render() }

  // ---- Arriving at a URL (cold start, reload, deep link, forward) ----
  // Never pushes history (there is no tap) and never throws away a saved session that the URL does not
  // name: a URL that names nothing shows the main screen, i.e. home or the session in progress, and the
  // sync then writes that screen's URL.
  const openLearnAt = (id: string | null) => {
    const s = state.session
    if (s?.mode === 'learn' && s.result === null) {
      const at = id === null ? s.index : s.ids.indexOf(id)
      if (at >= 0) return void set({ type: 'goto', index: at })
    }
    // A link never costs exam answers.
    if (s?.mode === 'exam' && s.result === null && s.picks.some(p => p !== null)) return
    if (id === null) {
      if (s === null || s.result !== null) set({ type: 'start', mode: 'learn', ids: learnQueue(pool(), state.read), now: Date.now() })
      return
    }
    // Official order (nothing counts as read here), beginning at that question; earlier cards stay one swipe back.
    const ordered = learnQueue(pool(), {})
    const at = ordered.indexOf(id)
    if (at < 0) return
    set({ type: 'start', mode: 'learn', ids: ordered, now: Date.now() })
    set({ type: 'goto', index: at })
  }
  const openSessionAt = (mode: 'practice' | 'exam', index: number | null) => {
    const s = state.session
    if (s?.mode === mode && s.result === null && index !== null) set({ type: 'goto', index })
  }
  const isServed = (route: Route) => staticHtml !== null && formatRoute(route, BASE) === formatRoute(servedRoute, BASE)
  function applyRoute(route: Route, at: number) {
    switch (route._tag) {
      case 'home':
      case 'result':
        // A result shows when the saved session has one; otherwise the main screen is the right fallback.
        screen = MAIN
        return
      case 'catalog':
        // A visitor's first look at /katalog (no search, no app entry yet) is the full prerendered list; the app's
        // own catalog takes over from its button, and for any /katalog?… or a reload of an app entry.
        if (at === 0 && isServed(route) && formatRoute(route, BASE) === formatRoute({ _tag: 'catalog', query: '', filter: 'all', page: 0 }, BASE)) {
          screen = { _tag: 'static', route }
          return
        }
        screen = BROWSE
        // A page past the end (?seite=999) shows the last page; keep the page that is shown, so the URL and page turns agree.
        browse = { query: route.query, filter: route.filter, page: route.page }
        browse = { ...browse, page: shownPage() }
        return
      case 'verlauf':
        screen = { _tag: 'verlauf' }
        return
      case 'state':
      case 'topic':
      case 'pdfs':
        // Only this page's own document has its content; elsewhere (the offline shell) the main screen stands in.
        screen = isServed(route) ? { _tag: 'static', route } : MAIN
        return
      case 'question':
        // Over the catalog when it was opened from there: forward from the list, or a reload of that deeper entry.
        screen = catalog.byId.has(route.id) ? { _tag: 'question', id: route.id, overCatalog: screen._tag === 'browse' || at >= 2 } : MAIN
        return
      case 'learn':
        screen = MAIN
        return openLearnAt(route.id)
      case 'practice':
      case 'exam':
        screen = MAIN
        return openSessionAt(route._tag, route.index)
    }
  }

  // Synchronous on purpose: the view's history entry must be added while the tap is still being handled.
  const startWith = (mode: Session['mode'], pick: Effect.Effect<ReadonlyArray<string>>) =>
    dispatch({ type: 'start', mode, ids: Effect.runSync(pick), now: Date.now() })

  const confirm = (html: string) => {
    const box = $('confirm')
    box.innerHTML = html
    // The safe choice (Abbrechen, Weiter schreiben, OK) takes focus, so Enter never throws work away.
    dialogLayer = html !== '' && userInput
    if (html) box.querySelector<HTMLElement>('.row button')?.focus({ preventScroll: true })
    syncHistory()
  }

  const actions: Record<string, (arg: string | undefined) => void> = {
    startLearn: () => dispatch({ type: 'start', mode: 'learn', ids: learnQueue(pool(), state.read), now: Date.now() }),
    startPractice: () => startWith('practice', smartPick(pool(), state.progress, state.read, PRACTICE_SIZE, Date.now())),
    startWeak: () => startWith('practice', smartPick(pool().filter(q => statusOf(state.progress[q.id]) === 'weak'), state.progress, {}, Infinity, Date.now())),
    startState: () => { if (state.state) startWith('practice', statePractice(catalog.questions, state.state, state.progress, state.read, Date.now())) },
    startMarked: () => startWith('practice', smartPick(pool().filter(q => q.id in state.marked), state.progress, state.read, Infinity, Date.now())),
    startExam: () => { if (state.state) startWith('exam', composeExam(catalog.questions, state.state)) },
    // What is left of today's goal towards the exam date, in practice priority.
    startGoal: () => {
      const now = Date.now()
      const plan = dailyPlan(pool(), state.progress, state.read, state.examDate, now)
      // Only questions not answered yet today (goalPool): finishing the session reaches the goal.
      if (plan && plan.remaining > 0) startWith('practice', smartPick(goalPool(pool(), state.progress, now), state.progress, state.read, plan.remaining, now))
    },
    editExamDate: () => {
      editingExam = true
      render()
      // Open the date wheel / calendar at once, while the tap still counts as the user's (showPicker needs that).
      const input = document.querySelector<HTMLInputElement>('#exam-date')
      input?.focus({ preventScroll: true })
      try { input?.showPicker?.() } catch { /* not supported, or not allowed here: the field is there to tap */ }
    },
    cancelExamDate: () => { editingExam = false; render() },
    clearExamDate: () => { editingExam = false; set({ type: 'setExamDate', date: null }); render() },
    retryWrong: () => {
      const s = state.session
      if (!s) return
      const wrong = s.ids.flatMap((id, i) => (catalog.byId.get(id)?.s === s.picks[i] ? [] : [catalog.byId.get(id)!]))
      startWith('practice', smartPick(wrong, {}, {}, Infinity, Date.now()))
    },
    choose: arg => dispatch({ type: 'choose', choice: Number(arg) as Choice, now: Date.now() }),
    next: () => dispatch({ type: 'next', now: Date.now() }),
    goto: arg => dispatch({ type: 'goto', index: Number(arg) }),
    askSubmit: () => state.session && confirm(view.confirmSubmit(state.session)),
    submit: () => dispatch({ type: 'finish', now: Date.now() }),
    closeConfirm: () => confirm(''),
    leave: () => {
      const s = state.session
      // A question opened from the catalog goes back to the list; every other cover goes back to the main screen.
      if (screen._tag === 'question' && screen.overCatalog) { screen = BROWSE; return render() }
      if (screen._tag !== 'main') { screen = MAIN; return render() }
      if (s && s.mode === 'exam' && s.result === null && s.picks.some(p => p !== null)) return confirm(view.confirmLeave())
      dispatch({ type: 'leave' })
    },
    leaveNow: () => dispatch({ type: 'leave' }),
    browse: () => { screen = BROWSE; render() },
    openQuestion: arg => {
      if (arg === undefined || !catalog.byId.has(arg)) return
      screen = { _tag: 'question', id: arg, overCatalog: screen._tag === 'browse' }
      render()
    },
    openVerlauf: () => { screen = { _tag: 'verlauf' }; render() },
    // Never during the exam: the switch is not on its cards, and keys check the mode.
    speak: arg => toggleSpeak(arg),
    toggleMark: arg => { if (arg !== undefined && catalog.byId.has(arg)) dispatch({ type: 'toggleMark', id: arg, now: Date.now() }) },
    filter: arg => { browse = { ...browse, filter: arg as CatalogFilter, page: 0 }; render() },
    page: arg => turnPage(Number(arg)),
    toggleEn: () => { prefs = { ...prefs, en: !prefs.en }; savePrefs(prefs); render() },
    setTheme: arg => {
      if (arg !== 'system' && arg !== 'light' && arg !== 'dark') return
      prefs = { ...prefs, theme: arg }
      savePrefs(prefs)
      applyTheme(arg)
      render()
    },
    exportBackup: () => {
      const day = new Date().toISOString().slice(0, 10)
      const file = new File([exportBackup(state)], `lid-fortschritt-${day}.json`, { type: 'application/json' })
      // iOS: the share sheet offers "In Dateien sichern" (iCloud Drive). Elsewhere: a normal download.
      if (navigator.canShare?.({ files: [file] })) {
        navigator.share({ files: [file] }).catch(() => {})
        return
      }
      const url = URL.createObjectURL(file)
      const link = Object.assign(document.createElement('a'), { href: url, download: file.name })
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    },
    importBackup: () => {
      const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' })
      input.addEventListener('change', () => {
        const file = input.files?.[0]
        if (!file) return
        Effect.runPromise(Effect.promise(() => file.text()).pipe(
          Effect.flatMap(importBackup),
          Effect.match({
            onFailure: () => confirm(view.notice('Diese Datei ist keine LiD-Sicherung. Dein Fortschritt ist unverändert.')),
            onSuccess: restored => {
              screen = MAIN
              dispatch({ type: 'restore', state: restored })
              confirm(view.notice('Fortschritt wiederhergestellt.'))
            },
          }),
        ))
      })
      input.click()
    },
  }

  // Swipes: between cards in a session, between pages in the catalog.
  const inCatalog = () => screen._tag === 'browse'
  const pageStep = (dir: 'next' | 'prev') => shownPage() + (dir === 'next' ? 1 : -1)
  const swiping = installSwipes({
    surface: () => inCatalog() ? document.getElementById('list')
      : state.session && state.session.result === null && screen._tag === 'main' ? document.querySelector<HTMLElement>('#app .question')
      : null,
    canMove: dir => inCatalog()
      ? view.browsePages(state, catalog, { ...browse, page: pageStep(dir) }).page !== shownPage()
      : state.session !== null && swipeAction(state.session, dir, Date.now()) !== null,
    onSwipe: dir => {
      if (inCatalog()) return turnPage(pageStep(dir))
      const action = state.session && swipeAction(state.session, dir, Date.now())
      if (action) dispatch(action)
    },
  })

  // Swipe a zoomed (fitted) image down to put it away, like Photos.
  {
    let start: { id: number; y: number } | null = null
    zoom.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' && e.isPrimary && !zoom.classList.contains('full')) start = { id: e.pointerId, y: e.clientY }
    })
    zoom.addEventListener('pointermove', e => {
      if (!start || e.pointerId !== start.id) return
      const dy = Math.max(0, e.clientY - start.y)
      zoom.style.transform = `translateY(${dy}px)`
      zoom.style.opacity = String(Math.max(0.3, 1 - dy / 400))
    })
    const done = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return
      const dy = e.clientY - start.y
      start = null
      // A drag is not a tap: don't let it also toggle the size or close.
      if (Math.abs(dy) > 10) zoomSwiped = performance.now()
      if (dy > 90) return closeZoom()
      zoom.style.transform = ''
      zoom.style.opacity = ''
    }
    zoom.addEventListener('pointerup', done)
    zoom.addEventListener('pointercancel', e => { if (start && e.pointerId === start.id) { start = null; zoom.style.transform = ''; zoom.style.opacity = '' } })
  }
  let zoomSwiped = 0

  document.addEventListener('click', e => {
    // Plain links (a question page's previous/next, the Bundesland and topic pages) load that page, as on any website.
    if ((e.target as HTMLElement).closest('a[href]:not([data-action])')) return
    // In-app links (catalog → /frage/21) are routed here; with a modifier key the browser opens them as usual.
    const link = (e.target as HTMLElement).closest('a[data-action]')
    if (link) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
      e.preventDefault()
    }
    asUser(() => onTap(e))
  })
  const onTap = (e: MouseEvent) => {
    const target = e.target as HTMLElement
    if (swiping()) return
    if (target.closest('#zoom')) {
      if (performance.now() - zoomSwiped < 350) return
      if (target.tagName === 'IMG' && !zoom.classList.contains('full')) zoom.classList.add('full')
      else closeZoom()
      return
    }
    if (target.matches('.qimg, div.answer img')) return openZoom((target as HTMLImageElement).src)
    const el = target.closest<HTMLElement>('[data-action]')
    if (!el || (el as HTMLButtonElement).disabled) return
    const action = el.dataset.action!
    if (tapGuarded.has(action) && performance.now() - positionChangedAt < DOUBLE_TAP_MS) return
    actions[action]?.(el.dataset.arg)
  }

  document.addEventListener('change', e => {
    const el = e.target as HTMLSelectElement
    if (el.dataset.change === 'setState') {
      dispatch({ type: 'setState', state: isStateCode(el.value) ? el.value : null })
    }
  })

  // The exam-date form (Speichern, or Enter / Go in the field). Saved only on submit: iOS reports every turn
  // of the date wheel as a change, and redrawing then would close the wheel under the finger.
  document.addEventListener('submit', e => {
    const form = e.target as HTMLFormElement
    if (form.dataset.form !== 'examDate') return
    e.preventDefault()
    const input = form.querySelector<HTMLInputElement>('#exam-date')
    if (!input) return
    // The form may have stayed open across midnight: today's min, not the one it was drawn with.
    input.min = formatDay(dayOf(Date.now()))
    if (!input.checkValidity() || parseDay(input.value) === null || input.value < input.min) return void input.reportValidity()
    editingExam = false
    set({ type: 'setExamDate', date: input.value })
    render()
  })

  document.addEventListener('input', e => {
    const el = e.target as HTMLInputElement
    if (el.dataset.input !== 'search') return
    browse = { ...browse, query: el.value, page: 0 }
    $('list').innerHTML = view.browseList(state, catalog, browse, prefs)
    syncSoon()
  })

  // Catalog pages: only the list is redrawn; the top of the new page comes into view.
  const turnPage = (to: number) => {
    const { page, pages } = view.browsePages(state, catalog, { ...browse, page: to })
    const from = shownPage()
    if (page === from) return
    const back = page < from
    browse = { ...browse, page }
    const list = $('list')
    list.innerHTML = view.browseList(state, catalog, browse, prefs)
    // The new page slides in from the side it came from, like the cards in a session.
    delete list.dataset.from
    void list.offsetWidth
    list.dataset.from = back ? 'prev' : 'next'
    // Gone once played, so a later drag's inline transform is never held by the animation.
    list.addEventListener('animationend', () => { delete list.dataset.from }, { once: true })
    syncHistory()
    // Below the sticky top bar, not under it.
    const bar = $('app').querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0
    const top = list.getBoundingClientRect().top
    if (top < bar) scrollTo({ top: scrollY + top - bar - 8 })
    if (keyboardUser) {
      const btns = list.querySelectorAll<HTMLButtonElement>('.pager button')
      const want = back && page > 0 ? btns[0] : !back && page < pages - 1 ? btns[1] : btns[back ? 1 : 0]
      want?.focus({ preventScroll: true })
    }
  }

  // Desktop: 1–4 (or A–D) answer, ← → move between cards like a swipe, Enter goes on, Esc closes.
  document.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    // Enter (iOS: Go) in the search box with a question number ("21", "by 3") opens that question.
    if (e.key === 'Enter' && (e.target as HTMLElement).matches('#search')) {
      const id = jumpTarget((e.target as HTMLInputElement).value)
      if (id !== null && catalog.byId.has(id)) {
        e.preventDefault()
        ;(e.target as HTMLInputElement).blur()
        asUser(() => actions.openQuestion!(id))
      }
      return
    }
    if (e.key === 'Escape') {
      if (!zoom.hidden) closeZoom()
      else if ($('confirm').innerHTML) confirm('')
      else if (inView() && !(e.target as HTMLElement).matches('input')) actions.leave!(undefined)
      return
    }
    if (screen._tag === 'browse' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !(e.target as HTMLElement).matches('input, select')
      && zoom.hidden) {
      e.preventDefault()
      return turnPage(shownPage() + (e.key === 'ArrowRight' ? 1 : -1))
    }
    if ((e.target as HTMLElement).matches('input, select') || !zoom.hidden || $('confirm').innerHTML) return
    // M merkt the question on screen (B too where it is not an answer letter: Lernen and a single question).
    const key = e.key.toLowerCase()
    if (screen._tag === 'question' && (key === 'm' || key === 'b')) return actions.toggleMark!(screen.id)
    // V liest vor (or stops), wherever the card has the speaker button: not in the exam.
    if (key === 'v' && view.AUDIO) {
      const card = speakable()
      if (card) toggleSpeak(card.id)
      return
    }
    const s = state.session
    if (!s || s.result !== null || screen._tag !== 'main') return
    if (s.mode !== 'exam' && (key === 'm' || (key === 'b' && s.mode === 'learn'))) return actions.toggleMark!(s.ids[s.index])
    asUser(() => keyInSession(e, s))
  })
  const keyInSession = (e: KeyboardEvent, s: Session) => {
    const letter = 'abcd'.indexOf(e.key.toLowerCase())
    const pick = e.key >= '1' && e.key <= '4' ? Number(e.key) - 1 : letter
    if (pick >= 0 && s.mode !== 'learn' && (s.mode === 'exam' || s.picks[s.index] === null)) return actions.choose!(String(pick))
    const dir = e.key === 'ArrowRight' ? 'next' : e.key === 'ArrowLeft' ? 'prev' : e.key === 'Enter' && s.mode !== 'exam' ? 'next' : null
    if (dir === null) return
    // Enter on a focused button is that button's click; don't do it twice.
    if (e.key === 'Enter' && (e.target as HTMLElement).closest('button')) return
    const action = swipeAction(s, dir, Date.now())
    if (action) { e.preventDefault(); dispatch(action) }
  }

  function updateClock() {
    const s = state.session
    const clock = document.getElementById('clock')
    if (!clock || !s?.deadline) return
    const left = Math.max(0, s.deadline - Date.now())
    clock.textContent = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`
    clock.classList.toggle('urgent', left < 5 * 60000)
  }

  // iOS freezes timers in the background; catch up on the exam deadline as soon as the app is visible again.
  const catchUp = () => {
    if (document.visibilityState === 'visible' && state.session?.deadline != null) dispatch({ type: 'tick', now: Date.now() })
    refreshHomeIfNewDay()
  }
  armMidnight()
  document.addEventListener('visibilitychange', catchUp)
  addEventListener('pageshow', catchUp)

  setInterval(() => {
    if (state.session?.deadline == null || state.session.result !== null) return
    dispatch({ type: 'tick', now: Date.now() })
    updateClock()
  }, 1000)

  // The URL decides what opens: /katalog?seite=2, /frage/by-3, /lernen/57 after a reload, and so on.
  const arrived = servedRoute
  // "Mit Bayern üben" on a Bundesland page links to /?land=by: that tap chooses the state; the sync then writes /.
  // Never under a session that is still running (an exam drawn for another state): that comes back first, and says so.
  const land = arrived._tag === 'home' ? landOf(location.search) : null
  const busy = state.session !== null && state.session.result === null
  if (land && !busy) set({ type: 'setState', state: land })
  applyRoute(arrived, depth)
  render()
  if (land && busy && land !== state.state) {
    confirm(view.notice(`Du bist mitten in einer Sitzung. ${STATES[land]} kannst du danach auf der Startseite wählen.`))
  }
  // Back onto the home entry below a view (e.g. after reloading mid-session): close the view. A depth-0 entry
  // whose URL names a view is an untapped cold deep link (forward/back onto it after an eviction); keep what it names.
  const arrival = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (arrival?.type === 'back_forward' && depth === 0 && inView() && arrived._tag === 'home') actions.leave!(undefined)
  catchUp()
  // Ask Safari/Chrome not to evict saved progress under storage pressure or after a break, then say how it went.
  void navigator.storage?.persist?.()
    .then(granted => granted || navigator.storage.persisted())
    .then(p => {
      persisted = p
      if (screen._tag === 'main' && state.session === null) render()
    }, () => {})
})

/** Swaps only the question card of the page in `el` for the one in `html` (the rest of a served page stays). */
const replaceCard = (el: HTMLElement, html: string) => {
  const probe = document.createElement('template')
  probe.innerHTML = html
  const fresh = probe.content.querySelector('article.question')
  const old = el.querySelector('article.question')
  if (fresh && old) old.replaceWith(fresh)
  else el.innerHTML = html
}

/** Whether `html` is what the element already shows, as the browser would serialise both. */
const sameMarkup = (el: HTMLElement, html: string) => {
  const probe = document.createElement('template')
  probe.innerHTML = html
  return probe.innerHTML === el.innerHTML
}

// The English pages (en/) are static; the app never claims them, even where a dev server would serve it there.
if (appOwns(location.pathname, BASE)) Effect.runPromise(program.pipe(Effect.provide(deviceLayer({ legacy: localStorage })))).catch(error => {
  // Visible even where the served page was hidden for the app (katalog.html's app-only).
  delete $('app').dataset.prerendered
  $('app').innerHTML = `<p class="center">Fragen konnten nicht geladen werden. Bitte neu laden.</p>`
  console.error(error)
})

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('sw.js')
