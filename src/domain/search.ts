import type { Progress, Question } from './model'
import { idOfSlug } from './route'
import { type CatalogFilter, matchesFilter } from './rules'

/**
 * The question a search names by number: "21" or "Nr. 21" for a general one, "by 3", "BY-3" or "by3" for
 * a state one (the same ids as /frage/21 and /frage/by-3). Null when the text is not just a number.
 */
export const jumpTarget = (query: string): string | null => {
  const text = query.trim().toLowerCase().replace(/^nr\.?\s*/, '')
  const local = /^([a-z]{2})[\s-]*(\d{1,2})$/.exec(text)
  return idOfSlug(local ? `${local[1]}-${local[2]}` : text)
}

/**
 * The catalog list for a search. A question typed by number comes first, whatever the filter says (it was
 * asked for by name); after it, everything in the filter whose number, question or right answer matches.
 */
export const searchCatalog = (
  pool: ReadonlyArray<Question>,
  query: string,
  filter: CatalogFilter,
  progress: Progress,
  marked: Readonly<Record<string, number>>,
): ReadonlyArray<Question> => {
  const needle = query.trim().toLowerCase()
  const jump = jumpTarget(query)
  const first = jump === null ? [] : pool.filter(q => q.id === jump)
  const rest = pool.filter(q =>
    q.id !== jump && matchesFilter(q.id, filter, progress, marked) &&
    (!needle || String(q.n) === needle || `${q.q} ${q.a[q.s]}`.toLowerCase().includes(needle)))
  return [...first, ...rest]
}
