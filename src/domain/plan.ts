import type { Entry, Progress, Question } from './model'
import { isDue } from './rules'

/**
 * Exam date and daily goal. Everything here counts LOCAL calendar days (the phone's own days and
 * midnights), never 24-hour blocks: a day with a daylight-saving switch has 23 or 25 hours and still
 * counts as one, and "today" ends at local midnight, not 24 hours after the first answer.
 */

/** A question is solid once answered right at least twice in a row (questionProbability ≈ 0.9 or more; it then rests at least a day). */
export const SOLID_STREAK = 2
/** Daily goal bounds: below 10 a session is hardly worth opening; above 60 nobody keeps it up. */
export const GOAL_MIN = 10
export const GOAL_MAX = 60

export interface Day { readonly y: number; readonly m: number; readonly d: number }

/** `YYYY-MM-DD` as a real calendar day, else null (also for "2026-02-30" and anything not in that shape). */
export const parseDay = (text: string | null | undefined): Day | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text ?? '')
  if (!match) return null
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const probe = new Date(Date.UTC(y, m - 1, d))
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d ? { y, m, d } : null
}

const pad = (n: number) => String(n).padStart(2, '0')
export const formatDay = ({ y, m, d }: Day) => `${y}-${pad(m)}-${pad(d)}`

/** The local calendar day of an instant. */
export const dayOf = (at: number): Day => {
  const t = new Date(at)
  return { y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate() }
}

/** Local midnight at the start of `day` (epoch ms). */
export const startOf = ({ y, m, d }: Day) => new Date(y, m - 1, d).getTime()

/** Whole calendar days from `a` to `b` (negative when `b` is earlier). Counted on UTC dates, so DST cannot skew it. */
export const daysBetween = (a: Day, b: Day) => Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000)

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'] as const

/** "Fr, 15. Januar", with the year when it is not this year's ("Fr, 15. Januar 2027"). */
export const formatGermanDay = (day: Day, today: Day) => {
  const weekday = WEEKDAYS[new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay()]!
  return `${weekday}, ${day.d}. ${MONTHS[day.m - 1]!}${day.y === today.y ? '' : ` ${day.y}`}`
}

/** Not yet solid, or solid but due for review by the spaced-repetition schedule. */
export const needsWork = (entry: Entry | undefined, now: number) =>
  entry === undefined || entry.st < SOLID_STREAK || isDue(entry, now)

/** Whether `entry` was last answered on the local calendar day of `now`. */
export const answeredOn = (entry: Entry | undefined, now: number) => {
  const today = dayOf(now)
  return entry !== undefined && entry.t >= startOf(today) && entry.t < startOf({ ...today, d: today.d + 1 })
}

/**
 * What the Tagesziel session draws from: the pool without the questions answered today. Each question of the
 * session then adds one to `doneToday`, so finishing it reaches the goal. It is always large enough:
 * remaining = goal − doneToday ≤ workload − doneToday, the questions needing work that were not answered today.
 */
export const goalPool = (pool: ReadonlyArray<Question>, progress: Progress, now: number) =>
  pool.filter(q => !answeredOn(progress[q.id], now))

export type PlanPhase = 'ahead' | 'today' | 'past'

export interface DailyPlan {
  readonly exam: Day
  /** Calendar days from today to the exam: 0 on exam day, negative after it. */
  readonly daysLeft: number
  readonly phase: PlanPhase
  /** Questions of the pool that need work today: not solid, or due for review before local midnight (see `needsWork`). */
  readonly toDo: number
  /** Today's goal in questions; 0 when there is nothing left to learn, on exam day and after it. */
  readonly goal: number
  /** Distinct questions answered today (local day), in any mode. */
  readonly doneToday: number
  /** What is left of today's goal. */
  readonly remaining: number
}

/**
 * The plan for today towards the exam on `examDate`.
 *
 * - Workload: the questions that need work today (`needsWork` at the end of the local day, so a review
 *   falling due this evening already counts this morning) together with those answered today. Counting
 *   today's answers in keeps the goal steady through the day: a review answered right leaves "to do"
 *   but is still part of today's share, and reviews coming due later today do not raise it.
 * - Study days: max(1, daysLeft − 1). The last day before the exam is kept for a mock exam.
 * - goal = ceil(workload / study days), clamped to GOAL_MIN…GOAL_MAX and never above the workload.
 *
 * `read` is accepted for symmetry with practice ordering; reading in Lernen does not make a question solid.
 * Returns null without a (valid) exam date.
 */
export const dailyPlan = (
  pool: ReadonlyArray<Question>,
  progress: Progress,
  _read: Readonly<Record<string, number>>,
  examDate: string | null,
  now: number,
): DailyPlan | null => {
  const exam = parseDay(examDate)
  if (exam === null) return null
  const today = dayOf(now)
  const daysLeft = daysBetween(today, exam)
  const phase: PlanPhase = daysLeft > 0 ? 'ahead' : daysLeft === 0 ? 'today' : 'past'
  const until = startOf({ ...today, d: today.d + 1 })
  let toDo = 0
  let doneToday = 0
  let workload = 0
  for (const q of pool) {
    const entry = progress[q.id]
    const open = needsWork(entry, until - 1)
    const answeredToday = answeredOn(entry, now)
    if (open) toDo++
    if (answeredToday) doneToday++
    if (open || answeredToday) workload++
  }
  const learning = phase === 'ahead' && toDo > 0
  const raw = Math.ceil(workload / Math.max(1, daysLeft - 1))
  const goal = learning ? Math.min(workload, Math.max(GOAL_MIN, Math.min(GOAL_MAX, raw))) : 0
  return { exam, daysLeft, phase, toDo, goal, doneToday, remaining: Math.max(0, goal - doneToday) }
}
