/**
 * Small text rules for questions and answers, shared by the app's views and the prerendered pages (src/seo), so a
 * heading, a list row, a title and a description all clean the same text the same way.
 */

/** A photo credit (© …) at the end of a question: it belongs under the picture, not in a heading or a title. */
export const splitCredit = (question: string): { readonly text: string; readonly credit: string } => {
  const m = /^(.*?)\s*(©.*)$/s.exec(question)
  return m ? { text: m[1]!, credit: m[2]!.trim() } : { text: question, credit: '' }
}

/** "Bild 1", "Image 4", or a number on a map ("3"): an answer that says nothing without its picture. */
export const isBareLabel = (answer: string) => /^((Bild|Image)\s*)?[1-4]$/.test(answer.trim())

/** Up to the first full stop (or ? !) that ends a sentence; "14." or "3. Oktober" do not. */
export const firstSentence = (text: string) => {
  const m = /^.*?(?<!\d)[.!?](?=\s|$)/s.exec(text.trim())
  return (m ? m[0] : text).trim()
}

/** The answer as text on its own: a picture label gets the explanation's first sentence, which says what it shows. */
export const answerText = (answer: string, explanation: string | undefined) =>
  isBareLabel(answer) && explanation ? `${answer.trim()} – ${firstSentence(explanation)}` : answer.trim()

const UNFINISHED = /\s*(\.\.\.|…)\s*$/
/** Room for the completed sentence, so "Richtige Antwort: …" and some explanation still fit 155 characters. */
const COMPLETED_MAX = 110

/**
 * An unfinished question ("Alle Staatsgewalt geht vom ...") read with its answer ("Volke aus."): the last sentence
 * of the stem, then the answer, so the answer makes sense on its own in a description. A long stem is shortened
 * from the front; a finished question leaves the answer as it is.
 */
export const completedAnswer = (question: string, answer: string) => {
  const a = answer.trim()
  const stem = splitCredit(question).text
  if (!UNFINISHED.test(stem)) return a
  const tail = stem.replace(UNFINISHED, '').split(/[?:!]\s+|(?<!\d)\.\s+(?=[A-ZÄÖÜ"„“])/).pop()!.trim()
  const room = COMPLETED_MAX - a.length - 1
  const words = tail.split(/\s+/)
  let kept = ''
  for (let i = words.length - 1; i >= 0; i--) {
    const next = kept ? `${words[i]} ${kept}` : words[i]!
    if (next.length + (i > 0 ? 2 : 0) > room) break
    kept = next
  }
  if (!kept) return a
  return `${kept === words.join(' ') ? '' : '… '}${kept} ${a}`
}
