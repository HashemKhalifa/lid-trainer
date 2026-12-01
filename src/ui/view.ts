import type { AppState, Choice, Question, Session, Translation } from '../domain/model'
import { STATES } from '../domain/model'
import { EXAM, MASTERED_STREAK, PRACTICE_SIZE, type Status, poolFor, statusOf, verdict } from '../domain/rules'
import { paginate } from '../domain/nav'

export interface Catalog {
  readonly questions: ReadonlyArray<Question>
  readonly byId: ReadonlyMap<string, Question>
  /** English translations by question id. Missing entries simply show no translation. */
  readonly en: ReadonlyMap<string, Translation>
}

export interface BrowseState {
  readonly query: string
  readonly filter: 'all' | Status
  readonly page: number
}

/** Per-device display preferences. Kept out of AppState: they say nothing about what you know. */
export type Theme = 'system' | 'light' | 'dark'

export interface Prefs {
  /** Show the English study translation under the German text. */
  readonly en: boolean
  /** Appearance. 'system' follows the phone's light/dark setting. */
  readonly theme: Theme
}

const THEMES: ReadonlyArray<readonly [Theme, string]> = [['system', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']]

const STATUS_LABEL: Record<Status, string> = { new: 'Neu', weak: 'Falsch', learning: 'Lernend', mastered: 'Sicher' }
const STATUS_ORDER: ReadonlyArray<Status> = ['mastered', 'learning', 'weak', 'new']

const esc = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
const label = (q: Question) => (q.state ? `${q.state} ${q.n}` : `Nr. ${q.n}`)
const act = (action: string, arg?: string | number) =>
  `data-action="${action}"${arg === undefined ? '' : ` data-arg="${arg}"`}`

// Line icons drawn like the ink strokes around them. Plain SVG, so no glyph ever turns into an emoji.
const ICONS = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  cross: 'M7 7l10 10M17 7L7 17',
  close: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  back: 'M19 12H5.5M11 6l-6 6 6 6',
  forward: 'M5 12h13.5M13 6l6 6-6 6',
  retry: 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3M6 3.5v3.7h3.7',
  list: 'M5 7h14M5 12h14M5 17h9',
  // Automatisch: a circle split in half, the dark half filled in.
  system: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16zM12 4v16',
  light: 'M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7zM12 2.8v2.2M12 19v2.2M2.8 12H5M19 12h2.2M5.5 5.5l1.6 1.6M16.9 16.9l1.6 1.6M5.5 18.5l1.6-1.6M16.9 7.1l1.6-1.6',
  dark: 'M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1z',
} as const
const icon = (name: keyof typeof ICONS) =>
  `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${name === 'system' ? '<path class="half" d="M12 4a8 8 0 0 0 0 16z"/>' : ''}<path d="${ICONS[name]}"/></svg>`
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const hasPictureAnswers = (q: Question) => q.img.length === 4

const imagesHtml = (q: Question) =>
  hasPictureAnswers(q) ? '' : q.img.map(src => `<img class="qimg" src="${src}" alt="Bild zur Frage" decoding="async">`).join('')

type AnswerMode = { readonly kind: 'pick'; readonly chosen: Choice | null } | { readonly kind: 'reveal'; readonly chosen: Choice | null }

const enText = (text: string) => `<small class="en" lang="en">${esc(text)}</small>`

const answersHtml = (q: Question, mode: AnswerMode, en: Translation | undefined) => {
  const pictures = hasPictureAnswers(q)
  return `<div class="answers ${pictures ? 'pictures' : ''}">${q.a.map((text, i) => {
    const reveal = mode.kind === 'reveal'
    const right = reveal && i === q.s
    const wrong = reveal && i === mode.chosen && i !== q.s
    const cls = [right ? 'right' : '', wrong ? 'wrong' : '', !reveal && i === mode.chosen ? 'chosen' : ''].join(' ')
    const img = pictures ? `<img src="${q.img[i]}" alt="${esc(text)}" decoding="async">` : ''
    // The mark repeats what the colour says, so right and wrong never depend on colour alone.
    const mark = right ? `<em class="mark" aria-label="richtig">${icon('check')}</em>` : wrong ? `<em class="mark" aria-label="falsch">${icon('cross')}</em>` : ''
    const body = `<b>${'ABCD'[i]}</b>${img}<span>${esc(text)}${en ? enText(en.a[i] ?? '') : ''}</span>${mark}`
    return reveal
      ? `<div class="answer ${cls}">${body}</div>`
      : `<button class="answer ${cls}" ${act('choose', i)}>${body}</button>`
  }).join('')}</div>`
}

interface CardOptions {
  readonly heading?: 'h2' | 'h3'
  /** The translation, when the card may offer one (never in the exam). */
  readonly en?: Translation | undefined
  readonly prefs: Prefs
  /** Show the EN switch on the card itself (the catalog has one switch for the whole list instead). */
  readonly toggle?: boolean
}

const enToggle = (on: boolean) =>
  `<button class="en-toggle ${on ? 'on' : ''}" ${act('toggleEn')} aria-pressed="${on}" aria-label="Englische Übersetzung zeigen">EN</button>`

const card = (q: Question, meta: string, mode: AnswerMode, o: CardOptions) => {
  const heading = o.heading ?? 'h2'
  const en = o.en && o.prefs.en ? o.en : undefined
  return `
  <article class="card question">
    <div class="meta"><p class="muted small">${meta}</p>${o.en && o.toggle !== false ? enToggle(o.prefs.en) : ''}</div>
    <${heading} lang="de">${esc(q.q)}</${heading}>
    ${en ? `<p class="en q-en" lang="en">${esc(en.q)}</p>` : ''}
    ${imagesHtml(q)}
    ${answersHtml(q, mode, en)}
  </article>`
}

/** An ensō-like ring: a quiet track and an ink stroke for the share done. */
const ring = (value: number, total: number, caption: string, kind: string) => {
  const r = 52
  const c = 2 * Math.PI * r
  const done = total ? (value / total) * c : 0
  const stroke = value ? `<circle class="done" cx="60" cy="60" r="${r}" stroke-dasharray="${done.toFixed(1)} ${c.toFixed(1)}"/>` : ''
  return `<figure class="ring ${kind}">
      <svg viewBox="0 0 120 120" aria-hidden="true"><circle class="track" cx="60" cy="60" r="${r}"/>${stroke}</svg>
      <figcaption><span class="num"><b>${value}</b>/${total}</span><span class="cap">${caption}</span></figcaption>
    </figure>`
}

const VERDICT_WORD = { citizenship: 'Einbürgerung', lid: 'bestanden', fail: 'nicht bestanden' } as const

export const home = (state: AppState, catalog: Catalog, prefs: Prefs) => {
  const pool = poolFor(catalog.questions, state.state)
  const counts: Record<Status, number> = { mastered: 0, learning: 0, weak: 0, new: 0 }
  for (const q of pool) counts[statusOf(state.progress[q.id])]++
  const read = pool.filter(q => q.id in state.read).length
  const bar = STATUS_ORDER.map(k => `<span class="seg ${k}" style="flex:${counts[k]}"></span>`).join('')
  const legend = STATUS_ORDER.map(k => `<span><i class="dot ${k}"></i>${STATUS_LABEL[k]} <b>${counts[k]}</b></span>`).join('')
  const options = Object.entries(STATES)
    .map(([code, name]) => `<option value="${code}" ${state.state === code ? 'selected' : ''}>${name}</option>`).join('')
  const exams = state.exams.slice(0, 5).map(e => {
    const v = verdict(e.score)
    return `<li><span>${new Date(e.date).toLocaleDateString('de-DE')}</span>
      <span class="${v}"><small>${VERDICT_WORD[v]}</small><b>${e.score}/${e.total}</b></span></li>`
  }).join('')
  const readAll = read === pool.length

  const action = (name: string, mark: string, title: string, hint: string, primary = false, extra = '') =>
    `<button class="${primary ? 'primary' : ''}" ${act(name)} ${extra}><i>${mark}</i><span class="t">${title}</span><small>${hint}</small></button>`

  return `
    <header class="home-head">
      <div class="home-top"><i class="flag" aria-hidden="true"></i>
      <div class="theme" role="radiogroup" aria-label="Darstellung">${THEMES.map(([value, name]) =>
        `<button role="radio" aria-checked="${prefs.theme === value}" aria-label="${name}" title="${name}" class="${prefs.theme === value ? 'on' : ''}" ${act('setTheme', value)}>${icon(value)}</button>`).join('')}</div></div>
      <h1>Leben in Deutschland</h1>
      <p class="muted">${pool.length} Fragen für ${state.state ? STATES[state.state] : 'dein Bundesland'}</p></header>
    <section class="card overview">
      <div class="rings">${ring(read, pool.length, 'Gelesen', 'read')}${ring(counts.mastered, pool.length, 'Sicher', 'mastered')}</div>
      <div class="bar" role="img" aria-label="Lernstand">${bar}</div>
      <div class="legend">${legend}</div>
      <p class="muted small hint">„Sicher“ heißt ${MASTERED_STREAK}× in Folge richtig.</p>
      <label class="field"><span>Bundesland</span>
        <select data-change="setState"><option value="">Bitte wählen …</option>${options}</select></label>
    </section>
    <section class="actions">
      ${action('startLearn', '1', 'Lernen', readAll ? 'Alles gelesen · nochmal von vorn' : `Fragen mit Lösung lesen · weiter bei&nbsp;${read + 1}`, !readAll)}
      ${action('startPractice', '2', 'Üben', `${PRACTICE_SIZE} Fragen · falsche & neue zuerst`, readAll)}
      ${counts.weak ? action('startWeak', icon('retry'), 'Fehler wiederholen', `${counts.weak} zuletzt falsch beantwortet`) : ''}
      ${action('startExam', '3', 'Prüfung simulieren',
        state.state ? `${EXAM.general + EXAM.state} Fragen · ${EXAM.minutes} Min · ab ${EXAM.passLiD} bestanden` : 'Erst Bundesland wählen',
        false, state.state ? '' : 'disabled')}
      ${action('browse', icon('list'), 'Katalog', 'Alle Fragen mit Lösung durchsuchen')}
    </section>
    ${exams ? `<section class="card"><h2>Letzte Prüfungen</h2><ul class="history">${exams}</ul></section>` : ''}
    <section class="card backup">
      <h2>Fortschritt sichern</h2>
      <p class="muted small">Dein Lernstand ist auf diesem Gerät gespeichert. Sichere ihn ab und zu als Datei, zum Beispiel in iCloud Drive. Dann bleibt er erhalten, auch wenn du die App löschst oder das Handy wechselst.</p>
      <div class="row"><button ${act('exportBackup')}>Sichern</button><button ${act('importBackup')}>Wiederherstellen</button></div>
    </section>
    <footer class="muted small">Offizieller BAMF-Fragenkatalog.<br>Bestanden ab ${EXAM.passLiD}/33, Einbürgerung ab ${EXAM.passCitizenship}/33.</footer>`
}

/** One quiet line of keyboard shortcuts. CSS shows it only where there is a mouse (and so a keyboard). */
const keys = (...parts: ReadonlyArray<string>) =>
  `<p class="kbd-hint small center">${parts.join(' · ')}<span> · <kbd>Esc</kbd> schließen</span></p>`

/** Sticky top bar with a hairline that fills as you go. `done` is a share from 0 to 1. */
const topbar = (title: string, right: string, done: number) =>
  `<div class="topbar"><button class="link" ${act('leave')} aria-label="Schließen">${icon('close')}</button>
    <span class="title">${title}</span><span class="right">${right}</span>
    <i class="line" style="--done:${Math.min(1, Math.max(0, done)).toFixed(4)}"></i></div>`

export const session = (state: AppState, s: Session, catalog: Catalog, prefs: Prefs) => {
  const id = s.ids[s.index]
  const q = id === undefined ? undefined : catalog.byId.get(id)
  if (q === undefined) return ''
  const chosen = s.picks[s.index] ?? null
  const last = s.index === s.ids.length - 1
  const en = catalog.en.get(q.id)

  if (s.mode === 'learn') {
    // Place the card in the official order (general first, then the state's), so "5 / 310" matches "Nr. 5".
    const pool = poolFor(catalog.questions, state.state)
    const total = pool.length
    const at = q.state === null ? q.n : pool.filter(p => p.state === null).length + q.n
    return `${topbar('Lernen', `${at} / ${total}`, at / total)}
      ${card(q, label(q), { kind: 'reveal', chosen: null }, { en, prefs })}
      <p class="muted small center tip">Lies Frage und Lösung einmal laut. Der Fortschritt wird gespeichert.</p>
      ${keys('<kbd>→</kbd> weiter', '<kbd>←</kbd> zurück')}
      <div class="dock"><button class="primary wide" ${act('next')}>${last ? 'Fertig' : 'Weiter'}</button></div>`
  }

  if (s.mode === 'practice') {
    const correct = s.ids.filter((qid, i) => s.picks[i] != null && s.picks[i] === catalog.byId.get(qid)?.s).length
    const before = chosen === null && state.progress[q.id] ? ` · ${STATUS_LABEL[statusOf(state.progress[q.id])]}` : ''
    const answered = chosen === null ? s.index : s.index + 1
    return `${topbar('Üben', `<span class="tally" aria-label="${correct} richtig">${icon('check')}${correct}</span>${s.index + 1} / ${s.ids.length}`, answered / s.ids.length)}
      ${card(q, `${label(q)}${before}`, chosen === null ? { kind: 'pick', chosen } : { kind: 'reveal', chosen }, { en, prefs })}
      ${keys('<kbd>A</kbd>–<kbd>D</kbd> antworten', '<kbd>→</kbd> weiter', '<kbd>←</kbd> zurück')}
      ${chosen === null ? '' : `<div class="dock"><button class="primary wide" ${act('next')}>${last ? 'Ergebnis' : 'Weiter'}</button></div>`}`
  }

  // The exam stays German only, like the real test.
  const answered = s.picks.filter(p => p !== null).length
  const grid = s.ids.map((_, i) =>
    `<button tabindex="-1" class="${i === s.index ? 'here' : ''} ${s.picks[i] != null ? 'done' : ''}" ${act('goto', i)} aria-label="Frage ${i + 1}${s.picks[i] != null ? ', beantwortet' : ''}"${i === s.index ? ' aria-current="step"' : ''}>${i + 1}</button>`).join('')
  return `${topbar('Prüfung', '<span id="clock"></span>', answered / s.ids.length)}
    <div class="grid" role="group" aria-label="Fragen">${grid}</div>
    ${card(q, `Frage ${s.index + 1} von ${s.ids.length} · ${label(q)}`, { kind: 'pick', chosen }, { prefs })}
    ${keys('<kbd>A</kbd>–<kbd>D</kbd> antworten', '<kbd>←</kbd> <kbd>→</kbd> blättern')}
    <div class="dock exam-dock">
      <button class="step" ${act('goto', s.index - 1)} ${s.index ? '' : 'disabled'} aria-label="Zurück">${icon('back')}</button>
      <button class="${answered === s.ids.length ? 'primary' : 'quiet'}" ${act('askSubmit')}>Abgeben · ${answered}/${s.ids.length}</button>
      <button class="step" ${act('goto', s.index + 1)} ${last ? 'disabled' : ''} aria-label="Weiter">${icon('forward')}</button>
    </div>`
}

/** A kind word for after a practice round, by share correct. */
const practiceNote = (score: number, total: number) => {
  const share = total ? score / total : 0
  return share >= 0.9 ? 'Sehr gut. Fast alles sitzt.'
    : share >= 0.6 ? 'Gut gemacht. Schau dir die Fehler unten noch einmal in Ruhe an.'
    : 'Jede Runde zählt. Deine Fehler kommen beim nächsten Üben zuerst.'
}

export const result = (s: Session, catalog: Catalog, prefs: Prefs) => {
  const r = s.result
  if (r === null) return ''
  if (s.mode === 'learn') {
    return `<header class="center result-head"><p class="score seal-mark">${icon('check')}</p><p class="verdict">${plural(s.ids.length, 'Frage', 'Fragen')} gelesen.</p></header>
      <section class="actions"><button class="primary" ${act('startPractice')}><i>2</i><span class="t">Jetzt üben</span><small>Teste, was hängen geblieben ist</small></button>
      <button ${act('leave')}><span class="t">Zur Übersicht</span></button></section>`
  }
  const wrong = s.ids.flatMap((id, i) => {
    const q = catalog.byId.get(id)
    const pick = s.picks[i] ?? null
    return q && pick !== q.s ? [{ q, pick }] : []
  })
  const v = verdict(r.score)
  const verdictHtml = s.mode !== 'exam' ? `<p class="muted note">${practiceNote(r.score, r.total)}</p>`
    : v === 'citizenship' ? '<div class="verdict citizenship"><span class="seal">Bestanden</span><p>Reicht auch für die Einbürgerung.</p></div>'
    : v === 'lid' ? `<div class="verdict lid"><span class="seal">Bestanden</span><p>Für die Einbürgerung brauchst du ${EXAM.passCitizenship}.</p></div>`
    : `<div class="verdict fail"><span class="seal">Noch nicht</span><p>Du brauchst mindestens ${EXAM.passLiD}. Die Fehler unten zeigen, was noch fehlt.</p></div>`
  const review = wrong.map(({ q, pick }) =>
    card(q, `${label(q)}${pick === null ? ' · nicht beantwortet' : ''}`, { kind: 'reveal', chosen: pick },
      { heading: 'h3', en: catalog.en.get(q.id), prefs })).join('')
  return `
    <header class="center result-head"><p class="score">${r.score}<span>/${r.total}</span></p>${verdictHtml}</header>
    <section class="actions">
      ${wrong.length ? `<button class="primary" ${act('retryWrong')}><i>${icon('retry')}</i><span class="t">Fehler nochmal üben</span><small>${plural(wrong.length, 'Frage', 'Fragen')}</small></button>` : ''}
      <button ${act('leave')}><span class="t">Zur Übersicht</span></button>
    </section>
    ${wrong.length ? `<h2 class="section-title">Fehler <span class="muted">${wrong.length}</span></h2>${review}` : '<p class="center muted note">Alles richtig.</p>'}`
}

const PAGE_SIZE = 50

const filterBrowse = (state: AppState, catalog: Catalog, b: BrowseState) => {
  const needle = b.query.trim().toLowerCase()
  const list = poolFor(catalog.questions, state.state).filter(q =>
    (b.filter === 'all' || statusOf(state.progress[q.id]) === b.filter) &&
    (!needle || String(q.n) === needle || `${q.q} ${q.a[q.s]}`.toLowerCase().includes(needle)))
  return list
}

const pager = (page: number, pages: number) => pages < 2 ? '' : `
  <nav class="pager" aria-label="Seiten">
    <button ${act('page', String(page - 1))} aria-label="Vorherige Seite" ${page === 0 ? 'disabled' : ''}>${icon('back')}</button>
    <span class="muted small">Seite ${page + 1} von ${pages}</span>
    <button ${act('page', String(page + 1))} aria-label="Nächste Seite" ${page === pages - 1 ? 'disabled' : ''}>${icon('forward')}</button>
  </nav>`

/** Only the result list, so typing in the search box never replaces the input (keeps the iOS keyboard open). */
export const browseList = (state: AppState, catalog: Catalog, b: BrowseState, prefs: Prefs) => {
  const list = filterBrowse(state, catalog, b)
  const { page, pages, start, end } = paginate(list.length, b.page, PAGE_SIZE)
  const range = pages > 1 ? ` · ${start + 1}–${end}` : ''
  return `<div class="list-head"><p class="muted small count">${plural(list.length, 'Frage', 'Fragen')}${range}</p>${pager(page, pages)}</div>
    ${list.slice(start, end).map(q => card(q, `${label(q)} · ${STATUS_LABEL[statusOf(state.progress[q.id])]}`, { kind: 'reveal', chosen: null },
      { heading: 'h3', en: catalog.en.get(q.id), prefs, toggle: false })).join('')}
    ${pager(page, pages)}`
}

/** How many pages the catalog has right now, so the arrow keys can stop at the ends. */
export const browsePages = (state: AppState, catalog: Catalog, b: BrowseState) =>
  paginate(filterBrowse(state, catalog, b).length, b.page, PAGE_SIZE)

export const browse = (state: AppState, catalog: Catalog, b: BrowseState, prefs: Prefs) => {
  const filters = (['all', 'weak', 'new', 'learning', 'mastered'] as const).map(f =>
    `<button class="${b.filter === f ? 'on' : ''}" ${act('filter', f)}>${f === 'all' ? 'Alle' : STATUS_LABEL[f]}</button>`).join('')
  return `
    <div class="topbar"><button class="link" ${act('leave')} aria-label="Zurück">${icon('back')}</button>
      <span class="title">Katalog</span><span class="right">${catalog.en.size ? enToggle(prefs.en) : ''}</span></div>
    <input id="search" type="search" placeholder="Suchen oder Nummer …" value="${esc(b.query)}" data-input="search" autocomplete="off">
    <div class="chips">${filters}</div>
    <div id="list">${browseList(state, catalog, b, prefs)}</div>`
}

export const confirmSubmit = (s: Session) => {
  const open = s.picks.filter(p => p === null).length
  return `<div class="card confirm" role="dialog" aria-modal="true"><p>${open ? `${open} Fragen sind noch offen. Trotzdem abgeben?` : 'Prüfung abgeben?'}</p>
    <div class="row"><button ${act('closeConfirm')}>Abbrechen</button><button class="primary" ${act('submit')}>Abgeben</button></div></div>`
}

export const notice = (text: string) => `<div class="card confirm" role="status"><p>${esc(text)}</p>
  <div class="row"><button class="primary" ${act('closeConfirm')}>OK</button></div></div>`

export const confirmLeave = () => `<div class="card confirm" role="dialog" aria-modal="true"><p>Prüfung abbrechen? Die Antworten gehen verloren.</p>
  <div class="row"><button ${act('closeConfirm')}>Weiter schreiben</button><button class="primary" ${act('leaveNow')}>Abbrechen</button></div></div>`
