import type { Question } from './model'
import { STATES } from './model'
import { formatRoute } from './route'

/**
 * Links between question pages (/frage/21): previous and next in the official order, and related questions.
 * Pure and deterministic, because the prerendered page and the app must draw exactly the same links.
 */

/** The general questions, or one state's: the part of the catalog a question is numbered in. */
const partOf = (questions: ReadonlyArray<Question>, q: Question) =>
  questions.filter(x => x.state === q.state).toSorted((a, b) => a.n - b.n)

export const neighbours = (questions: ReadonlyArray<Question>, q: Question) => {
  const part = partOf(questions, q)
  const at = part.findIndex(x => x.id === q.id)
  return { prev: part[at - 1] ?? null, next: at < 0 ? null : part[at + 1] ?? null }
}

/**
 * Up to `count` questions on the same topic: the ones after it first, wrapping around, so every question of a topic
 * is linked from the one before it. State questions relate to the rest of their state; `topicOf` is not asked.
 */
export const related = (
  questions: ReadonlyArray<Question>,
  topicOf: (q: Question) => string | null,
  q: Question,
  count: number,
): ReadonlyArray<Question> => {
  const topic = q.state === null ? topicOf(q) : null
  if (q.state === null && topic === null) return []
  const same = partOf(questions, q).filter(x => x.id === q.id || q.state !== null || topicOf(x) === topic)
  const at = same.findIndex(x => x.id === q.id)
  return [...same.slice(at + 1), ...same.slice(0, Math.max(0, at))].slice(0, count)
}

/** "Frage 21", "Bayern Frage 3": how a question page names its question (title, breadcrumb). */
export const pageLabel = (q: Question) => (q.state ? `${STATES[q.state]} Frage ${q.n}` : `Frage ${q.n}`)

export interface Crumb { readonly name: string; readonly path: string }

/** Where a question page sits: home › the catalog (or its Bundesland's page) › the question. Paths are relative to the app root. */
export const crumbsOf = (q: Question): ReadonlyArray<Crumb> => [
  { name: 'Einbürgerungstest', path: '' },
  q.state ? { name: STATES[q.state], path: formatRoute({ _tag: 'state', code: q.state }, '') } : { name: 'Fragenkatalog', path: 'katalog' },
  { name: `Frage ${q.n}`, path: formatRoute({ _tag: 'question', id: q.id }, '') },
]
