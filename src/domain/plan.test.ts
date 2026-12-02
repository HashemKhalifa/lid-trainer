import { afterAll, describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import type { Entry, Progress, Question } from './model'
import { GOAL_MAX, GOAL_MIN, answeredOn, dailyPlan, goalPool, dayOf, daysBetween, formatGermanDay, needsWork, parseDay } from './plan'
import { smartPick } from './rules'

// Local calendar days are the point of this module, so the tests run in a zone with daylight saving.
// Set at load time: the `describe` bodies below build their dates before any hook runs.
const zone = process.env.TZ
process.env.TZ = 'Europe/Berlin'
afterAll(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone })

const q = (id: string): Question => ({ id, n: 1, state: null, q: id, a: ['a', 'b', 'c', 'd'], s: 0, img: [] })
const pool = Array.from({ length: 310 }, (_, i) => q(`q-${i}`))
/** Local wall-clock time in Europe/Berlin. */
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime()
const DAY = 86_400_000
/** Right three times in a row: rests 3 days before it is due again. */
const solid = (t: number): Entry => ({ c: 3, w: 0, st: 3, t })
const each = (n: number, entry: Entry, offset = 0): Progress =>
  Object.fromEntries(Array.from({ length: n }, (_, i) => [`q-${i + offset}`, entry]))

describe('parseDay', () => {
  it('accepts real calendar days only', () => {
    expect(parseDay('2027-01-15')).toEqual({ y: 2027, m: 1, d: 15 })
    expect(parseDay('2028-02-29')).toEqual({ y: 2028, m: 2, d: 29 })
    for (const bad of ['2027-02-29', '2026-13-01', '2026-1-5', '15.01.2027', '', null, undefined]) expect(parseDay(bad)).toBeNull()
  })
})

describe('calendar days', () => {
  it('counts calendar days, not 24-hour blocks, across the spring and autumn clock changes', () => {
    // 29 March 2026 has 23 hours in Berlin, 25 October 2026 has 25.
    expect(daysBetween(dayOf(at(2026, 3, 28, 23, 30)), { y: 2026, m: 3, d: 30 })).toBe(2)
    expect(daysBetween(dayOf(at(2026, 10, 24, 0, 5)), { y: 2026, m: 10, d: 26 })).toBe(2)
    expect(daysBetween(dayOf(at(2026, 3, 29, 0, 0)), { y: 2026, m: 3, d: 28 })).toBe(-1)
  })

  it('a minute before midnight is still the old day, midnight is the new one', () => {
    expect(dayOf(at(2026, 12, 2, 23, 59))).toEqual({ y: 2026, m: 12, d: 2 })
    expect(dayOf(at(2026, 12, 3, 0, 0))).toEqual({ y: 2026, m: 12, d: 3 })
  })

  it('formats the German weekday and month, with the year only when it differs', () => {
    const today = { y: 2026, m: 12, d: 2 }
    expect(formatGermanDay({ y: 2027, m: 1, d: 15 }, today)).toBe('Fr, 15. Januar 2027')
    expect(formatGermanDay({ y: 2026, m: 12, d: 24 }, today)).toBe('Do, 24. Dezember')
    expect(formatGermanDay({ y: 2026, m: 3, d: 1 }, today)).toBe('So, 1. März')
  })
})

describe('needsWork', () => {
  const now = at(2026, 12, 2)
  it('new, missed and once-right questions need work; solid ones only when due', () => {
    expect(needsWork(undefined, now)).toBe(true)
    expect(needsWork({ c: 3, w: 1, st: 0, t: now - 1 }, now)).toBe(true)
    expect(needsWork({ c: 1, w: 0, st: 1, t: now - 1 }, now)).toBe(true)
    expect(needsWork({ c: 2, w: 0, st: 2, t: now - 1 }, now)).toBe(false)
    expect(needsWork(solid(now - DAY), now)).toBe(false)
    // Streak 2 rests a day, streak 3 three days.
    expect(needsWork({ c: 2, w: 0, st: 2, t: now - DAY }, now)).toBe(true)
    expect(needsWork(solid(now - 3 * DAY), now)).toBe(true)
  })
})

describe('dailyPlan', () => {
  const now = at(2026, 12, 2, 9)

  it('is null without a valid date', () => {
    expect(dailyPlan(pool, {}, {}, null, now)).toBeNull()
    expect(dailyPlan(pool, {}, {}, 'morgen', now)).toBeNull()
  })

  it('spreads everything not yet solid over the days before the exam, keeping the last day for a mock exam', () => {
    // 2 Dec → 1 Jan: 30 days left, 29 study days; 310 open questions → ceil(310 / 29) = 11.
    const plan = dailyPlan(pool, {}, {}, '2027-01-01', now)!
    expect(plan).toMatchObject({ daysLeft: 30, phase: 'ahead', toDo: 310, goal: 11, doneToday: 0, remaining: 11 })
  })

  it('counts solid questions out, and due reviews back in', () => {
    const progress = { ...each(200, solid(now - DAY)), ...each(50, solid(now - 4 * DAY), 200) }
    // 110 open (60 new + 50 due) over 9 study days → 13.
    expect(dailyPlan(pool, progress, {}, '2026-12-12', now)).toMatchObject({ toDo: 110, goal: 13 })
  })

  it('clamps the goal to a sensible range', () => {
    expect(dailyPlan(pool, {}, {}, '2027-06-01', now)!.goal).toBe(GOAL_MIN)
    expect(dailyPlan(pool, {}, {}, '2026-12-04', now)!.goal).toBe(GOAL_MAX)
    // Never more than what is left to do.
    expect(dailyPlan(pool, each(305, solid(now - DAY)), {}, '2027-06-01', now)!.goal).toBe(5)
  })

  it('exam tomorrow: today is the only study day', () => {
    expect(dailyPlan(pool, each(280, solid(now - DAY)), {}, '2026-12-03', now)).toMatchObject({ daysLeft: 1, goal: 30 })
  })

  it('counts distinct questions answered today, from local midnight, and keeps the goal steady as they are done', () => {
    const exam = '2026-12-12'
    const before = dailyPlan(pool, {}, {}, exam, now)!
    // Answered right at 00:10 today and twice yesterday (now solid) and once at 23:50 yesterday (not today).
    const progress = {
      ...each(20, { c: 1, w: 0, st: 1, t: at(2026, 12, 2, 0, 10) }),
      ...each(5, { c: 3, w: 0, st: 3, t: at(2026, 12, 2, 8) }, 20),
      ...each(7, { c: 1, w: 0, st: 1, t: at(2026, 12, 1, 23, 50) }, 25),
    }
    const after = dailyPlan(pool, progress, {}, exam, now)!
    expect(after.doneToday).toBe(25)
    expect(after.goal).toBe(before.goal)
    expect(after.remaining).toBe(Math.max(0, before.goal - 25))
  })

  it('a day with a clock change is still one whole day for "today"', () => {
    const late = at(2026, 10, 25, 23, 30)
    const progress = { ...each(3, { c: 1, w: 0, st: 1, t: at(2026, 10, 25, 0, 30) }), ...each(2, { c: 1, w: 0, st: 1, t: at(2026, 10, 24, 23, 59) }, 3) }
    expect(dailyPlan(pool, progress, {}, '2026-11-20', late)!.doneToday).toBe(3)
  })

  it('everything solid: no goal, only reviews', () => {
    const plan = dailyPlan(pool, each(310, solid(now - DAY)), {}, '2026-12-20', now)!
    expect(plan).toMatchObject({ toDo: 0, goal: 0, remaining: 0, phase: 'ahead' })
  })

  it('exam day and after: no goal', () => {
    expect(dailyPlan(pool, {}, {}, '2026-12-02', at(2026, 12, 2, 23, 59))).toMatchObject({ phase: 'today', daysLeft: 0, goal: 0 })
    expect(dailyPlan(pool, {}, {}, '2026-12-02', at(2026, 12, 3, 0, 0))).toMatchObject({ phase: 'past', daysLeft: -1, goal: 0 })
  })
})

describe('the Tagesziel session', () => {
  const small = pool.slice(0, 100)
  const exam = '2026-12-05'
  const now = at(2026, 12, 2, 18)
  // 20 answered an hour ago: 15 right once (due again after 10 minutes), 5 missed (due at once).
  const progress: Progress = {
    ...each(15, { c: 1, w: 0, st: 1, t: now - 3_600_000 }),
    ...each(5, { c: 0, w: 1, st: 0, t: now - 3_600_000 }, 15),
  }

  it('answeredOn is the local calendar day', () => {
    expect(answeredOn(undefined, now)).toBe(false)
    expect(answeredOn({ c: 1, w: 0, st: 1, t: at(2026, 12, 2, 0, 0) }, now)).toBe(true)
    expect(answeredOn({ c: 1, w: 0, st: 1, t: at(2026, 12, 1, 23, 59) }, now)).toBe(false)
    expect(answeredOn({ c: 1, w: 0, st: 1, t: at(2026, 12, 3, 0, 0) }, now)).toBe(false)
  })

  it('draws no question answered today, and answering all of it reaches the goal', () => {
    const before = dailyPlan(small, progress, {}, exam, now)!
    expect(before).toMatchObject({ goal: 50, doneToday: 20, remaining: 30 })
    const ids = Effect.runSync(smartPick(goalPool(small, progress, now), progress, {}, before.remaining, now))
    expect(ids).toHaveLength(30)
    expect(ids.filter(id => answeredOn(progress[id], now))).toEqual([])
    const after: Record<string, Entry> = { ...progress }
    ids.forEach((id, i) => {
      const e = after[id]
      after[id] = { c: (e?.c ?? 0) + 1, w: e?.w ?? 0, st: (e?.st ?? 0) + 1, t: now + 60_000 * (i + 1) }
    })
    expect(dailyPlan(small, after, {}, exam, now + 60_000 * 31)).toMatchObject({ doneToday: 50, remaining: 0 })
  })
})

describe('the goal through one day', () => {
  it('stays the same while reviews fall due during the day', () => {
    // Right twice in a row (rests a day): half answered yesterday morning, half yesterday evening.
    const twice = (t: number): Entry => ({ c: 2, w: 0, st: 2, t })
    const small = pool.slice(0, 100)
    const progress = { ...each(50, twice(at(2026, 12, 1, 7))), ...each(50, twice(at(2026, 12, 1, 20)), 50) }
    const morning = dailyPlan(small, progress, {}, '2026-12-05', at(2026, 12, 2, 8))!
    const evening = dailyPlan(small, progress, {}, '2026-12-05', at(2026, 12, 2, 21))!
    expect(morning.goal).toBe(evening.goal)
    expect(morning.toDo).toBe(100)
  })
})
