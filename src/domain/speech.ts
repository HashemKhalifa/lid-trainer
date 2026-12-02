/**
 * Vorlesen: what the speaker button on a question card reads, in which pieces, and with which voice. Pure, so the
 * engine wrapper (src/ui/speech.ts) only plays what this hands it.
 *
 * Pieces are short on purpose: some engines (Chrome, older iOS) stall or cut off a long utterance, and a piece per
 * sentence or answer also gives natural pauses.
 */
import type { Question } from './model'
import { splitCredit } from './text'

/** Longer pieces are split again at a comma, semicolon or colon. */
export const MAX_PIECE = 180

/** Spellings a German voice reads badly or letter by letter, written out. */
const SPOKEN: ReadonlyArray<readonly [RegExp, string]> = [
  [/\.{3}/g, '…'],
  [/\bArt\.\s*(?=\d)/g, 'Artikel '],
  [/\bAbs\.\s*(?=\d)/g, 'Absatz '],
  [/\bz\.\s?B\./g, 'zum Beispiel'],
  [/\bd\.\s?h\./g, 'das heißt'],
  [/\bu\.\s?a\./g, 'unter anderem'],
  [/\bbzw\./g, 'beziehungsweise'],
  [/\busw\./g, 'und so weiter'],
  [/\bca\.\s*(?=\d)/g, 'circa '],
  [/\bNr\.\s*(?=\d)/g, 'Nummer '],
  [/§\s*/g, 'Paragraf '],
  [/\bGG\b/g, 'Grundgesetz'],
  // "Bürgerin/Bürger", "die/der"; not "CDU/CSU", "Bündnis 90/Die Grünen" or "1521/22".
  [/(?<=[a-zäöüß])\/(?=[a-zäöüA-ZÄÖÜ])/g, ' oder '],
  [/\s+/g, ' '],
]

/** Text as a German voice should get it: abbreviations written out, "Einwohnerinnen/Einwohner" as "… oder …". */
export const speakable = (text: string) => SPOKEN.reduce((t, [re, to]) => t.replace(re, to), text).trim()

/**
 * Sentences: a split after . ! ? or … followed by a space and a capital (or a quote). "14. Lebensjahr" and
 * "3. Oktober" stay whole (an ordinal: one to three digits before the dot), as do "z. B." and an initial (one letter
 * before the dot); a year ends a sentence ("… seit 1990. Im …").
 */
export const sentences = (text: string): ReadonlyArray<string> =>
  text.split(/(?<=(?<!(?:^|\D)\d{1,3}|(?:^|\s)\p{L})[.!?…])\s+(?=["„“\p{Lu}])/u).map(s => s.trim()).filter(s => s !== '')

/** A sentence longer than `max`, cut at the comma (or ; :) nearest its middle, again until every piece fits. */
export const fit = (sentence: string, max = MAX_PIECE): ReadonlyArray<string> => {
  if (sentence.length <= max) return [sentence]
  const cuts = [...sentence.matchAll(/[,;:]\s/g)].map(m => m.index + 1)
  if (cuts.length === 0) return [sentence]
  const middle = sentence.length / 2
  const at = cuts.reduce((best, c) => (Math.abs(c - middle) < Math.abs(best - middle) ? c : best))
  return [...fit(sentence.slice(0, at).trim(), max), ...fit(sentence.slice(at).trim(), max)]
}

const pieces = (text: string) => sentences(speakable(text)).flatMap(s => fit(s))

const LETTERS = 'ABCD'

export interface ReadOptions {
  /** The card shows the right answer (Lernen, a question page, Üben after answering). */
  readonly revealed: boolean
  /** The short German explanation (explain.json `de`); read only when the card is revealed. */
  readonly explanation?: string | undefined
  /**
   * Only what the reveal adds: the right answer and the explanation. For the second tap in Üben, after the question
   * and its answers were read before answering.
   */
  readonly onlyReveal?: boolean
}

/**
 * What the speaker button reads, piece by piece: the question (without its photo credit), then the answers as
 * "A: …", "B: …" in the order shown ("Bild 1" stays "Bild 1"). On a revealed card then the right answer and the
 * explanation.
 */
export const readAloud = (q: Question, o: ReadOptions): ReadonlyArray<string> => {
  const right = q.a[q.s] ?? ''
  const reveal = o.revealed
    ? [`Richtig ist ${LETTERS[q.s]}: ${speakable(right)}`, ...(o.explanation ? pieces(o.explanation) : [])]
    : []
  if (o.revealed && o.onlyReveal) return reveal
  const question = pieces(splitCredit(q.q).text)
  const answers = q.a.map((a, i) => `${LETTERS[i]}: ${speakable(a)}`)
  return [...question, ...answers.flatMap(a => fit(a)), ...reveal]
}

/** The parts of a SpeechSynthesisVoice that matter for choosing one. */
export interface VoiceLike {
  readonly name: string
  readonly lang: string
  readonly localService: boolean
  readonly default: boolean
}

/** Better-sounding voices, as engines name them (Apple: "Anna (Premium)", "(Erweitert)"; Microsoft: "Natural"). */
const QUALITY = /premium|enhanced|erweitert|verbessert|natural|neural|wavenet/i
/** macOS and iOS also offer joke voices for de-DE ("Grandma", "Bubbles", "Zarvox" …). Never those. */
const NOVELTY = /\b(albert|bad news|bahh|bells|boing|bubbles|cellos|eddy|flo|fred|good news|grandma|grandpa|jester|junior|kathy|organ|ralph|reed|rocko|sandy|shelley|superstar|trinoids|whisper|wobble|zarvox)\b/i

const isGerman = (v: VoiceLike) => /^de([-_]|$)/i.test(v.lang)

/**
 * The voice to read with, or null when there is no German one (then there is no speaker button). On the device
 * first (it works offline and starts at once), then de-DE over de-AT / de-CH, then a better quality.
 */
export const pickVoice = <V extends VoiceLike>(voices: ReadonlyArray<V>): V | null => {
  const score = (v: V) =>
    (v.localService ? 8 : 0) + (/^de[-_]DE$/i.test(v.lang) ? 4 : 0) + (QUALITY.test(v.name) ? 2 : 0) + (v.default ? 1 : 0)
  const german = voices.filter(isGerman)
  const serious = german.filter(v => !NOVELTY.test(v.name))
  const pool = serious.length ? serious : german
  return pool.reduce<V | null>((best, v) => (best === null || score(v) > score(best) ? v : best), null)
}
