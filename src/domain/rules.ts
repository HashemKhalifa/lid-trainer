import { Effect, Random } from 'effect'
import type { Entry, Progress, Question, StateCode } from './model'

export const EXAM = { general: 30, state: 3, minutes: 60, passLiD: 15, passCitizenship: 17 } as const
export const PRACTICE_SIZE = 20
export const MASTERED_STREAK = 3

export type Status = 'new' | 'weak' | 'learning' | 'mastered'
export type Verdict = 'fail' | 'lid' | 'citizenship'

export const statusOf = (entry: Entry | undefined): Status =>
  entry === undefined ? 'new'
    : entry.st === 0 ? 'weak'
    : entry.st >= MASTERED_STREAK ? 'mastered'
    : 'learning'

export const verdict = (score: number): Verdict =>
  score >= EXAM.passCitizenship ? 'citizenship' : score >= EXAM.passLiD ? 'lid' : 'fail'

/** The questions that can appear for someone living in `state`: all general ones plus that state's ten. */
export const poolFor = (questions: ReadonlyArray<Question>, state: StateCode | null) =>
  questions.filter(q => q.state === null || q.state === state)

/** Read-through order: unread questions by official number, general before state. Once all are read, start over. */
export const learnQueue = (pool: ReadonlyArray<Question>, read: Readonly<Record<string, number>>) => {
  const ordered = [...pool].sort((a, b) => Number(a.state !== null) - Number(b.state !== null) || a.n - b.n)
  const unread = ordered.filter(q => !(q.id in read))
  if (unread.length) return unread.map(q => q.id)
  return ordered.sort((a, b) => (read[a.id] ?? 0) - (read[b.id] ?? 0)).map(q => q.id)
}

const draw = (questions: ReadonlyArray<Question>, n: number) =>
  Random.shuffle(questions).pipe(Effect.map(all => all.slice(0, n).map(q => q.id)))

export const composeExam = (questions: ReadonlyArray<Question>, state: StateCode) =>
  Effect.gen(function* () {
    const general = yield* draw(questions.filter(q => q.state === null), EXAM.general)
    const local = yield* draw(questions.filter(q => q.state === state), EXAM.state)
    return [...general, ...local]
  })

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

/**
 * How long a question rests after it was last answered, by current correct streak: a miss (0) is due
 * again at once, then 10 minutes (same session), 1, 3, 7, 16 and 35 days, roughly doubling like
 * Leitner boxes. Streaks past 6 keep the 35-day interval.
 */
export const INTERVALS = [0, 10 * MINUTE, DAY, 3 * DAY, 7 * DAY, 16 * DAY, 35 * DAY] as const

const intervalOf = (entry: Entry) => INTERVALS[Math.min(entry.st, INTERVALS.length - 1)]!

export const dueAt = (entry: Entry) => entry.t + intervalOf(entry)
export const isDue = (entry: Entry, now: number) => now >= dueAt(entry)

/**
 * Sort key for practice, smaller first. Groups:
 * 0. missed last time (oldest miss first);
 * 1. due reviews, most overdue *relative to their interval* first, so a 10-minute card 20 minutes late
 *    outranks a 35-day card a day late;
 * 2. never answered, those already read in Lernen before unread ones;
 * 3. not yet due, the one falling due soonest first (only reached when everything else is used up).
 */
const practiceKey = (q: Question, progress: Progress, read: Readonly<Record<string, number>>, now: number) => {
  const entry = progress[q.id]
  if (entry === undefined) return [2, q.id in read ? 0 : 1] as const
  if (entry.st === 0) return [0, entry.t] as const
  if (isDue(entry, now)) return [1, -(now - dueAt(entry)) / intervalOf(entry)] as const
  return [3, dueAt(entry)] as const
}

/** The whole pool in practice priority. Shuffled before a stable sort, so ties break randomly. */
const practiceOrder = (
  pool: ReadonlyArray<Question>,
  progress: Progress,
  read: Readonly<Record<string, number>>,
  now: number,
) =>
  Random.shuffle(pool).pipe(Effect.map(shuffled =>
    shuffled
      .map(q => ({ q, k: practiceKey(q, progress, read, now) }))
      .sort((x, y) => x.k[0] - y.k[0] || x.k[1] - y.k[1])
      .map(x => x.q)))

/**
 * Spaced repetition for Üben: picks the `n` questions that need practice most (see `practiceKey`), then
 * shuffles them so a session does not open with a block of misses. `now` is passed in: no hidden clock.
 */
export const smartPick = (
  pool: ReadonlyArray<Question>,
  progress: Progress,
  read: Readonly<Record<string, number>>,
  n: number,
  now: number,
) =>
  Effect.gen(function* () {
    const chosen = (yield* practiceOrder(pool, progress, read, now)).slice(0, n)
    return yield* draw(chosen, n)
  })

/**
 * Practise the ten questions of one Bundesland. All of them are always included, so here the order is
 * what is smart: practice priority, missed ones first, not shuffled.
 */
export const statePractice = (
  questions: ReadonlyArray<Question>,
  state: StateCode | null,
  progress: Progress,
  read: Readonly<Record<string, number>>,
  now: number,
) =>
  state === null
    ? Effect.succeed<ReadonlyArray<string>>([])
    : practiceOrder(questions.filter(q => q.state === state), progress, read, now).pipe(
      Effect.map((ordered): ReadonlyArray<string> => ordered.map(q => q.id)))

/** Catalog filter: a learning status, bookmarked, or everything. */
export type CatalogFilter = Status | 'marked' | 'all'

export const matchesFilter = (
  id: string,
  filter: CatalogFilter,
  progress: Progress,
  marked: Readonly<Record<string, number>>,
) =>
  filter === 'all' ? true
    : filter === 'marked' ? id in marked
    : statusOf(progress[id]) === filter
