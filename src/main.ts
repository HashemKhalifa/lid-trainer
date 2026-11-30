import './style.css'
import { Effect, Schema } from 'effect'
import { type Action, update } from './domain/app'
import { decodeCatalog, decodeTranslations } from './domain/catalog'
import type { AppState, Choice, Session } from './domain/model'
import { StateCode } from './domain/model'
import { PRACTICE_SIZE, type Status, composeExam, learnQueue, poolFor, smartPick, statusOf } from './domain/rules'
import { Store, deviceLayer, exportBackup, importBackup } from './services/Store'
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
  let browse: view.BrowseState = { query: '', filter: 'all' }
  let prefs = loadPrefs()
  applyTheme(prefs.theme)
  let lastPosition = ''
  let positionChangedAt = 0
  // A second tap that lands on the card that just replaced the one you tapped is a double tap, not an answer.
  const DOUBLE_TAP_MS = 400
  const tapGuarded = new Set(['choose', 'next'])

  const pool = () => poolFor(catalog.questions, state.state)

  const render = () => {
    const s = state.session
    const position = `${screen}:${s?.ids[0] ?? ''}:${s?.index ?? ''}:${s?.result !== null}`
    const moved = position !== lastPosition
    const app = $('app')
    // Only a new screen or card eases in; re-rendering the same card (an answer, a toggle) stays still.
    app.classList.toggle('enter', moved)
    app.dataset.screen = screen
    app.innerHTML =
      screen === 'browse' ? view.browse(state, catalog, browse, prefs)
      : s === null ? view.home(state, catalog, prefs)
      : s.result !== null ? view.result(s, catalog, prefs)
      : view.session(state, s, catalog, prefs)
    $('confirm').innerHTML = ''
    // The crawlable "Über diese App" text belongs to the home screen only.
    const about = document.getElementById('about')
    if (about) about.hidden = !(screen === 'main' && s === null)
    if (moved) {
      scrollTo(0, 0)
      positionChangedAt = performance.now()
    }
    lastPosition = position
    updateClock()
    if (s && s.result === null) Effect.runFork(prefetchAhead(s, catalog))
  }

  const dispatch = (action: Action) => {
    const next = reduce(state, action)
    if (next === state) return
    state = next
    Effect.runFork(store.save(state))
    render()
  }

  const startWith = (mode: Session['mode'], pick: Effect.Effect<ReadonlyArray<string>>) =>
    Effect.runPromise(pick).then(ids => dispatch({ type: 'start', mode, ids, now: Date.now() }))

  const confirm = (html: string) => { $('confirm').innerHTML = html }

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
    filter: arg => { browse = { ...browse, filter: arg as Status | 'all' }; render() },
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

  document.addEventListener('click', e => {
    const target = e.target as HTMLElement
    const zoom = $('zoom')
    if (target.closest('#zoom')) {
      if (target.tagName === 'IMG' && !zoom.classList.contains('full')) zoom.classList.add('full')
      else { zoom.hidden = true; zoom.classList.remove('full') }
      return
    }
    if (target.matches('.qimg, div.answer img')) {
      zoom.querySelector('img')!.src = (target as HTMLImageElement).src
      zoom.hidden = false
      return
    }
    const el = target.closest<HTMLElement>('[data-action]')
    if (!el || (el as HTMLButtonElement).disabled) return
    const action = el.dataset.action!
    if (tapGuarded.has(action) && performance.now() - positionChangedAt < DOUBLE_TAP_MS) return
    actions[action]?.(el.dataset.arg)
  })

  document.addEventListener('change', e => {
    const el = e.target as HTMLSelectElement
    if (el.dataset.change === 'setState') {
      dispatch({ type: 'setState', state: isStateCode(el.value) ? el.value : null })
    }
  })

  document.addEventListener('input', e => {
    const el = e.target as HTMLInputElement
    if (el.dataset.input !== 'search') return
    browse = { ...browse, query: el.value }
    $('list').innerHTML = view.browseList(state, catalog, browse, prefs)
  })

  document.addEventListener('keydown', e => {
    const s = state.session
    if (!s || s.result !== null || (e.target as HTMLElement).matches('input, select')) return
    if (e.key >= '1' && e.key <= '4') actions.choose!(String(Number(e.key) - 1))
    else if (e.key === 'Escape') { $('zoom').hidden = true }
    else if (s.mode === 'exam' && e.key === 'ArrowLeft') actions.goto!(String(s.index - 1))
    else if (s.mode === 'exam' && e.key === 'ArrowRight') actions.goto!(String(s.index + 1))
    else if (s.mode !== 'exam' && (e.key === 'Enter' || e.key === 'ArrowRight') && (s.mode === 'learn' || s.picks[s.index] !== null)) actions.next!(undefined)
  })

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
  catchUp()
})

Effect.runPromise(program.pipe(Effect.provide(deviceLayer({ legacy: localStorage })))).catch(error => {
  $('app').innerHTML = `<p class="center">Fragen konnten nicht geladen werden. Bitte neu laden.</p>`
  console.error(error)
})

if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('sw.js')
// Ask Safari/Chrome not to evict saved progress under storage pressure or after a break.
void navigator.storage?.persist?.()
