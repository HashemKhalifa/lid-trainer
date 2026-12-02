import type { AppState, Choice, Explanation, Question, Session, StateCode, Translation } from '../domain/model'
import { STATES } from '../domain/model'
import { crumbsOf, neighbours, related } from '../domain/links'
import { EXAM, MASTERED_STREAK, PRACTICE_SIZE, type CatalogFilter, type Status, poolFor, statusOf, verdict } from '../domain/rules'
import { paginate } from '../domain/nav'
import { examTrend, readiness } from '../domain/readiness'
import { type DailyPlan, dailyPlan, dayOf, formatDay, formatGermanDay } from '../domain/plan'
import { formatRoute, isTopic, pdfPath, stateSlug, topicSlug } from '../domain/route'
import { searchCatalog } from '../domain/search'
import { answerText, firstSentence, splitCredit } from '../domain/text'
import { esc } from './html'
import IMAGE_SIZES from './image-sizes.json'

export interface Catalog {
  readonly questions: ReadonlyArray<Question>
  readonly byId: ReadonlyMap<string, Question>
  /** English translations by question id. Missing entries simply show no translation. */
  readonly en: ReadonlyMap<string, Translation>
}

export interface BrowseState {
  readonly query: string
  readonly filter: CatalogFilter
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

/** index.html's <title>: the app's own, for every screen but the prerendered page a visitor arrived on. */
export const APP_TITLE = 'Einbürgerungstest üben – Leben in Deutschland, alle 310 Fragen'

export const label = (q: Question) => (q.state ? `${q.state} ${q.n}` : `Nr. ${q.n}`)
const act = (action: string, arg?: string | number) =>
  `data-action="${action}"${arg === undefined ? '' : ` data-arg="${arg}"`}`
/**
 * A real link to /frage/<n> (relative, resolved by <base href>), so long-press, copy and middle-click work.
 * A plain click is routed in the app, like a button.
 */
const questionLink = (q: Question) =>
  `<a class="qlink" href="${questionHref(q)}" ${act('openQuestion', q.id)}>${label(q)}</a>`
export const questionHref = (q: Question) => formatRoute({ _tag: 'question', id: q.id }, '')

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
  // Merken: a ribbon bookmark; filled in when the question is marked.
  bookmark: 'M7 3.8h10v16.4l-5-3.9-5 3.9z',
  // Bundesland-Fragen: a coat-of-arms shield.
  shield: 'M12 3.5l7 2.6v5.4c0 4.3-2.9 7.6-7 9-4.1-1.4-7-4.7-7-9V6.1z',
  // Prüfungstermin: a calendar page.
  calendar: 'M5 6.5h14v13H5zM5 10.5h14M9 4v4M15 4v4',
  // Vorlesen: a loudspeaker with two sound waves; while it reads, a stop square.
  speaker: 'M4.5 9.5h3.2L12 5.8v12.4l-4.3-3.7H4.5zM15.3 9.2a4 4 0 0 1 0 5.6M17.8 6.7a7.5 7.5 0 0 1 0 10.6',
  stop: 'M8 8h8v8H8z',
  // Als PDF: a page with a folded corner and lines of text.
  document: 'M6.5 3.5h7.5l3.5 3.5v13.5h-11zM14 3.5V7h3.5M9 11.5h6M9 14.5h6M9 17.5h4',
} as const
export const icon = (name: keyof typeof ICONS) =>
  `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${name === 'system' ? '<path class="half" d="M12 4a8 8 0 0 0 0 16z"/>' : ''}<path d="${ICONS[name]}"/></svg>`
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

const hasPictureAnswers = (q: Question) => q.img.length === 4

const SIZES: Readonly<Record<string, ReadonlyArray<number> | undefined>> = IMAGE_SIZES
/**
 * Width and height (scripts/image-sizes.mjs), so the box is right before the image arrives: no layout shift.
 * --w and --ar let CSS cap the height without stretching the picture.
 */
export const sized = (src: string) => {
  const [w, h] = SIZES[src] ?? []
  return w && h ? ` width="${w}" height="${h}" style="--w:${w}px;--ar:${(w / h).toFixed(4)}"` : ''
}

/** `shows`: what the picture shows (the explanation's first sentence), only where the answer is on the page anyway. */
const imagesHtml = (q: Question, shows: string | null) =>
  hasPictureAnswers(q) ? '' : q.img.map(src =>
    `<img class="qimg" src="${src}" alt="${esc(shows ? `Bild zur Frage: ${shows}` : 'Bild zur Frage')}"${sized(src)} decoding="async">`).join('')

type AnswerMode = { readonly kind: 'pick'; readonly chosen: Choice | null } | { readonly kind: 'reveal'; readonly chosen: Choice | null }

const enText = (text: string) => `<small class="en" lang="en">${esc(text)}</small>`

/** Says right and wrong in words too: a hidden label for screen readers and search engines, beside the mark. */
const said = (text: string) => `<span class="sr-only">${text}</span>`

const answersHtml = (q: Question, mode: AnswerMode, en: Translation | undefined, shows: string | null) => {
  const pictures = hasPictureAnswers(q)
  return `<div class="answers ${pictures ? 'pictures' : ''}">${q.a.map((text, i) => {
    const reveal = mode.kind === 'reveal'
    const right = reveal && i === q.s
    const wrong = reveal && i === mode.chosen && i !== q.s
    const cls = [right ? 'right' : '', wrong ? 'wrong' : '', !reveal && i === mode.chosen ? 'chosen' : ''].join(' ')
    const img = pictures ? `<img src="${q.img[i]}" alt="${esc(right && shows ? `${text}: ${shows}` : text)}"${sized(q.img[i] ?? '')} decoding="async">` : ''
    // The mark repeats what the colour says, so right and wrong never depend on colour alone.
    const mark = right ? `<em class="mark">${icon('check')}${said('richtige Antwort')}</em>`
      : wrong ? `<em class="mark">${icon('cross')}${said('falsch')}</em>` : ''
    const body = `<b>${'ABCD'[i]}</b>${img}<span>${esc(text)}${en ? enText(en.a[i] ?? '') : ''}</span>${mark}`
    return reveal
      ? `<div class="answer ${cls}">${body}</div>`
      : `<button class="answer ${cls}" ${act('choose', i)}>${body}</button>`
  }).join('')}</div>`
}

interface CardOptions {
  /** h1 where the question is the page's subject (/frage/21). */
  readonly heading?: 'h1' | 'h2' | 'h3'
  /** The translation, when the card may offer one (never in the exam). */
  readonly en?: Translation | undefined
  readonly prefs: Prefs
  /** Show the EN switch on the card itself (the catalog has one switch for the whole list instead). */
  readonly toggle?: boolean
  /** Whether the question is bookmarked; leave out for no Merken switch (the exam has none). */
  readonly marked?: boolean
  /** A Vorlesen button (Lernen, Üben, a question page; never in the exam, which has no audio either). */
  readonly speak?: boolean
  /** More inside the card, after the answers (the explanation on a Bundesland page). */
  readonly after?: string
  /**
   * The question's explanation, on pages that show the answer anyway: the image alt texts then say what the
   * question's picture and the right picture show. Never in a session, where it would give the answer away.
   */
  readonly explanation?: string | undefined
}

const enToggle = (on: boolean) =>
  `<button class="en-toggle ${on ? 'on' : ''}" ${act('toggleEn')} aria-pressed="${on}" aria-label="Englische Übersetzung zeigen">EN</button>`

/**
 * Vorlesen. Always in the markup, the same on a prerendered page and in the app; it shows only once the app has found
 * a German voice (html.can-speak), so it never shifts anything and is never a button that does nothing. The app
 * marks it pressed while it reads (aria-pressed, icon, tooltip „Stopp“; the name stays „Vorlesen“) without redrawing the card.
 */
/** Vorlesen is switched off until recorded natural voices replace the browser's robotic one; the code stays ready. */
export const AUDIO = false

const speakToggle = (id: string) =>
  `<button class="speak-toggle" ${act('speak', id)} aria-pressed="false" aria-label="Vorlesen" title="Vorlesen">${icon('speaker')}${icon('stop')}</button>`

const markToggle = (id: string, on: boolean) =>
  `<button class="mark-toggle ${on ? 'on' : ''}" ${act('toggleMark', id)} aria-pressed="${on}" aria-label="Merken" title="Merken">${icon('bookmark')}</button>`

export const card = (q: Question, meta: string, mode: AnswerMode, o: CardOptions) => {
  const heading = o.heading ?? 'h2'
  const en = o.en && o.prefs.en ? o.en : undefined
  const tools = (o.speak && AUDIO ? speakToggle(q.id) : '') + (o.marked === undefined ? '' : markToggle(q.id, o.marked))
    + (o.en && o.toggle !== false ? enToggle(o.prefs.en) : '')
  // A photo credit is printed under the question, not inside its heading.
  const { text, credit } = splitCredit(q.q)
  const shows = mode.kind === 'reveal' && o.explanation ? firstSentence(o.explanation) : null
  return `
  <article class="card question" data-id="${q.id}">
    <div class="meta"><p class="muted small">${meta}</p>${tools ? `<span class="tools">${tools}</span>` : ''}</div>
    <${heading} lang="de">${esc(text)}</${heading}>
    ${credit ? `<p class="credit muted" lang="de">${esc(credit)}</p>` : ''}
    ${en ? `<p class="en q-en" lang="en">${esc(en.q)}</p>` : ''}
    ${imagesHtml(q, shows)}
    ${answersHtml(q, mode, en, shows)}${o.after ?? ''}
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

/** A chance as a quiet whole percentage; the ends say "under 1" / "over 99" rather than a false 0 or 100. */
const percent = (p: number) => (p < 0.01 ? '&lt;&nbsp;1&nbsp;%' : p > 0.99 ? '&gt;&nbsp;99&nbsp;%' : `${Math.round(p * 100)}&nbsp;%`)

interface ChartSize { readonly w: number; readonly h: number; readonly pad: number; readonly lo: number; readonly labels: boolean }

/**
 * Exam scores left to right (oldest first) as an ink line, with the two pass marks as hairlines:
 * 15 (bestanden) and 17 (Einbürgerung). The small version sits on home, the large one on /verlauf.
 */
const trendChart = (scores: ReadonlyArray<number>, z: ChartSize, label: string) => {
  const top = EXAM.general + EXAM.state
  const lo = Math.min(z.lo, ...scores)
  const y = (v: number) => z.pad + (z.h - 2 * z.pad) * (1 - (v - lo) / (top - lo))
  const x = (i: number) => scores.length < 2 ? z.w / 2 : z.pad + (i * (z.w - 2 * z.pad - (z.labels ? 18 : 0))) / (scores.length - 1)
  const mark = (v: number, cls: string) =>
    `<line class="${cls}" x1="0" x2="${z.w}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>` +
    (z.labels ? `<text x="${z.w}" y="${(y(v) + (v === EXAM.passCitizenship ? -4 : 11)).toFixed(1)}">${v}</text>` : '')
  const points = scores.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`)
  const dots = scores.map((v, i) =>
    `<circle class="${verdict(v)}" cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${z.labels ? 3.5 : 2.4}"/>`).join('')
  return `<svg class="trend" viewBox="0 0 ${z.w} ${z.h}" role="img" aria-label="${label}">
    ${mark(EXAM.passLiD, 'pass')}${mark(EXAM.passCitizenship, 'pass citizen')}
    ${scores.length > 1 ? `<polyline points="${points.join(' ')}"/>` : ''}${dots}</svg>`
}

/** "Prüfungsreife": what today's progress would likely score in the real exam, and how the last ones went. */
const readinessCard = (state: AppState, catalog: Catalog, plan: string) => {
  const r = readiness(catalog.questions, state.progress, state.state)
  const trend = examTrend(state.exams)
  const spark = trend.scores.length
    ? trendChart(trend.scores, { w: 112, h: 44, pad: 4, lo: 10, labels: false }, `Letzte Prüfungen: ${trend.scores.join(', ')} Punkte`)
    : '<p class="muted small none">Noch keine Prüfung simuliert</p>'
  return `<section class="card readiness" aria-labelledby="ready-title">
      <div class="ready-top">
        <div><h2 id="ready-title" class="eyebrow">Prüfungsreife</h2>
          <p class="expect"><i>≈</i><b>${Math.round(r.expected)}</b> von ${EXAM.general + EXAM.state}</p></div>
        <div class="spark">${spark}</div>
      </div>
      <dl class="odds">
        <div><dt>Einbürgerung <small>ab ${EXAM.passCitizenship}</small></dt><dd>${percent(r.pCitizenship)}</dd></div>
        <div><dt>Bestanden <small>ab ${EXAM.passLiD}</small></dt><dd>${percent(r.pLiD)}</dd></div>
      </dl>
      ${plan}
    </section>`
}

/** Home's clock and the open exam-date form; kept outside AppState (the form is only on screen). */
export interface PlanView {
  readonly now: number
  readonly editingExam: boolean
}

const daysWord = (n: number) => (n === 1 ? 'morgen' : `noch ${n} Tage`)

/** Today's share towards the exam: the goal, how much of it is done, and the way in. */
const goalBlock = (p: DailyPlan, canExam: boolean) => {
  if (p.goal === 0) {
    return `<div class="goal"><p><span>Tagesziel: <b>Nur wiederholen</b></span><span class="muted">heute ${p.doneToday} geschafft</span></p>
      <p class="muted small">Für heute ist nichts mehr offen. Eine Probeprüfung zeigt, wo du stehst.</p>
      ${canExam ? `<button class="goal-go" ${act('startExam')}>Probeprüfung starten</button>` : ''}</div>`
  }
  const done = Math.min(p.doneToday, p.goal)
  const reached = p.remaining === 0
  return `<div class="goal${reached ? ' reached' : ''}">
      <p><span>Tagesziel: <b>${plural(p.goal, 'Frage', 'Fragen')}</b></span><span class="muted">heute ${p.doneToday} geschafft</span></p>
      <div class="goalbar" role="progressbar" aria-label="Tagesziel" aria-valuemin="0" aria-valuemax="${p.goal}" aria-valuenow="${done}"><i style="--done:${(done / p.goal).toFixed(4)}"></i></div>
      ${reached ? '<p class="muted small">Geschafft für heute. Morgen geht es weiter.</p>'
        : `<button class="goal-go" ${act('startGoal')}>${p.remaining === p.goal ? 'Tagesziel üben' : 'Weiter üben'} · ${plural(p.remaining, 'Frage', 'Fragen')}</button>`}
    </div>`
}

/**
 * Prüfungstermin and Tagesziel, at the foot of the Prüfungsreife card: a quiet link while no date is set,
 * the native date field (the iOS wheel) while editing, otherwise the countdown and today's goal.
 */
const planBlock = (state: AppState, catalog: Catalog, v: PlanView) => {
  const today = dayOf(v.now)
  if (v.editingExam) {
    return `<form class="plan plan-edit" data-form="examDate">
        <label class="plan-field"><span>Prüfungstermin</span>
          <input type="date" id="exam-date" name="date" required min="${formatDay(today)}" value="${esc(state.examDate ?? '')}"></label>
        <div class="row"><button type="button" ${act('cancelExamDate')}>Abbrechen</button><button type="submit" class="primary">Speichern</button></div>
        ${state.examDate ? `<button type="button" class="plan-remove" ${act('clearExamDate')}>Termin entfernen</button>` : ''}
      </form>`
  }
  const p = dailyPlan(poolFor(catalog.questions, state.state), state.progress, state.read, state.examDate, v.now)
  if (p === null) {
    return `<div class="plan"><button class="plan-set" ${act('editExamDate')}>${icon('calendar')}<span>Prüfungstermin eintragen</span></button></div>`
  }
  const day = formatGermanDay(p.exam, today)
  const change = `<button class="plan-change" ${act('editExamDate')} aria-label="Prüfungstermin ändern">Ändern</button>`
  if (p.phase === 'past') {
    return `<div class="plan"><div class="plan-date"><p>Deine Prüfung war am <b>${day}</b>.</p></div>
        <div class="row plan-past"><button ${act('editExamDate')}>Neuer Termin</button><button ${act('clearExamDate')}>Entfernen</button></div></div>`
  }
  if (p.phase === 'today') {
    return `<div class="plan"><div class="plan-date"><p><b>Heute ist die Prüfung – viel Erfolg!</b></p>${change}</div></div>`
  }
  return `<div class="plan"><div class="plan-date"><p><span class="muted">Prüfung am</span> <b>${day}</b> <span class="muted nowrap">· ${daysWord(p.daysLeft)}</span></p>${change}</div>
      ${goalBlock(p, state.state !== null)}</div>`
}

const examRow = (e: AppState['exams'][number], when: string) => {
  const v = verdict(e.score)
  return `<li><span>${when}</span><span class="${v}"><small>${VERDICT_WORD[v]}</small><b>${e.score}/${e.total}</b></span></li>`
}

/**
 * `persisted`: whether the browser promised to keep this site's storage (navigator.storage.persisted()),
 * null while unknown.
 */
export const home = (state: AppState, catalog: Catalog, prefs: Prefs, persisted: boolean | null, plan: PlanView) => {
  const pool = poolFor(catalog.questions, state.state)
  const counts: Record<Status, number> = { mastered: 0, learning: 0, weak: 0, new: 0 }
  for (const q of pool) counts[statusOf(state.progress[q.id])]++
  const read = pool.filter(q => q.id in state.read).length
  const bar = STATUS_ORDER.map(k => `<span class="seg ${k}" style="flex:${counts[k]}"></span>`).join('')
  const legend = STATUS_ORDER.map(k => `<span><i class="dot ${k}"></i>${STATUS_LABEL[k]} <b>${counts[k]}</b></span>`).join('')
  const options = Object.entries(STATES)
    .map(([code, name]) => `<option value="${code}" ${state.state === code ? 'selected' : ''}>${name}</option>`).join('')
  const exams = state.exams.slice(0, 5).map(e => examRow(e, new Date(e.date).toLocaleDateString('de-DE'))).join('')
  const readAll = read === pool.length
  const marked = pool.filter(q => q.id in state.marked).length

  const action = (name: string, mark: string, title: string, hint: string, primary = false, extra = '') =>
    `<button class="${primary ? 'primary' : ''}" ${act(name)} ${extra}><i>${mark}</i><span class="t">${title}</span><small>${hint}</small></button>`

  return `
    <header class="home-head">
      <div class="home-top"><i class="flag" aria-hidden="true"></i>
      <div class="theme" role="radiogroup" aria-label="Darstellung">${THEMES.map(([value, name]) =>
        `<button role="radio" aria-checked="${prefs.theme === value}" aria-label="${name}" title="${name}" class="${prefs.theme === value ? 'on' : ''}" ${act('setTheme', value)}>${icon(value)}</button>`).join('')}</div></div>
      <h1>Leben in Deutschland</h1>
      <p class="muted">${pool.length} Fragen für ${state.state ? STATES[state.state] : 'dein Bundesland'}</p></header>
    ${readinessCard(state, catalog, planBlock(state, catalog, plan))}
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
      ${action('startPractice', '2', 'Üben', `${PRACTICE_SIZE} Fragen · fällige & falsche zuerst`, readAll)}
      ${counts.weak ? action('startWeak', icon('retry'), 'Fehler wiederholen', `${counts.weak} zuletzt falsch beantwortet`) : ''}
      ${marked ? action('startMarked', icon('bookmark'), 'Gemerkte üben', plural(marked, 'gemerkte Frage', 'gemerkte Fragen')) : ''}
      ${state.state ? action('startState', icon('shield'), 'Bundesland-Fragen', `10 Fragen · ${STATES[state.state]}`) : ''}
      ${action('startExam', '3', 'Prüfung simulieren',
        state.state ? `${EXAM.general + EXAM.state} Fragen · ${EXAM.minutes} Min · ab ${EXAM.passLiD} bestanden` : 'Erst Bundesland wählen',
        false, state.state ? '' : 'disabled')}
      ${action('browse', icon('list'), 'Katalog', 'Alle Fragen mit Lösung durchsuchen')}
    </section>
    ${pdfLine(state.state)}
    ${exams ? `<section class="card exams"><div class="card-head"><h2>Letzte Prüfungen</h2>
      <a class="more" href="${formatRoute({ _tag: 'verlauf' }, '')}" ${act('openVerlauf')}>Alle anzeigen</a></div>
      <ul class="history">${exams}</ul></section>` : ''}
    <section class="card backup">
      <h2>Fortschritt sichern</h2>
      <p class="muted small">${persisted
        ? 'Auf diesem Gerät dauerhaft gespeichert. Eine Sicherung als Datei, zum Beispiel in iCloud Drive, bringt deinen Lernstand auf ein neues Handy.'
        : 'Dein Lernstand ist auf diesem Gerät gespeichert. Sichere ihn ab und zu als Datei, zum Beispiel in iCloud Drive. Dann bleibt er erhalten, auch wenn du die App löschst oder das Handy wechselst.'}</p>
      <div class="row"><button ${act('exportBackup')}>Sichern</button><button ${act('importBackup')}>Wiederherstellen</button></div>
    </section>
    <footer class="muted small">Offizieller BAMF-Fragenkatalog.<br>Bestanden ab ${EXAM.passLiD}/33, Einbürgerung ab ${EXAM.passCitizenship}/33.</footer>`
}

/** One quiet line of keyboard shortcuts. CSS shows it only where there is a mouse (and so a keyboard). */
/** V reads the card aloud; said only where there is a German voice (see speakToggle). */
const SPEAK_KEY = '<kbd>V</kbd> vorlesen'
const keys = (...parts: ReadonlyArray<string>) => {
  const listed = parts.filter(p => p !== SPEAK_KEY).join(' · ')
  const speak = AUDIO && parts.includes(SPEAK_KEY) ? `<span class="speak-key"> · ${SPEAK_KEY}</span>` : ''
  return `<p class="kbd-hint small center">${listed}${speak}<span> · <kbd>Esc</kbd> schließen</span></p>`
}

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
      ${card(q, label(q), { kind: 'reveal', chosen: null }, { en, prefs, marked: q.id in state.marked, speak: true })}
      <p class="muted small center tip">Lies Frage und Lösung einmal laut. Der Fortschritt wird gespeichert.</p>
      ${keys('<kbd>→</kbd> weiter', '<kbd>←</kbd> zurück', '<kbd>M</kbd> merken', SPEAK_KEY)}
      <div class="dock"><button class="primary wide" ${act('next')}>${last ? 'Fertig' : 'Weiter'}</button></div>`
  }

  if (s.mode === 'practice') {
    const correct = s.ids.filter((qid, i) => s.picks[i] != null && s.picks[i] === catalog.byId.get(qid)?.s).length
    const before = chosen === null && state.progress[q.id] ? ` · ${STATUS_LABEL[statusOf(state.progress[q.id])]}` : ''
    const answered = chosen === null ? s.index : s.index + 1
    return `${topbar('Üben', `<span class="tally" aria-label="${correct} richtig">${icon('check')}${correct}</span>${s.index + 1} / ${s.ids.length}`, answered / s.ids.length)}
      ${card(q, `${label(q)}${before}`, chosen === null ? { kind: 'pick', chosen } : { kind: 'reveal', chosen }, { en, prefs, marked: q.id in state.marked, speak: true })}
      ${keys('<kbd>A</kbd>–<kbd>D</kbd> antworten', '<kbd>→</kbd> weiter', '<kbd>←</kbd> zurück', '<kbd>M</kbd> merken', SPEAK_KEY)}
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

const filterBrowse = (state: AppState, catalog: Catalog, b: BrowseState) =>
  searchCatalog(poolFor(catalog.questions, state.state), b.query, b.filter, state.progress, state.marked)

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
    ${list.slice(start, end).map(q => card(q, `${questionLink(q)} · ${STATUS_LABEL[statusOf(state.progress[q.id])]}`, { kind: 'reveal', chosen: null },
      { heading: 'h3', en: catalog.en.get(q.id), prefs, toggle: false, marked: q.id in state.marked })).join('')}
    ${pager(page, pages)}`
}

/** How many pages the catalog has right now, so the arrow keys can stop at the ends. */
export const browsePages = (state: AppState, catalog: Catalog, b: BrowseState) =>
  paginate(filterBrowse(state, catalog, b).length, b.page, PAGE_SIZE)

const FILTER_LABEL: Record<CatalogFilter, string> = { all: 'Alle', ...STATUS_LABEL, marked: 'Gemerkt' }

export const browse = (state: AppState, catalog: Catalog, b: BrowseState, prefs: Prefs) => {
  const filters = (['all', 'weak', 'new', 'learning', 'mastered', 'marked'] as const).map(f =>
    `<button class="${b.filter === f ? 'on' : ''}" ${act('filter', f)} aria-pressed="${b.filter === f}">${FILTER_LABEL[f]}</button>`).join('')
  return `
    <div class="topbar"><button class="link" ${act('leave')} aria-label="Zurück">${icon('back')}</button>
      <span class="title">Katalog</span><span class="right">${catalog.en.size ? enToggle(prefs.en) : ''}</span></div>
    <input id="search" type="search" enterkeyhint="go" placeholder="Suchen oder Nummer …" value="${esc(b.query)}" data-input="search" autocomplete="off" aria-label="Fragen suchen, oder eine Nummer wie 21 oder BY 3">
    <div class="chips">${filters}</div>
    <div id="list">${browseList(state, catalog, b, prefs)}</div>
    ${pdfLine(state.state)}`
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

/** A top bar without progress: a way back and a title. */
export const plainBar = (title: string, back: 'close' | 'back', right = '') =>
  `<div class="topbar"><button class="link" ${act('leave')} aria-label="${back === 'back' ? 'Zurück' : 'Schließen'}">${icon(back)}</button>
    <span class="title">${title}</span><span class="right">${right}</span></div>`

/** Breadcrumbs as links; the last one is the page itself. Also the BreadcrumbList data of the prerendered page. */
export const crumbs = (items: ReadonlyArray<{ readonly name: string; readonly path: string }>) =>
  `<nav class="crumbs" aria-label="Brotkrümelnavigation"><ol>${items.map((c, i) => i === items.length - 1
    ? `<li aria-current="page">${esc(c.name)}</li>`
    : `<li><a href="${c.path || './'}">${esc(c.name)}</a></li>`).join('')}</ol></nav>`

/**
 * A plain link to a question page, with its question text; for lists of questions. With `explanation`, the right
 * answer under it ("Bild 1" says what it shows; see answerText).
 */
export const questionItem = (q: Question, explanation?: string) =>
  `<li><a href="${questionHref(q)}"><span class="n">${label(q)}</span> ${esc(q.q)}</a>${explanation === undefined ? ''
    : `<p class="ans"><span class="muted">Antwort:</span> ${esc(answerText(q.a[q.s] ?? '', explanation))}</p>`}</li>`

/**
 * A link to a Bundesland's printable PDF (scripts/pdf.mjs). In a new tab/window: on the iPhone's home-screen app the
 * PDF would otherwise fill the app's own window, with no way back.
 */
export const pdfLink = (code: StateCode, text: string) =>
  `<a href="${pdfPath(code)}" type="application/pdf" target="_blank" rel="noopener">${esc(text)}</a>`

/** Home and the catalog: the PDF of your Bundesland, or the list of all 16 while none is chosen. */
const pdfLine = (code: StateCode | null) =>
  `<p class="pdf-link">${icon('document')}${code ? pdfLink(code, `Alle 310 Fragen als PDF (${STATES[code]})`)
    : `<a href="${formatRoute({ _tag: 'pdfs' }, '')}">Alle Fragen als PDF</a>`}</p>`

/** Opening the app: home, or home with this Bundesland chosen (`?land=by`, applied once by the router). */
export const ctaHref = (state: Question['state']) => (state ? `./?land=${state.toLowerCase()}` : './')

/**
 * What a question page adds below the card: the explanation, its topic or Bundesland, previous and next, related
 * questions and the way into the app. Plain links (full page loads), so back always returns to this page. Without
 * the explanations (not loaded yet in the app) only what needs none of them.
 */
const questionMore = (q: Question, catalog: Catalog, explain: ReadonlyMap<string, Explanation> | null) => {
  const ex = explain?.get(q.id)
  const topic = ex && isTopic(ex.topic) ? ex.topic : null
  const where = q.state
    ? `<p class="muted small topic">Bundesland: <a href="bundesland/${stateSlug(q.state)}">alle 10 Fragen für ${STATES[q.state]}</a></p>`
    : topic ? `<p class="muted small topic">Thema: <a href="thema/${topicSlug(topic)}">${esc(topic)}</a></p>` : ''
  const explanation = ex
    ? `<section class="card explain" aria-labelledby="explain-title"><h2 id="explain-title">Erklärung</h2><p>${esc(ex.de)}</p>${where}</section>`
    : ''
  const { prev, next } = neighbours(catalog.questions, q)
  const nav = `<nav class="q-nav" aria-label="Vorherige und nächste Frage">${
    prev ? `<a rel="prev" href="${questionHref(prev)}">${icon('back')}<span>${label(prev)}</span></a>` : '<span></span>'}${
    next ? `<a rel="next" href="${questionHref(next)}"><span>${label(next)}</span>${icon('forward')}</a>` : '<span></span>'}</nav>`
  const topicOf = (x: Question) => explain?.get(x.id)?.topic ?? null
  const more = related(catalog.questions, topicOf, q, 4)
  const relatedHtml = more.length
    ? `<section class="related" aria-labelledby="related-title"><h2 id="related-title">${q.state ? `Weitere Fragen für ${STATES[q.state]}` : 'Weitere Fragen zum Thema'}</h2>
      <ul class="qlist">${more.map(x => questionItem(x)).join('')}</ul></section>`
    : ''
  return `${explanation}${nav}${relatedHtml}
    <p class="cta"><a class="button primary" href="${ctaHref(q.state)}">Jetzt alle 310 Fragen üben</a></p>`
}

/**
 * One question with its answer, at /frage/<n>. From the catalog the way back is an arrow, else an X.
 * The build prerenders this very markup into /frage/<n>.html (with the starting state), so when the app takes
 * over the page it draws the same thing again: no flash, no layout shift.
 */
export const questionPage = (state: AppState, q: Question, catalog: Catalog, prefs: Prefs, overCatalog: boolean,
  explain: ReadonlyMap<string, Explanation> | null) =>
  `${plainBar('Frage', overCatalog ? 'back' : 'close')}
    ${crumbs(crumbsOf(q))}
    ${card(q, `${label(q)} · ${STATUS_LABEL[statusOf(state.progress[q.id])]}`, { kind: 'reveal', chosen: null }, { heading: 'h1', en: catalog.en.get(q.id), prefs, marked: q.id in state.marked, speak: true, explanation: explain?.get(q.id)?.de })}
    ${questionMore(q, catalog, explain)}
    ${keys('<kbd>M</kbd> merken', SPEAK_KEY)}`

const decimal = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 })

/** /verlauf: every saved exam, newest first, under a larger trend chart. */
export const verlauf = (state: AppState) => {
  const bar = plainBar('Verlauf', 'close')
  if (state.exams.length === 0) {
    return `${bar}<header class="page-head"><h1>Prüfungsverlauf</h1></header>
      <p class="muted center note">Noch keine Prüfung simuliert. Jede Simulation erscheint hier mit Datum und Ergebnis.</p>`
  }
  const trend = examTrend(state.exams, state.exams.length)
  const passed = state.exams.filter(e => e.score >= EXAM.passLiD).length
  // The average of one exam is just its score: say so instead of "Schnitt der letzten 1".
  const recent = Math.min(3, state.exams.length)
  const rows = state.exams.map(e =>
    examRow(e, new Date(e.date).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' }))).join('')
  return `${bar}
    <header class="page-head"><h1>Prüfungsverlauf</h1>
      <p class="muted">${plural(state.exams.length, 'Prüfung', 'Prüfungen')} · ${passed} bestanden</p></header>
    <section class="card chart">
      ${trendChart(trend.scores, { w: 320, h: 150, pad: 10, lo: 10, labels: true }, trend.scores.length === 1 ? 'Punkte der letzten Prüfung' : `Punkte der letzten ${trend.scores.length} Prüfungen, älteste zuerst`)}
      <dl class="odds">
        <div><dt>Beste</dt><dd>${trend.best}</dd></div>
        <div><dt>${recent === 1 ? 'Letzte Prüfung' : `Schnitt der letzten ${recent}`}</dt><dd>${decimal(trend.recentAverage ?? 0)}</dd></div>
      </dl>
    </section>
    <section class="card"><ul class="history">${rows}</ul></section>`
}
