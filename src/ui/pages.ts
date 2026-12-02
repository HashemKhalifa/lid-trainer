import type { Explanation, Question, StateCode } from '../domain/model'
import { STATES } from '../domain/model'
import type { Crumb } from '../domain/links'
import { type Topic, TOPICS, formatRoute } from '../domain/route'
import { EXAM } from '../domain/rules'
import { esc } from './html'
import { type Catalog, type Prefs, card, crumbs, ctaHref, label, pdfLink, plainBar, questionHref, questionItem } from './view'

/**
 * The pages the build prerenders for search engines and visitors that the app leaves as served ("static" screens):
 * the full catalog (/katalog), one page per Bundesland and one per topic. Their links are plain links, so back
 * returns to them; only the button into the interactive catalog is an app action.
 */

const HOME: Crumb = { name: 'Einbürgerungstest', path: '' }
const KATALOG: Crumb = { name: 'Fragenkatalog', path: 'katalog' }
const PREFS: Prefs = { en: false, theme: 'system' }
const TOTAL = EXAM.general + EXAM.state

export const stateCrumbs = (code: StateCode): ReadonlyArray<Crumb> =>
  [HOME, KATALOG, { name: STATES[code], path: formatRoute({ _tag: 'state', code }, '') }]
export const topicCrumbs = (topic: Topic): ReadonlyArray<Crumb> =>
  [HOME, KATALOG, { name: topic, path: formatRoute({ _tag: 'topic', topic }, '') }]
export const katalogCrumbs: ReadonlyArray<Crumb> = [HOME, KATALOG]
export const pdfHubPath = formatRoute({ _tag: 'pdfs' }, '')
export const pdfHubCrumbs: ReadonlyArray<Crumb> = [HOME, { name: 'Fragen als PDF', path: pdfHubPath }]

const general = (catalog: Catalog) => catalog.questions.filter(q => q.state === null)
const ofState = (catalog: Catalog, code: StateCode) => catalog.questions.filter(q => q.state === code)
const ofTopic = (catalog: Catalog, explain: ReadonlyMap<string, Explanation>, topic: Topic) =>
  general(catalog).filter(q => explain.get(q.id)?.topic === topic)

const stateLink = (code: StateCode) => `<a href="${formatRoute({ _tag: 'state', code }, '')}">${STATES[code]}</a>`
const topicLink = (topic: Topic) => `<a href="${formatRoute({ _tag: 'topic', topic }, '')}">${esc(topic)}</a>`
const stateLinks = (except: StateCode | null) =>
  `<ul class="links">${(Object.keys(STATES) as StateCode[]).filter(c => c !== except).map(c => `<li>${stateLink(c)}</li>`).join('')}</ul>`
const topicLinks = (except: Topic | null) =>
  `<ul class="links">${TOPICS.filter(t => t !== except).map(t => `<li>${topicLink(t)}</li>`).join('')}</ul>`

const pdfHubLink = (text: string) => `<a href="${pdfHubPath}">${esc(text)}</a>`

const testFormat = `Der Test „Leben in Deutschland“ hat ${TOTAL} Fragen: ${EXAM.general} allgemeine und ${EXAM.state} zu deinem Bundesland. `
  + `Du hast ${EXAM.minutes} Minuten Zeit. Mit ${EXAM.passLiD} richtigen Antworten ist der Test bestanden, `
  + `für die Einbürgerung brauchst du mindestens ${EXAM.passCitizenship}.`

/** Questions with their answers; the explanations say what a picture answer ("Bild 1") shows. */
const list = (qs: ReadonlyArray<Question>, explain: ReadonlyMap<string, Explanation>) =>
  `<ol class="qlist">${qs.map(q => questionItem(q, explain.get(q.id)?.de ?? '')).join('')}</ol>`

/** /katalog: every question with a link to its page and the right answer, the general ones in blocks of 50. */
export const katalogPage = (catalog: Catalog, explain: ReadonlyMap<string, Explanation>) => {
  const all = general(catalog)
  const blocks = Array.from({ length: Math.ceil(all.length / 50) }, (_, i) => all.slice(i * 50, i * 50 + 50))
  const generalHtml = blocks.map(b =>
    `<section><h2>Allgemeine Fragen ${b[0]!.n}–${b[b.length - 1]!.n}</h2>${list(b, explain)}</section>`).join('')
  const statesHtml = (Object.keys(STATES) as StateCode[]).map(code =>
    `<section><h2>${STATES[code]}</h2>${list(ofState(catalog, code), explain)}
      <p class="muted small more-link"><a href="${formatRoute({ _tag: 'state', code }, '')}">Alle Fragen für ${STATES[code]} mit Erklärungen</a></p></section>`).join('')
  return `${plainBar('Katalog', 'close')}
    ${crumbs(katalogCrumbs)}
    <div class="hub">
    <header class="page-head"><h1>Fragenkatalog: alle ${catalog.questions.length} Fragen mit Antworten</h1>
      <p class="lead">Der offizielle Gesamtfragenkatalog des BAMF für den Einbürgerungstest: ${all.length} allgemeine Fragen
        und je 10 Fragen für jedes der 16 Bundesländer. Unter jeder Frage steht die richtige Antwort; ein Klick auf die Frage
        zeigt alle Antwortmöglichkeiten und eine Erklärung.</p></header>
    <p class="cta"><button class="primary" data-action="browse">Fragen durchsuchen und üben</button></p>
    <p class="muted small more-link">Zum Ausdrucken: ${pdfHubLink('alle 310 Fragen deines Bundeslandes als PDF')}</p>
    <h2>Themen</h2>${topicLinks(null)}
    ${generalHtml}
    ${statesHtml}
    <p class="cta"><a class="button primary" href="${ctaHref(null)}">Jetzt alle 310 Fragen üben</a></p>
    </div>`
}

/** /bundesland/bayern: the test format, the state's 10 questions in full with explanations, and the way into the app. */
export const statePage = (catalog: Catalog, explain: ReadonlyMap<string, Explanation>, code: StateCode) => {
  const name = STATES[code]
  const cards = ofState(catalog, code).map(q => {
    const ex = explain.get(q.id)
    return card(q, `<a class="qlink" href="${questionHref(q)}">${label(q)}</a>`, { kind: 'reveal', chosen: null },
      { heading: 'h3', prefs: PREFS, after: ex ? `<p class="explain-text">${esc(ex.de)}</p>` : '', explanation: ex?.de })
  }).join('')
  return `${plainBar(name, 'close')}
    ${crumbs(stateCrumbs(code))}
    <div class="hub">
    <header class="page-head"><h1>Einbürgerungstest ${esc(name)}: alle 310 Fragen</h1>
      <p class="lead">Für den Test in ${esc(name)} lernst du 310 Fragen: die ${general(catalog).length} allgemeinen Fragen und
        die 10 Fragen zu ${esc(name)}. ${testFormat}</p></header>
    <p class="cta"><a class="button primary" href="${ctaHref(code)}">Mit ${esc(name)} üben</a></p>
    <p class="muted small more-link">Zum Ausdrucken: ${pdfLink(code, `alle 310 Fragen für ${name} als PDF`)}
      (<a href="${pdfHubPath}">andere Bundesländer</a>)</p>
    <h2>Die 10 Fragen für ${esc(name)}</h2>
    ${cards}
    <h2>Die ${general(catalog).length} allgemeinen Fragen</h2>
    <p class="muted"><a href="katalog">Alle allgemeinen Fragen mit Antworten</a>, nach Themen: </p>${topicLinks(null)}
    <h2>Andere Bundesländer</h2>${stateLinks(code)}
    </div>`
}

/** /thema/geschichte: the general questions on one topic, each with its answer. */
export const topicPage = (catalog: Catalog, explain: ReadonlyMap<string, Explanation>, topic: Topic) => {
  const qs = ofTopic(catalog, explain, topic)
  return `${plainBar('Thema', 'close')}
    ${crumbs(topicCrumbs(topic))}
    <div class="hub">
    <header class="page-head"><h1>${esc(topic)}: ${qs.length} Fragen zum Einbürgerungstest</h1>
      <p class="lead">Alle allgemeinen Fragen aus dem BAMF-Fragenkatalog zum Thema ${esc(topic)}, mit der richtigen Antwort.
        Ein Klick auf eine Frage zeigt alle Antwortmöglichkeiten und eine Erklärung.</p></header>
    ${list(qs, explain)}
    <p class="cta"><a class="button primary" href="${ctaHref(null)}">Jetzt alle 310 Fragen üben</a></p>
    <h2>Weitere Themen</h2>${topicLinks(topic)}
    <h2>Fragen für dein Bundesland</h2>${stateLinks(null)}
    </div>`
}

/** Size and length of a written PDF (scripts/pdf.mjs), for the list on /fragen-pdf. */
export interface PdfInfo { readonly bytes: number; readonly pages: number }

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}&nbsp;MB`

/**
 * /fragen-pdf: the 16 printable PDFs, one per Bundesland (all 310 questions with answers and explanations).
 * `stand`: the catalog's date as printed in the PDFs. Without `pdfs` (unit tests) the list names no sizes.
 */
export const pdfHubPage = (stand: string, pdfs: ReadonlyMap<StateCode, PdfInfo> | null) => {
  const items = (Object.keys(STATES) as StateCode[]).map(code => {
    const info = pdfs?.get(code)
    return `<li>${pdfLink(code, STATES[code])}<span class="muted small">${info ? `${info.pages}&nbsp;Seiten · ${megabytes(info.bytes)}` : 'PDF'}</span></li>`
  }).join('')
  return `${plainBar('Fragen als PDF', 'close')}
    ${crumbs(pdfHubCrumbs)}
    <div class="hub">
    <header class="page-head"><h1>Einbürgerungstest: alle Fragen als PDF</h1>
      <p class="lead">Zum Ausdrucken oder Lesen ohne App: für jedes Bundesland eine PDF-Datei mit allen 310 Fragen, die du
        für den Test „Leben in Deutschland“ lernst – die 300 allgemeinen und die 10 deines Bundeslandes. Bei jeder Frage
        ist die richtige Antwort mit ✓ und fett markiert, dazu eine kurze Erklärung. Format A4, gut lesbar auch in Schwarz-Weiß.</p></header>
    <h2>PDF für dein Bundesland</h2>
    <ul class="pdf-list">${items}</ul>
    <p class="muted small">Quelle: Gesamtfragenkatalog des BAMF, Stand ${esc(stand)}. Die Erklärungen sind nicht amtlich.</p>
    <p class="cta"><a class="button primary" href="${ctaHref(null)}">Lieber online üben – mit Prüfungssimulation</a></p>
    <h2>Online nachlesen</h2>
    <p class="muted"><a href="katalog">Der ganze Fragenkatalog mit Antworten</a>, nach Themen: </p>${topicLinks(null)}
    <p class="muted">Die Fragen deines Bundeslandes mit Erklärungen: </p>${stateLinks(null)}
    </div>`
}

/** Links for the home page's "Über diese App" text, so every question is two clicks from home. */
export const homeLinks = () =>
  `<h3>Alle Fragen zum Nachlesen</h3>
  <p><a href="katalog">Der ganze Fragenkatalog mit Antworten</a>. Nach Thema:</p>${topicLinks(null)}
  <p>Nach Bundesland:</p>${stateLinks(null)}
  <p>Zum Ausdrucken: <a href="${pdfHubPath}">alle 310 Fragen für dein Bundesland als PDF</a>.</p>`
