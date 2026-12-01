import type { Crumb } from '../domain/links'
import { neighbours, related } from '../domain/links'
import type { Explanation, Question, StateCode, Translation } from '../domain/model'
import { STATES } from '../domain/model'
import { type Topic, isTopic, slugOf, stateSlug } from '../domain/route'
import { EXAM } from '../domain/rules'
import { esc } from '../ui/html'
import { icon, sized } from '../ui/view'
import { answerText, firstSentence } from '../domain/text'
import { answerDescription, clip } from './site'

/**
 * The English pages (/en/question/21, /en/state/bayern, /en/catalog): static reading pages for people who search
 * in English, each the twin of a German page. They load no app bundle, so the German app never takes them over;
 * a button leads into the app, where EN shows the same translations. Their style is the English home page's
 * (en/index.html), so the English pages look alike and the CSS lives in one place.
 * Paths are relative to the app root, like everywhere in src/seo; the pages carry the root as <base href>.
 */

export const EN_STATES: Readonly<Record<StateCode, string>> = {
  BW: 'Baden-Württemberg', BY: 'Bavaria', BE: 'Berlin', BB: 'Brandenburg', HB: 'Bremen', HH: 'Hamburg', HE: 'Hesse',
  MV: 'Mecklenburg-Western Pomerania', NI: 'Lower Saxony', NW: 'North Rhine-Westphalia', RP: 'Rhineland-Palatinate',
  SL: 'Saarland', SN: 'Saxony', ST: 'Saxony-Anhalt', SH: 'Schleswig-Holstein', TH: 'Thuringia',
}

export const EN_TOPICS: Readonly<Record<Topic, string>> = {
  'Grundrechte & Verfassung': 'Basic rights & constitution', 'Staat & Politik': 'State & politics',
  'Wahlen & Parteien': 'Elections & parties', 'Recht & Alltag': 'Law & everyday life', Geschichte: 'History',
  'Europa & Welt': 'Europe & the world', 'Gesellschaft & Familie': 'Society & family',
}

const BRAND = 'LiD Trainer'
const TOTAL = EXAM.general + EXAM.state
const CODES = Object.keys(STATES) as StateCode[]

export const EN_HOME = 'en/'
export const EN_CATALOG = 'en/catalog'
export const enQuestionPath = (q: Question) => `en/question/${slugOf(q.id) ?? ''}`
export const enStatePath = (code: StateCode) => `en/state/${stateSlug(code)}`

/** "Bavaria (Bayern)": the English name, with the German one the test uses when they differ. */
const stateName = (code: StateCode) => (EN_STATES[code] === STATES[code] ? STATES[code] : `${EN_STATES[code]} (${STATES[code]})`)

/** "Question 21", "Bavaria Question 3". */
export const enLabel = (q: Question) => (q.state ? `${EN_STATES[q.state]} Question ${q.n}` : `Question ${q.n}`)
const shortLabel = (q: Question) => (q.state ? `${q.state} ${q.n}` : `No. ${q.n}`)

const unfinished = (text: string) => text.replace(/\s*\.\.\.\s*$/, ' …')

export const enTitle = (q: Question, t: Translation) => `${enLabel(q)}: ${clip(unfinished(t.q), 60)} – Answer | ${BRAND}`

export const enDescription = (q: Question, t: Translation, explanation: string) =>
  answerDescription('Correct answer:', t.q, rightAnswer(q, t), explanation)

const hasPictureAnswers = (q: Question) => q.img.length === 4

/** The English right answer (the German one where a translation lacks it). */
const rightAnswer = (q: Question, t: Translation) => t.a[q.s] ?? q.a[q.s] ?? ''

/** The answer as text on its own: "Image 1" or "3" says nothing without the picture, so the explanation comes with it. */
export const enAnswerText = (q: Question, t: Translation, explanation: string) => answerText(rightAnswer(q, t), explanation)

const HOME: Crumb = { name: 'Citizenship test', path: EN_HOME }
const CATALOG: Crumb = { name: 'All questions', path: EN_CATALOG }

export const enCrumbs = (q: Question): ReadonlyArray<Crumb> => [
  HOME,
  q.state ? { name: EN_STATES[q.state], path: enStatePath(q.state) } : CATALOG,
  { name: `Question ${q.n}`, path: enQuestionPath(q) },
]
export const enStateCrumbs = (code: StateCode): ReadonlyArray<Crumb> => [HOME, CATALOG, { name: EN_STATES[code], path: enStatePath(code) }]
export const enCatalogCrumbs: ReadonlyArray<Crumb> = [HOME, CATALOG]

/**
 * Google's Education Q&A markup (flashcards), which it supports for English pages: a Quiz of Flashcard questions,
 * each with its accepted answer. The same question and answer are visible on the page.
 */
export const flashcardLd = (name: string, cards: ReadonlyArray<{ readonly question: string; readonly answer: string }>) => ({
  '@context': 'https://schema.org',
  '@type': 'Quiz',
  name,
  inLanguage: 'en',
  about: { '@type': 'Thing', name: 'German citizenship test (Leben in Deutschland)' },
  hasPart: cards.map(c => ({ '@type': 'Question', eduQuestionType: 'Flashcard', text: c.question, acceptedAnswer: { '@type': 'Answer', text: c.answer } })),
})

// ---- the document ----

export interface EnDocument {
  /** The app root, as the German pages have it in <base href>; links on the page are relative to it. */
  readonly base: string
  /** The English home page's stylesheet. */
  readonly style: string
  /** Title, description, canonical, hreflang, Open Graph and JSON-LD (site.ts headHtml). */
  readonly head: string
  readonly body: string
}

export const enDocument = (d: EnDocument) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#fcf9f3">
<base href="${esc(d.base)}">
${d.head}
<link rel="icon" href="icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="icon-192.png">
<style>${d.style}</style>
</head>
<body>
<main>${d.body}</main>
</body>
</html>
`

// ---- the parts of a page ----

export interface EnData {
  readonly questions: ReadonlyArray<Question>
  readonly en: ReadonlyMap<string, Translation>
  readonly explain: ReadonlyMap<string, Explanation>
}

const translation = (data: EnData, q: Question) => {
  const t = data.en.get(q.id)
  if (!t) throw new Error(`prerender: no English translation for ${q.id} in data/en.json`)
  if (t.a.length !== q.a.length) throw new Error(`prerender: ${q.id} has ${t.a.length} English answers in data/en.json, expected ${q.a.length}`)
  return t
}
const explanation = (data: EnData, q: Question) => {
  const ex = data.explain.get(q.id)
  if (!ex) throw new Error(`prerender: no explanation for ${q.id} in data/explain.json`)
  return ex
}

const crumbsHtml = (items: ReadonlyArray<Crumb>) =>
  `<nav class="crumbs" aria-label="Breadcrumb"><ol>${items.map((c, i) => i === items.length - 1
    ? `<li aria-current="page">${esc(c.name)}</li>`
    : `<li><a href="${c.path}">${esc(c.name)}</a></li>`).join('')}</ol></nav>`

/** What one person studies: every general question and their state's 10. */
const studied = (data: EnData) => data.questions.filter(q => q.state === null).length + 10

const cta = (data: EnData, state: StateCode | null) => state
  ? `<a class="cta" href="./?land=${state.toLowerCase()}">Practise all ${studied(data)} questions for ${esc(EN_STATES[state])} →</a>`
  : `<a class="cta" href="./">Practise all ${studied(data)} questions in the app →</a>`
const ctaNote = '<p class="note">Free · no account · works offline. The test itself is in German; in the app, tap <em>EN</em> to show these translations.</p>'

const footer = `<hr><footer>The English translations and explanations were written for this app as a study aid and are not official.
  LiD Trainer is an independent study tool and is not affiliated with the BAMF.</footer>`

/** The German original beside the English, unless they read the same ("Konrad Adenauer", "16"). */
const original = (de: string, en: string, html: (de: string) => string) => (de.trim() === en.trim() ? '' : html(de))

/**
 * One question in full: English text, the German original small, every answer, the right one marked. Image alt
 * texts say what the question's picture and the right picture show (the explanation's first sentence): the answer
 * is on the page anyway.
 */
const questionCard = (q: Question, t: Translation, explanation: string, heading: 'h1' | 'h3', meta: string) => {
  const pictures = hasPictureAnswers(q)
  const shows = firstSentence(explanation)
  const images = pictures ? '' : q.img.map(src => `<img class="qimg" src="${src}" alt="${esc(`Image for the question: ${shows}`)}"${sized(src)} decoding="async">`).join('')
  const answers = q.a.map((de, i) => {
    const right = i === q.s
    const en = t.a[i] ?? de
    const img = pictures ? `<img src="${q.img[i]}" alt="${esc(right ? `${en}: ${shows}` : en)}"${sized(q.img[i] ?? '')} decoding="async">` : ''
    const mark = right ? `<em class="mark">${icon('check')}correct</em>` : ''
    return `<li${right ? ' class="right"' : ''}><b>${'ABCD'[i]}</b>${img}<span>${esc(en)}${original(de, en, d => `<small lang="de">${esc(d)}</small>`)}</span>${mark}</li>`
  }).join('')
  const rightEn = rightAnswer(q, t)
  return `<p class="kicker">${meta}</p>
    <${heading}>${esc(t.q)}</${heading}>
    <p class="de" lang="de"><span lang="en">German original:</span> ${esc(q.q)}</p>
    ${images}
    <ol class="answers${pictures ? ' pictures' : ''}">${answers}</ol>
    <p class="answer-line"><strong>Answer:</strong> ${esc(rightEn)}${original(q.a[q.s] ?? '', rightEn, d => ` <span lang="de">(${esc(d)})</span>`)}</p>`
}

const listItem = (data: EnData, q: Question, answer: boolean) => {
  const t = translation(data, q)
  return `<li><a href="${enQuestionPath(q)}"><span class="n">${shortLabel(q)}</span> ${esc(t.q)}</a>${
    answer ? `<p class="ans"><span>Answer:</span> ${esc(enAnswerText(q, t, explanation(data, q).en))}</p>` : ''}</li>`
}

const stateLinks = (except: StateCode | null) =>
  `<ul class="links">${CODES.filter(c => c !== except).map(c => `<li><a href="${enStatePath(c)}">${esc(stateName(c))}</a></li>`).join('')}</ul>`

const testFormat = `The test has ${TOTAL} questions: ${EXAM.general} general ones and ${EXAM.state} about your federal state. `
  + `You have ${EXAM.minutes} minutes. ${EXAM.passLiD} correct answers pass the Leben in Deutschland test; `
  + `for citizenship (Einbürgerung) you need at least ${EXAM.passCitizenship}.`

// ---- the pages ----

/** /en/question/21: the question with its answer, the explanation, neighbours, related questions, the way into the app. */
export const enQuestionBody = (data: EnData, q: Question) => {
  const t = translation(data, q)
  const ex = explanation(data, q)
  const topic = q.state === null && isTopic(ex.topic) ? ex.topic : null
  const where = q.state
    ? `<p class="note">Federal state: <a href="${enStatePath(q.state)}">all 10 questions for ${esc(EN_STATES[q.state])}</a></p>`
    : topic ? `<p class="note">Topic: ${esc(EN_TOPICS[topic])}</p>` : ''
  const { prev, next } = neighbours(data.questions, q)
  const nav = `<nav class="q-nav" aria-label="Previous and next question">${
    prev ? `<a rel="prev" href="${enQuestionPath(prev)}">← ${shortLabel(prev)}</a>` : '<span></span>'}${
    next ? `<a rel="next" href="${enQuestionPath(next)}">${shortLabel(next)} →</a>` : '<span></span>'}</nav>`
  const more = related(data.questions, x => data.explain.get(x.id)?.topic ?? null, q, 4)
  const relatedHtml = more.length
    ? `<h2>${q.state ? `More questions for ${esc(EN_STATES[q.state])}` : 'More questions on this topic'}</h2>
      <ul class="qlist">${more.map(x => listItem(data, x, false)).join('')}</ul>`
    : ''
  const part = data.questions.filter(x => x.state === q.state).length
  const meta = `${q.state ? esc(EN_STATES[q.state]) : 'Leben in Deutschland'} · question ${q.n} of ${part}`
  return `${crumbsHtml(enCrumbs(q))}
    <article class="question">${questionCard(q, t, ex.en, 'h1', meta)}</article>
    <h2>Explanation</h2>
    <p>${esc(ex.en)}</p>
    ${where}
    ${nav}
    ${relatedHtml}
    ${cta(data, q.state)}
    ${ctaNote}
    <p class="note"><a href="${`frage/${slugOf(q.id) ?? ''}`}" hreflang="de" lang="de">Diese Frage auf Deutsch</a></p>
    ${footer}`
}

/** /en/state/bayern: the test format, the state's 10 questions in full with explanations, and the way into the app. */
export const enStateBody = (data: EnData, code: StateCode) => {
  const name = EN_STATES[code]
  const general = data.questions.filter(q => q.state === null).length
  const cards = data.questions.filter(q => q.state === code).map(q =>
    `<article class="question sample">${questionCard(q, translation(data, q), explanation(data, q).en, 'h3', `<a href="${enQuestionPath(q)}">${shortLabel(q)}</a>`)}
      <p class="explain">${esc(explanation(data, q).en)}</p></article>`).join('')
  return `${crumbsHtml(enStateCrumbs(code))}
    <p class="kicker">Einbürgerungstest · ${esc(STATES[code])}</p>
    <h1>German citizenship test for ${esc(stateName(code))}: all ${general + 10} questions</h1>
    <p class="lead">If you live in ${esc(name)}, you study ${general + 10} questions: the ${general} general questions and the 10 questions about ${esc(name)}. ${testFormat}</p>
    ${cta(data, code)}
    ${ctaNote}
    <h2>The 10 questions for ${esc(name)}</h2>
    ${cards}
    <h2>The ${general} general questions</h2>
    <p><a href="${EN_CATALOG}">All general questions in English, with answers</a></p>
    <h2>Other federal states</h2>${stateLinks(code)}
    <p class="note"><a href="bundesland/${stateSlug(code)}" hreflang="de" lang="de">Diese Seite auf Deutsch</a></p>
    ${footer}`
}

/** /en/catalog: every question in English with its answer, linked to its page; the general ones in blocks of 50. */
export const enCatalogBody = (data: EnData) => {
  const general = data.questions.filter(q => q.state === null)
  const blocks = Array.from({ length: Math.ceil(general.length / 50) }, (_, i) => general.slice(i * 50, i * 50 + 50))
  const list = (qs: ReadonlyArray<Question>) => `<ol class="qlist">${qs.map(q => listItem(data, q, true)).join('')}</ol>`
  return `${crumbsHtml(enCatalogCrumbs)}
    <p class="kicker">Einbürgerungstest · Leben in Deutschland</p>
    <h1>All ${data.questions.length} questions of the German citizenship test in English</h1>
    <p class="lead">The official BAMF catalogue for the citizenship test, translated: ${general.length} general questions and 10 for each
      of the 16 federal states. The correct answer is under every question; open a question for all four answers, the German original and an explanation.</p>
    ${cta(data, null)}
    <h2>Questions for your federal state</h2>${stateLinks(null)}
    ${blocks.map(b => `<h2>General questions ${b[0]!.n}–${b[b.length - 1]!.n}</h2>${list(b)}`).join('')}
    ${CODES.map(code => `<h2>${esc(stateName(code))}</h2>${list(data.questions.filter(q => q.state === code))}
      <p class="note"><a href="${enStatePath(code)}">All questions for ${esc(EN_STATES[code])} with explanations</a></p>`).join('')}
    <p class="note"><a href="katalog" hreflang="de" lang="de">Der Fragenkatalog auf Deutsch</a></p>
    ${footer}`
}

/**
 * Links for the English home page (en/index.html, which has no <base>, so they are relative to en/): the catalog
 * and every state, so every English question is two clicks from there.
 */
export const enHomeLinks = () => {
  const local = (path: string) => path.slice(EN_HOME.length)
  return `<h2>All questions in English</h2>
  <p><a href="${local(EN_CATALOG)}">All 460 questions with their answers</a>, or the questions for your federal state:</p>
  <ul class="links">${CODES.map(c => `<li><a href="${local(enStatePath(c))}">${esc(stateName(c))}</a></li>`).join('')}</ul>`
}
