import './style.css'
import { Effect, Schema } from 'effect'
import { type Action, update } from './domain/app'
import { decodeCatalog, decodeTranslations } from './domain/catalog'
import { swipeAction } from './domain/nav'
import type { AppState, Choice, Session } from './domain/model'
import { StateCode } from './domain/model'
import { PRACTICE_SIZE, type Status, composeExam, learnQueue, poolFor, smartPick, statusOf } from './domain/rules'
import { Store, deviceLayer, exportBackup, importBackup } from './services/Store'
import { installSwipes } from './ui/gestures'
import * as view from './ui/view'

const isStateCode = Schema.is(StateCode)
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
  const catalog = yield* loadCatalog
  const reduce = update(catalog.byId)

  let state: AppState = yield* store.load
  if (state.session && !state.session.ids.every(id => catalog.byId.has(id))) state = { ...state, session: null }

  let screen: 'main' | 'browse' = 'main'
  let browse: view.BrowseState = { query: '', filter: 'all', page: 0 }
  let prefs = loadPrefs()
  applyTheme(prefs.theme)
  let lastPosition = ''
  let positionChangedAt = 0
  // A second tap that lands on the card that just replaced the one you tapped is a double tap, not an answer.
  const DOUBLE_TAP_MS = 400
  const tapGuarded = new Set(['choose', 'next'])

  const pool = () => poolFor(catalog.questions, state.state)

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

  const render = () => {
    const s = state.session
    const position = `${screen}:${s?.ids[0] ?? ''}:${s?.index ?? ''}:${s?.result !== null}`
    const moved = position !== lastPosition
    const app = $('app')
    // Only a new screen or card eases in; re-rendering the same card (an answer, a toggle) stays still.
    // After the system's own back animation (iOS edge swipe) we don't animate a second time.
    app.classList.toggle('enter', moved && !systemAnimated)
    systemAnimated = false
    // Moving within a session slides the next card in from the side it came from, like turning a page.
    const card = s && s.result === null && screen === 'main' ? { first: s.ids[0] ?? '', index: s.index } : null
    app.dataset.from = card && lastCard && card.first === lastCard.first && card.index !== lastCard.index
      ? (card.index > lastCard.index ? 'next' : 'prev') : ''
    lastCard = card
    app.dataset.screen = screen
    app.innerHTML =
      screen === 'browse' ? view.browse(state, catalog, browse, prefs)
      : s === null ? view.home(state, catalog, prefs)
      : s.result !== null ? view.result(s, catalog, prefs)
      : view.session(state, s, catalog, prefs)
    $('confirm').innerHTML = ''
    dialogLayer = false
    // The crawlable "Über diese App" text belongs to the home screen only.
    const about = document.getElementById('about')
    if (about) about.hidden = !(screen === 'main' && s === null)
    if (moved) {
      scrollTo(0, 0)
      positionChangedAt = performance.now()
      if (keyboardUser) focusBest(app)
    }
    lastPosition = position
    updateClock()
    if (s && s.result === null) Effect.runFork(prefetchAhead(s, catalog))
    syncHistory()
  }

  // ---- Back navigation ----
  // An open view (a session or the catalog) owns one history entry, the zoomed image one more. Then the
  // iOS edge swipe (also in the home-screen app), Android's back gesture and the browser's back button close
  // them, with no gesture code of ours. Never one entry per card.
  // Safari and Chrome skip entries pushed without a tap or key press (WebKit 248303), so we only ever push
  // while handling one; anything else waits for the next tap. Going back needs no such permission.
  const zoom = $('zoom')
  const inView = () => screen === 'browse' || state.session !== null
  // A dialog opened by a tap gets its own entry too, so back closes the dialog and keeps the view's entry.
  let dialogLayer = false
  const wantedDepth = () => (inView() ? 1 : 0) + (zoom.hidden ? 0 : 1) + (dialogLayer ? 1 : 0)
  const depthOf = (st: unknown) =>
    typeof st === 'object' && st !== null && 'lid' in st && typeof st.lid === 'number' ? st.lid : 0
  let depth = depthOf(history.state)
  let selfPop = false
  let userInput = false
  let systemAnimated = false
  function syncHistory() {
    const want = wantedDepth()
    if (userInput) while (depth < want) history.pushState({ lid: ++depth }, '')
    if (want < depth && !selfPop) {
      selfPop = true
      history.go(want - depth)
    }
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
    if (selfPop) { selfPop = false; return syncHistory() }
    systemAnimated = (e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition === true
    // The user went back: close the topmost layer, as the X would. An exam with answers asks first;
    // its entry comes back with the next tap ("Weiter schreiben").
    if (!zoom.hidden && depth < wantedDepth()) closeZoom()
    else if ($('confirm').innerHTML && dialogLayer && depth < wantedDepth()) confirm('')
    else if ($('confirm').innerHTML && !inView()) confirm('')
    else if (inView() && depth < 1) actions.leave!(undefined)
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

  const dispatch = (action: Action) => {
    const next = reduce(state, action)
    if (next === state) return
    state = next
    Effect.runFork(store.save(state))
    render()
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
    startPractice: () => startWith('practice', smartPick(pool(), state.progress, state.read, PRACTICE_SIZE)),
    startWeak: () => startWith('practice', smartPick(pool().filter(q => statusOf(state.progress[q.id]) === 'weak'), state.progress, {}, Infinity)),
    startExam: () => { if (state.state) startWith('exam', composeExam(catalog.questions, state.state)) },
    retryWrong: () => {
      const s = state.session
      if (!s) return
      const wrong = s.ids.flatMap((id, i) => (catalog.byId.get(id)?.s === s.picks[i] ? [] : [catalog.byId.get(id)!]))
      startWith('practice', smartPick(wrong, {}, {}, Infinity))
    },
    choose: arg => dispatch({ type: 'choose', choice: Number(arg) as Choice, now: Date.now() }),
    next: () => dispatch({ type: 'next', now: Date.now() }),
    goto: arg => dispatch({ type: 'goto', index: Number(arg) }),
    askSubmit: () => state.session && confirm(view.confirmSubmit(state.session)),
    submit: () => dispatch({ type: 'finish', now: Date.now() }),
    closeConfirm: () => confirm(''),
    leave: () => {
      const s = state.session
      if (screen === 'browse') { screen = 'main'; return render() }
      if (s && s.mode === 'exam' && s.result === null && s.picks.some(p => p !== null)) return confirm(view.confirmLeave())
      dispatch({ type: 'leave' })
    },
    leaveNow: () => dispatch({ type: 'leave' }),
    browse: () => { screen = 'browse'; render() },
    filter: arg => { browse = { ...browse, filter: arg as Status | 'all', page: 0 }; render() },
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
              screen = 'main'
              dispatch({ type: 'restore', state: restored })
              confirm(view.notice('Fortschritt wiederhergestellt.'))
            },
          }),
        ))
      })
      input.click()
    },
  }

  const swiping = installSwipes({
    card: () => (state.session && state.session.result === null && screen === 'main'
      ? document.querySelector<HTMLElement>('#app .question') : null),
    canMove: dir => state.session !== null && swipeAction(state.session, dir, Date.now()) !== null,
    onSwipe: dir => {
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

  document.addEventListener('click', e => asUser(() => {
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
  }))

  document.addEventListener('change', e => {
    const el = e.target as HTMLSelectElement
    if (el.dataset.change === 'setState') {
      dispatch({ type: 'setState', state: isStateCode(el.value) ? el.value : null })
    }
  })

  document.addEventListener('input', e => {
    const el = e.target as HTMLInputElement
    if (el.dataset.input !== 'search') return
    browse = { ...browse, query: el.value, page: 0 }
    $('list').innerHTML = view.browseList(state, catalog, browse, prefs)
  })

  // Catalog pages: only the list is redrawn; the top of the new page comes into view.
  const turnPage = (to: number) => {
    const { page, pages } = view.browsePages(state, catalog, { ...browse, page: to })
    if (page === browse.page) return
    const back = page < browse.page
    browse = { ...browse, page }
    const list = $('list')
    list.innerHTML = view.browseList(state, catalog, browse, prefs)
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
    if (e.key === 'Escape') {
      if (!zoom.hidden) closeZoom()
      else if ($('confirm').innerHTML) confirm('')
      else if (inView() && !(e.target as HTMLElement).matches('input')) actions.leave!(undefined)
      return
    }
    if (screen === 'browse' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && !(e.target as HTMLElement).matches('input, select')
      && zoom.hidden) {
      e.preventDefault()
      return turnPage(browse.page + (e.key === 'ArrowRight' ? 1 : -1))
    }
    const s = state.session
    if (!s || s.result !== null || screen !== 'main' || !zoom.hidden || $('confirm').innerHTML) return
    if ((e.target as HTMLElement).matches('input, select')) return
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
  }
  document.addEventListener('visibilitychange', catchUp)
  addEventListener('pageshow', catchUp)

  setInterval(() => {
    if (state.session?.deadline == null || state.session.result !== null) return
    dispatch({ type: 'tick', now: Date.now() })
    updateClock()
  }, 1000)

  render()
  // Arrived by going back to an entry where no view was open (e.g. back after reloading mid-session): close it.
  const arrival = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (arrival?.type === 'back_forward' && depth === 0 && inView()) actions.leave!(undefined)
  catchUp()
})

Effect.runPromise(program.pipe(Effect.provide(deviceLayer({ legacy: localStorage })))).catch(error => {
  $('app').innerHTML = `<p class="center">Fragen konnten nicht geladen werden. Bitte neu laden.</p>`
  console.error(error)
})

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('sw.js')
// Ask Safari/Chrome not to evict saved progress under storage pressure or after a break.
void navigator.storage?.persist?.()
