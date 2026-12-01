import type { Entry, ExamRecord, Progress, Question, StateCode } from './model'
import { EXAM } from './rules'

/** Four choices, one right: the score of someone who has never seen the question. */
export const GUESS = 0.25
/** Even a well-known question can be misread or mis-tapped on exam day. */
const CEILING = 0.99
/** A question you got wrong last time is not trusted above a coin flip until you get it right again. */
const AFTER_MISS = 0.5

/**
 * Chance of answering one question correctly on exam day.
 *
 * 1. History: the posterior mean of a Beta(0.5, 1.5) prior updated with c correct and w wrong answers,
 *    (c + 0.5) / (c + w + 2). The prior has mean 0.25 (guessing) and the weight of two answers, so one
 *    lucky hit does not count as knowing it.
 * 2. Recency: each correct answer in the current streak halves the remaining doubt, 1 − (1 − p)·0.5^st,
 *    because what you answered right three times in a row is very likely still there; mastered (st ≥ 3)
 *    lands above 0.95.
 * 3. A miss last time (st = 0) caps it at 0.5; nothing ever drops below guessing or reaches certainty.
 */
export const questionProbability = (entry: Entry | undefined): number => {
  if (entry === undefined) return GUESS
  const history = (entry.c + 0.5) / (entry.c + entry.w + 2)
  const p = 1 - (1 - history) * 0.5 ** entry.st
  const capped = Math.min(p, entry.st === 0 ? AFTER_MISS : CEILING)
  return Math.max(GUESS, capped)
}

/**
 * Probability of each exam score 0..33, from the average chance on a general and on a state question.
 *
 * The exam draws 30 of the general pool and 3 of the state's 10 at random, so each drawn question is
 * right with the pool's average probability. Treating the 33 as independent Bernoulli trials (two
 * binomials convolved, by dynamic programming) ignores the slight variance reduction of drawing without
 * replacement: a conservative, cheap approximation (33 × 34 steps).
 */
export const scoreDistribution = (pGeneral: number, pState: number): ReadonlyArray<number> => {
  const trials = [...Array<number>(EXAM.general).fill(pGeneral), ...Array<number>(EXAM.state).fill(pState)]
  let dist = [1]
  for (const p of trials) {
    const next = Array<number>(dist.length + 1).fill(0)
    dist.forEach((d, k) => {
      next[k]! += d * (1 - p)
      next[k + 1]! += d * p
    })
    dist = next
  }
  return dist
}

const average = (xs: ReadonlyArray<number>, fallback: number) =>
  xs.length === 0 ? fallback : xs.reduce((a, b) => a + b, 0) / xs.length

const atLeast = (dist: ReadonlyArray<number>, score: number) => dist.slice(score).reduce((a, b) => a + b, 0)

export interface Readiness {
  /** Average chance on a general / a state question. */
  readonly general: number
  readonly state: number
  /** Expected score out of 33. */
  readonly expected: number
  /** Chance of at least 15 (Leben in Deutschland passed) and at least 17 (enough for citizenship). */
  readonly pLiD: number
  readonly pCitizenship: number
  readonly distribution: ReadonlyArray<number>
}

/**
 * How ready you are for the real exam with today's progress. `questions` may be the whole catalogue;
 * only the general questions and those of `state` count. Without a chosen state the 3 state questions
 * are assumed guessed, since we cannot know which ten they come from.
 */
export const readiness = (questions: ReadonlyArray<Question>, progress: Progress, state: StateCode | null): Readiness => {
  const chance = (q: Question) => questionProbability(progress[q.id])
  const general = average(questions.filter(q => q.state === null).map(chance), GUESS)
  const local = state === null ? GUESS : average(questions.filter(q => q.state === state).map(chance), GUESS)
  const distribution = scoreDistribution(general, local)
  return {
    general,
    state: local,
    expected: EXAM.general * general + EXAM.state * local,
    pLiD: atLeast(distribution, EXAM.passLiD),
    pCitizenship: atLeast(distribution, EXAM.passCitizenship),
    distribution,
  }
}

export interface ExamTrend {
  /** The last scores, oldest first, ready to draw left to right. */
  readonly scores: ReadonlyArray<number>
  readonly best: number | null
  /** Average of the latest three (or fewer) exams. */
  readonly recentAverage: number | null
}

/** `exams` as stored: newest first. */
export const examTrend = (exams: ReadonlyArray<ExamRecord>, last = 10): ExamTrend => {
  if (exams.length === 0) return { scores: [], best: null, recentAverage: null }
  const scores = exams.map(e => e.score)
  return {
    scores: scores.slice(0, last).reverse(),
    best: Math.max(...scores),
    recentAverage: average(scores.slice(0, 3), 0),
  }
}
