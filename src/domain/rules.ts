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

const RANK: Record<Status, number> = { weak: 0, new: 1, learning: 2, mastered: 3 }

/**
 * Missed questions first, then untested ones (those already read in Lernen before unread ones),
 * then the ones answered longest ago. Ties break randomly.
 */
export const smartPick = (
  pool: ReadonlyArray<Question>,
  progress: Progress,
  read: Readonly<Record<string, number>>,
  n: number,
) =>
  Effect.gen(function* () {
    const shuffled = yield* Random.shuffle(pool)
    const key = (q: Question) => {
      const entry = progress[q.id]
      return [RANK[statusOf(entry)], entry === undefined && !(q.id in read) ? 1 : 0, entry?.t ?? 0] as const
    }
    const chosen = shuffled
      .map(q => ({ q, k: key(q) }))
      .sort((x, y) => x.k[0] - y.k[0] || x.k[1] - y.k[1] || x.k[2] - y.k[2])
      .slice(0, n)
      .map(x => x.q)
    return yield* draw(chosen, n)
  })
