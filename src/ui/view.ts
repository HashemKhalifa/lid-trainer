import type { AppState, Choice, Question, Session } from '../domain/model'
import { STATES } from '../domain/model'
import { EXAM, MASTERED_STREAK, PRACTICE_SIZE, type Status, poolFor, statusOf, verdict } from '../domain/rules'

export interface Catalog {
  readonly questions: ReadonlyArray<Question>
  readonly byId: ReadonlyMap<string, Question>
}

export interface BrowseState {
  readonly query: string
  readonly filter: 'all' | Status
}

const STATUS_LABEL: Record<Status, string> = { new: 'Neu', weak: 'Falsch', learning: 'Lernend', mastered: 'Sicher' }
const STATUS_ORDER: ReadonlyArray<Status> = ['mastered', 'learning', 'weak', 'new']

const esc = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)
const label = (q: Question) => (q.state ? `${q.state} ${q.n}` : `Nr. ${q.n}`)
const act = (action: string, arg?: string | number) =>
  `data-action="${action}"${arg === undefined ? '' : ` data-arg="${arg}"`}`

const hasPictureAnswers = (q: Question) => q.img.length === 4

const imagesHtml = (q: Question) =>
  hasPictureAnswers(q) ? '' : q.img.map(src => `<img class="qimg" src="${src}" alt="Bild zur Frage" decoding="async">`).join('')

type AnswerMode = { readonly kind: 'pick'; readonly chosen: Choice | null } | { readonly kind: 'reveal'; readonly chosen: Choice | null }

const answersHtml = (q: Question, mode: AnswerMode) => {
  const pictures = hasPictureAnswers(q)
  return `<div class="answers ${pictures ? 'pictures' : ''}">${q.a.map((text, i) => {
    const reveal = mode.kind === 'reveal'
    const cls = [
      reveal && i === q.s ? 'right' : '',
      reveal && i === mode.chosen && i !== q.s ? 'wrong' : '',
      !reveal && i === mode.chosen ? 'chosen' : '',
    ].join(' ')
    const img = pictures ? `<img src="${q.img[i]}" alt="${esc(text)}" decoding="async">` : ''
    const body = `<b>${'ABCD'[i]}</b>${img}<span>${esc(text)}</span>`
    return reveal
      ? `<div class="answer ${cls}">${body}</div>`
      : `<button class="answer ${cls}" ${act('choose', i)}>${body}</button>`
  }).join('')}</div>`
}

const card = (q: Question, meta: string, mode: AnswerMode, heading: 'h2' | 'h3' = 'h2') => `
  <article class="card question">
    <p class="muted small">${meta}</p>
    <${heading}>${esc(q.q)}</${heading}>
    ${imagesHtml(q)}
    ${answersHtml(q, mode)}
  </article>`

export const home = (state: AppState, catalog: Catalog) => {
  const pool = poolFor(catalog.questions, state.state)
  const counts: Record<Status, number> = { mastered: 0, learning: 0, weak: 0, new: 0 }
  for (const q of pool) counts[statusOf(state.progress[q.id])]++
  const read = pool.filter(q => q.id in state.read).length
  const bar = STATUS_ORDER.map(k => `<span class="seg ${k}" style="flex:${counts[k]}"></span>`).join('')
  const legend = STATUS_ORDER.map(k => `<span><i class="dot ${k}"></i>${STATUS_LABEL[k]} ${counts[k]}</span>`).join('')
  const options = Object.entries(STATES)
    .map(([code, name]) => `<option value="${code}" ${state.state === code ? 'selected' : ''}>${name}</option>`).join('')
  const exams = state.exams.slice(0, 5).map(e =>
    `<li><span>${new Date(e.date).toLocaleDateString('de-DE')}</span><b class="${verdict(e.score)}">${e.score}/${e.total}</b></li>`).join('')
  const readAll = read === pool.length

  return `
    <header><h1>Leben in Deutschland</h1>
      <p class="muted">${pool.length} Fragen für ${state.state ? STATES[state.state] : 'dein Bundesland'}</p></header>
    <section class="card">
      <label class="field"><span>Bundesland</span>
        <select data-change="setState"><option value="">Bitte wählen …</option>${options}</select></label>
      <div class="progress-line"><span>Gelesen</span><b>${read}/${pool.length}</b></div>
      <div class="bar"><span class="seg read" style="flex:${read}"></span><span class="seg new" style="flex:${pool.length - read}"></span></div>
      <div class="progress-line"><span>Gekonnt</span><b>${counts.mastered}/${pool.length}</b></div>
      <div class="bar">${bar}</div>
      <div class="legend">${legend}</div>
      <p class="muted small">„Sicher“ heißt ${MASTERED_STREAK}× in Folge richtig.</p>
    </section>
    <section class="actions">
      <button class="${readAll ? '' : 'primary'}" ${act('startLearn')}>
        <i>1</i>Lernen<small>${readAll ? 'Alles gelesen · nochmal von vorn' : `Fragen mit Lösung lesen · weiter bei ${read + 1}`}</small></button>
      <button class="${readAll ? 'primary' : ''}" ${act('startPractice')}>
        <i>2</i>Üben<small>${PRACTICE_SIZE} Fragen · falsche & neue zuerst</small></button>
      ${counts.weak ? `<button ${act('startWeak')}><i>↺</i>Fehler wiederholen<small>${counts.weak} zuletzt falsch beantwortet</small></button>` : ''}
      <button ${act('startExam')} ${state.state ? '' : 'disabled'}>
        <i>3</i>Prüfung simulieren<small>${state.state ? `${EXAM.general + EXAM.state} Fragen · ${EXAM.minutes} Min · ab ${EXAM.passLiD} bestanden` : 'Erst Bundesland wählen'}</small></button>
      <button ${act('browse')}><i>☰</i>Katalog<small>Alle Fragen mit Lösung durchsuchen</small></button>
    </section>
    ${exams ? `<section class="card"><h2>Letzte Prüfungen</h2><ul class="history">${exams}</ul></section>` : ''}
    <footer class="muted small">Offizieller BAMF-Fragenkatalog. Bestanden ab ${EXAM.passLiD}/33, Einbürgerung ab ${EXAM.passCitizenship}/33.</footer>`
}

const topbar = (left: string, middle: string, right = '') =>
  `<div class="topbar"><button class="link" ${act('leave')} aria-label="Schließen">${left}</button><span>${middle}</span><span>${right}</span></div>`

export const session = (state: AppState, s: Session, catalog: Catalog) => {
  const id = s.ids[s.index]
  const q = id === undefined ? undefined : catalog.byId.get(id)
  if (q === undefined) return ''
  const chosen = s.picks[s.index] ?? null
  const last = s.index === s.ids.length - 1
  const position = `${s.index + 1}/${s.ids.length}`

  if (s.mode === 'learn') {
    return `${topbar('✕', 'Lernen', position)}
      ${card(q, label(q), { kind: 'reveal', chosen: null })}
      <button class="primary wide" ${act('next')}>${last ? 'Fertig' : 'Weiter'} →</button>
      <p class="muted small center">Tipp: Lies Frage und Lösung laut. Fortschritt wird gespeichert.</p>`
  }

  if (s.mode === 'practice') {
    const correct = s.ids.filter((qid, i) => s.picks[i] != null && s.picks[i] === catalog.byId.get(qid)?.s).length
    const before = chosen === null && state.progress[q.id] ? ` · ${STATUS_LABEL[statusOf(state.progress[q.id])]}` : ''
    const meta = `${label(q)}${before}`
    return `${topbar('✕', position, `✓ ${correct}`)}
      ${card(q, meta, chosen === null ? { kind: 'pick', chosen } : { kind: 'reveal', chosen })}
      ${chosen === null ? '' : `<button class="primary wide" ${act('next')}>${last ? 'Ergebnis' : 'Weiter'} →</button>`}`
  }

  const answered = s.picks.filter(p => p !== null).length
  const grid = s.ids.map((_, i) =>
    `<button class="${i === s.index ? 'here' : ''} ${s.picks[i] != null ? 'done' : ''}" ${act('goto', i)}>${i + 1}</button>`).join('')
  return `${topbar('✕', position, '<span id="clock"></span>')}
    <div class="grid">${grid}</div>
    ${card(q, label(q), { kind: 'pick', chosen })}
    <div class="row"><button ${act('goto', s.index - 1)} ${s.index ? '' : 'disabled'}>← Zurück</button>
      <button ${act('goto', s.index + 1)} ${last ? 'disabled' : ''}>Weiter →</button></div>
    <button class="primary wide" ${act('askSubmit')}>Abgeben (${answered}/${s.ids.length})</button>`
}

export const result = (s: Session, catalog: Catalog) => {
  const r = s.result
  if (r === null) return ''
  if (s.mode === 'learn') {
    return `<header class="center"><p class="score">✓</p><p class="verdict">${s.ids.length} Fragen gelesen.</p></header>
      <section class="actions"><button class="primary" ${act('startPractice')}><i>2</i>Jetzt üben<small>Teste, was hängen geblieben ist</small></button>
      <button ${act('leave')}>Zur Übersicht</button></section>`
  }
  const wrong = s.ids.flatMap((id, i) => {
    const q = catalog.byId.get(id)
    const pick = s.picks[i] ?? null
    return q && pick !== q.s ? [{ q, pick }] : []
  })
  const v = verdict(r.score)
  const verdictText = s.mode !== 'exam' ? ''
    : v === 'citizenship' ? '<p class="verdict citizenship">Bestanden. Reicht auch für die Einbürgerung 🎉</p>'
    : v === 'lid' ? `<p class="verdict lid">Bestanden (LiD). Für die Einbürgerung brauchst du ${EXAM.passCitizenship}.</p>`
    : `<p class="verdict fail">Nicht bestanden. Du brauchst mindestens ${EXAM.passLiD}.</p>`
  const review = wrong.map(({ q, pick }) =>
    card(q, `${label(q)}${pick === null ? ' · nicht beantwortet' : ''}`, { kind: 'reveal', chosen: pick }, 'h3')).join('')
  return `
    <header class="center"><p class="score">${r.score}<span>/${r.total}</span></p>${verdictText}</header>
    <section class="actions">
      ${wrong.length ? `<button class="primary" ${act('retryWrong')}><i>↺</i>Fehler nochmal üben<small>${wrong.length} Fragen</small></button>` : ''}
      <button ${act('leave')}>Zur Übersicht</button>
    </section>
    ${wrong.length ? `<h2>Fehler (${wrong.length})</h2>${review}` : '<p class="center">Alles richtig! 💪</p>'}`
}

const BROWSE_LIMIT = 100

const filterBrowse = (state: AppState, catalog: Catalog, b: BrowseState) => {
  const needle = b.query.trim().toLowerCase()
  const list = poolFor(catalog.questions, state.state).filter(q =>
    (b.filter === 'all' || statusOf(state.progress[q.id]) === b.filter) &&
    (!needle || String(q.n) === needle || `${q.q} ${q.a[q.s]}`.toLowerCase().includes(needle)))
  return list
}

/** Only the result list, so typing in the search box never replaces the input (keeps the iOS keyboard open). */
export const browseList = (state: AppState, catalog: Catalog, b: BrowseState) => {
  const list = filterBrowse(state, catalog, b)
  const shown = list.slice(0, BROWSE_LIMIT)
  return `<p class="muted small">${list.length} Fragen</p>
    ${shown.map(q => card(q, `${label(q)} · ${STATUS_LABEL[statusOf(state.progress[q.id])]}`, { kind: 'reveal', chosen: null }, 'h3')).join('')}
    ${list.length > shown.length ? `<p class="muted center">… ${list.length - shown.length} weitere. Suche eingrenzen.</p>` : ''}`
}

export const browse = (state: AppState, catalog: Catalog, b: BrowseState) => {
  const filters = (['all', 'weak', 'new', 'learning', 'mastered'] as const).map(f =>
    `<button class="${b.filter === f ? 'on' : ''}" ${act('filter', f)}>${f === 'all' ? 'Alle' : STATUS_LABEL[f]}</button>`).join('')
  return `
    ${topbar('←', 'Katalog')}
    <input id="search" type="search" placeholder="Suchen oder Nummer …" value="${esc(b.query)}" data-input="search" autocomplete="off">
    <div class="chips">${filters}</div>
    <div id="list">${browseList(state, catalog, b)}</div>`
}

export const confirmSubmit = (s: Session) => {
  const open = s.picks.filter(p => p === null).length
  return `<div class="card confirm"><p>${open ? `${open} Fragen sind noch offen. Trotzdem abgeben?` : 'Prüfung abgeben?'}</p>
    <div class="row"><button ${act('closeConfirm')}>Abbrechen</button><button class="primary" ${act('submit')}>Abgeben</button></div></div>`
}

export const confirmLeave = () => `<div class="card confirm"><p>Prüfung abbrechen? Die Antworten gehen verloren.</p>
  <div class="row"><button ${act('closeConfirm')}>Weiter schreiben</button><button class="primary" ${act('leaveNow')}>Abbrechen</button></div></div>`
