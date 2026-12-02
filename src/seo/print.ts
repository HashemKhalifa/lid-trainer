import type { Explanation, Question, StateCode } from '../domain/model'
import { STATES } from '../domain/model'
import { EXAM } from '../domain/rules'
import { formatRoute } from '../domain/route'
import { splitCredit } from '../domain/text'
import { esc } from '../ui/html'
import IMAGE_SIZES from '../ui/image-sizes.json'
import { absolute } from './site'

/**
 * The print page of one Bundesland's 310 questions, which scripts/pdf.mjs turns into
 * dist/pdf/einbuergerungstest-<land>.pdf with Chrome (A4, page numbers in the footer). A plain document, black on
 * white: the right answer is marked by ✓ and bold type, never by colour alone, so it prints in black and white.
 * No app bundle; the site's serif (see SERIF) and the question images (from `base`).
 */

export interface PrintInput {
  readonly questions: ReadonlyArray<Question>
  readonly explain: ReadonlyMap<string, Explanation>
  readonly code: StateCode
  /** questions.json `version`, e.g. "2026-11-23.144456": the day the catalog was taken from the BAMF. */
  readonly version: string
  /** Where data/images/… resolve (the served dist/ root while the PDF is drawn). */
  readonly base: string
}

/** "2026-11-23.144456" → "23.11.2026"; anything else as it is. */
export const catalogDate = (version: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(version)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : version
}

/** The footer Chrome prints on every page (page.pdf footerTemplate): which PDF, and page x of y. */
export const printFooter = (code: StateCode) =>
  `<div style="width:100%;margin:0 14mm;font:7.5pt/1 ${SERIF.replace(/"/g, "'")};color:#555;display:flex;justify-content:space-between">`
  + `<span>Einbürgerungstest ${esc(STATES[code])} · alle 310 Fragen</span>`
  + `<span>Seite <span class="pageNumber"></span> von <span class="totalPages"></span></span></div>`

const SIZES: Readonly<Record<string, ReadonlyArray<number> | undefined>> = IMAGE_SIZES

/** The image with its own width and height (src/ui/image-sizes.json); CSS sets the printed size. */
const img = (src: string, alt: string, cls: string) => {
  const [w, h] = SIZES[src] ?? []
  if (!w || !h) throw new Error(`print: no size for ${src} in src/ui/image-sizes.json (run scripts/image-sizes.mjs)`)
  return `<img class="${cls}" src="${esc(src)}" alt="${esc(alt)}" width="${w}" height="${h}">`
}

const label = (q: Question) => (q.state ? `${q.state} ${q.n}` : `${q.n}`)

const questionHtml = (q: Question, explanation: string) => {
  const { text, credit } = splitCredit(q.q)
  const pictures = q.img.length === 4
  const answers = q.a.map((a, i) => {
    const right = i === q.s
    const picture = pictures ? img(q.img[i] ?? '', a, 'pic') : ''
    return `<li class="${right ? 'right' : ''}"><span class="mark">${right ? '✓' : ''}</span><span class="letter">${'ABCD'[i]}</span>`
      + `${picture}<span class="text">${right ? `<strong>${esc(a)}</strong> <span class="said">(richtige Antwort)</span>` : esc(a)}</span></li>`
  }).join('')
  const images = pictures ? '' : q.img.map(src => img(src, 'Bild zur Frage', 'qimg')).join('')
  return `<section class="q${pictures ? ' pictures' : ''}" id="${esc(q.id)}">
<h3><span class="n">${label(q)}</span> ${esc(text)}</h3>
${images ? `<div class="figs">${images}</div>` : ''}${credit ? `<p class="credit">${esc(credit)}</p>` : ''}
<ol class="answers">${answers}</ol>
${explanation ? `<p class="explain">${esc(explanation)}</p>` : ''}
</section>`
}

/**
 * The site's serif (src/style.css --serif) for all text. Its sans stack starts with the system UI font, which on a
 * Mac is a variable font that Chrome can only embed as Type 3 glyphs: larger files, poorer text. A serif is right
 * for paper anyway.
 */
const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif'

const STYLE = `
@page { size: A4; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; color: #111; background: #fff; font: 9.6pt/1.34 ${SERIF}; }
h1, h2, h3 { font-weight: 600; }
a { color: inherit; }
.title { border-bottom: 1.2pt solid #111; padding-bottom: 10pt; margin-bottom: 8pt; }
.title .eyebrow { font-size: 8pt; letter-spacing: .14em; text-transform: uppercase; color: #555; margin: 0 0 4pt; }
.title h1 { font-size: 20pt; line-height: 1.15; margin: 0 0 4pt; }
.title .sub { font-size: 12pt; margin: 0 0 10pt; }
.title dl { display: grid; grid-template-columns: max-content 1fr; gap: 2pt 10pt; margin: 0 0 8pt; font-size: 9pt; }
.title dt { color: #555; }
.title dd { margin: 0; }
.title .note { font-size: 8.4pt; color: #333; margin: 4pt 0 0; }
h2.part { font-size: 13pt; margin: 14pt 0 2pt; padding-bottom: 3pt; border-bottom: .8pt solid #111; break-after: avoid; }
h2.part + .q { border-top: 0; }
.state-part { break-before: page; }
.q { break-inside: avoid; page-break-inside: avoid; padding: 6pt 0 5pt; border-top: .5pt solid #bbb; }
.q h3 { font-size: 10.2pt; line-height: 1.3; margin: 0 0 3pt; padding-left: 13mm; text-indent: -13mm; }
.q h3 .n { display: inline-block; width: 13mm; white-space: nowrap; text-indent: 0; font-variant-numeric: tabular-nums; }
.figs { display: flex; gap: 6pt; margin: 2pt 0 2pt 13mm; }
.qimg { height: 34mm; width: auto; max-width: 100%; }
.credit { font-size: 7pt; color: #555; margin: 0 0 3pt 13mm; }
.answers { list-style: none; margin: 0; padding: 0 0 0 5mm; }
.answers li { display: flex; gap: 4pt; align-items: baseline; padding: .6pt 0; }
.answers .mark { width: 4mm; flex: none; font-weight: 700; }
.answers .letter { width: 1em; flex: none; color: #555; }
.answers li.right .letter { color: #111; font-weight: 700; }
.answers .said { font-size: 7.5pt; color: #555; }
.pictures .answers { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6pt; padding-left: 13mm; }
.pictures .answers li { flex-wrap: wrap; align-items: center; border: .5pt solid #bbb; padding: 3pt; }
.pictures .answers li.right { border: 1.6pt solid #111; }
.pictures .answers .said { display: none; }
.pic { order: 3; width: 100%; height: 26mm; object-fit: contain; }
.pictures .answers .text { flex: 1; }
.explain { font-size: 7.8pt; line-height: 1.33; color: #333; margin: 2.5pt 0 0 13mm; }
`

/** The whole print page: title block, questions 1–300, then the state's 10. */
export const printDocument = (input: PrintInput) => {
  const name = STATES[input.code]
  const general = input.questions.filter(q => q.state === null)
  const local = input.questions.filter(q => q.state === input.code)
  if (general.length !== 300 || local.length !== 10) {
    throw new Error(`print: ${name} has ${general.length} general and ${local.length} state questions (expected 300 and 10)`)
  }
  const item = (q: Question) => {
    const ex = input.explain.get(q.id)
    if (!ex) throw new Error(`print: no explanation for ${q.id}`)
    return questionHtml(q, ex.de)
  }
  const site = absolute('')
  const statePage = absolute(formatRoute({ _tag: 'state', code: input.code }, ''))
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<base href="${esc(input.base)}">
<title>Einbürgerungstest ${esc(name)}: alle 310 Fragen mit Antworten</title>
<style>${STYLE}</style>
</head>
<body>
<header class="title">
<p class="eyebrow">Einbürgerungstest · Leben in Deutschland</p>
<h1>Alle 310 Fragen mit Antworten</h1>
<p class="sub">Bundesland: <b>${esc(name)}</b> · die 300 allgemeinen Fragen und die 10 Fragen für ${esc(name)}</p>
<dl>
<dt>Stand</dt><dd>Fragenkatalog vom ${esc(catalogDate(input.version))}</dd>
<dt>Quelle</dt><dd>Gesamtfragenkatalog des Bundesamts für Migration und Flüchtlinge (BAMF)</dd>
<dt>Online üben</dt><dd><a href="${esc(statePage)}">${esc(site.replace(/^https?:\/\//, ''))}</a> – kostenlos, auch offline</dd>
</dl>
<p class="note">Die richtige Antwort ist mit ✓ und fett markiert. Die kurzen Erklärungen sind nicht amtlich; sie stammen vom LiD Trainer.
Im Test bekommst du ${EXAM.general + EXAM.state} dieser Fragen (${EXAM.general} allgemeine, ${EXAM.state} zu ${esc(name)}) und hast ${EXAM.minutes} Minuten Zeit;
ab ${EXAM.passLiD} richtigen ist er bestanden, für die Einbürgerung brauchst du ${EXAM.passCitizenship}.</p>
</header>
<h2 class="part">Allgemeine Fragen 1–${general.length}</h2>
${general.map(item).join('\n')}
<div class="state-part">
<h2 class="part">Die 10 Fragen für ${esc(name)}</h2>
${local.map(item).join('\n')}
</div>
</body>
</html>
`
}
