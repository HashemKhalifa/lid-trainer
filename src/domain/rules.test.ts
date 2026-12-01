import { Effect, Random } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import type { Progress, Question, StateCode } from './model'
import { type CatalogFilter, composeExam, dueAt, isDue, learnQueue, matchesFilter, smartPick, statePractice, statusOf, verdict } from './rules'

const q = (id: string, state: StateCode | null = null): Question =>
  ({ id, n: 1, state, q: id, a: ['a', 'b', 'c', 'd'], s: 0, img: [] })

const general = Array.from({ length: 300 }, (_, i) => q(`general-${i}`))
const berlin = Array.from({ length: 10 }, (_, i) => q(`BE-${i}`, 'BE'))
const bayern = Array.from({ length: 10 }, (_, i) => q(`BY-${i}`, 'BY'))
const catalog = [...general, ...berlin, ...bayern]

describe('verdict', () => {
  it('fails below 15, passes LiD from 15, qualifies for citizenship from 17', () => {
    expect(verdict(14)).toBe('fail')
    expect(verdict(15)).toBe('lid')
    expect(verdict(16)).toBe('lid')
    expect(verdict(17)).toBe('citizenship')
    expect(verdict(33)).toBe('citizenship')
  })
})

describe('composeExam', () => {
  it.effect('draws 30 distinct general and 3 distinct questions of the chosen state', () =>
    Effect.gen(function* () {
      const ids = yield* composeExam(catalog, 'BE')
      expect(ids).toHaveLength(33)
      expect(new Set(ids).size).toBe(33)
      expect(ids.filter(id => id.startsWith('general-'))).toHaveLength(30)
      expect(ids.filter(id => id.startsWith('BE-'))).toHaveLength(3)
    }).pipe(Random.withSeed('exam')))

  it.effect('varies between draws', () =>
    Effect.gen(function* () {
      const a = yield* composeExam(catalog, 'BE')
      const b = yield* composeExam(catalog, 'BE')
      expect(a).not.toEqual(b)
    }).pipe(Random.withSeed('vary')))
})

describe('statusOf', () => {
  it('is new when never answered, weak after a miss, mastered after three correct in a row', () => {
    expect(statusOf(undefined)).toBe('new')
    expect(statusOf({ c: 0, w: 1, st: 0, t: 1 })).toBe('weak')
    expect(statusOf({ c: 2, w: 1, st: 2, t: 1 })).toBe('learning')
    expect(statusOf({ c: 3, w: 1, st: 3, t: 1 })).toBe('mastered')
  })
})

const MIN = 60_000
const DAY = 24 * 60 * MIN

describe('dueAt / isDue', () => {
  const at = (st: number) => ({ c: st, w: 0, st, t: 1000 })

  it('spaces reviews out with the streak: now, 10 min, 1, 3, 7, 16, then 35 days', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(st => dueAt(at(st)) - 1000)).toEqual([0, 10 * MIN, DAY, 3 * DAY, 7 * DAY, 16 * DAY, 35 * DAY])
    expect(dueAt(at(12))).toBe(1000 + 35 * DAY)
  })

  it('is due from its due time on', () => {
    expect(isDue(at(1), 1000 + 10 * MIN - 1)).toBe(false)
    expect(isDue(at(1), 1000 + 10 * MIN)).toBe(true)
    expect(isDue(at(0), 1000)).toBe(true)
  })
})

describe('smartPick (spaced repetition)', () => {
  const progress: Progress = {
    'general-0': { c: 0, w: 1, st: 0, t: 5 },
    'general-1': { c: 0, w: 2, st: 0, t: 9 },
    'general-2': { c: 3, w: 0, st: 3, t: 1 },
    'general-3': { c: 1, w: 0, st: 1, t: 2 },
  }

  it.effect('takes missed questions first, then unseen, and leaves not-yet-due ones for last', () =>
    Effect.gen(function* () {
      const ids = yield* smartPick(general.slice(0, 6), progress, {}, 4, 10)
      expect(new Set(ids)).toEqual(new Set(['general-0', 'general-1', 'general-4', 'general-5']))
    }).pipe(Random.withSeed('pick')))

  it.effect('a due review comes before unseen questions; one not yet due does not', () =>
    Effect.gen(function* () {
      // Two days later: the 10-minute card is due, the mastered one (3 days) is not.
      const ids = yield* smartPick(general.slice(0, 6), progress, {}, 3, 2 * DAY)
      expect(new Set(ids)).toEqual(new Set(['general-0', 'general-1', 'general-3']))
    }).pipe(Random.withSeed('due')))

  it.effect('among due reviews, the most overdue relative to its interval comes first', () =>
    Effect.gen(function* () {
      const now = 100 * DAY
      const due: Progress = {
        'general-0': { c: 2, w: 0, st: 2, t: now - 2 * DAY }, // 1 day interval, 1 day late: 100 %
        'general-1': { c: 5, w: 0, st: 5, t: now - 20 * DAY }, // 16 days, 4 late: 25 %
        'general-2': { c: 4, w: 0, st: 4, t: now - 10.5 * DAY }, // 7 days, 3.5 late: 50 %
      }
      const pool = general.slice(0, 3)
      expect(yield* smartPick(pool, due, {}, 1, now)).toEqual(['general-0'])
      expect(new Set(yield* smartPick(pool, due, {}, 2, now))).toEqual(new Set(['general-0', 'general-2']))
    }).pipe(Random.withSeed('overdue')))

  it.effect('when nothing else is left, takes the reviews that fall due soonest', () =>
    Effect.gen(function* () {
      const early: Progress = {
        'general-0': { c: 3, w: 0, st: 3, t: 0 }, // due at 3 days
        'general-1': { c: 1, w: 0, st: 1, t: 0 }, // due at 10 min
        'general-2': { c: 2, w: 0, st: 2, t: 0 }, // due at 1 day
      }
      const ids = yield* smartPick(general.slice(0, 4), early, {}, 2, 1)
      expect(new Set(ids)).toEqual(new Set(['general-3', 'general-1']))
    }).pipe(Random.withSeed('soonest')))

  it.effect('among untested questions, ones already read in Lernen come before unread ones', () =>
    Effect.gen(function* () {
      const read = { 'general-10': 1, 'general-11': 2, 'general-12': 3 }
      const ids = yield* smartPick(general.slice(0, 50), {}, read, 3, 10)
      expect(new Set(ids)).toEqual(new Set(['general-10', 'general-11', 'general-12']))
    }).pipe(Random.withSeed('read-first')))

  it.effect('only uses the pool it is given and never repeats', () =>
    Effect.gen(function* () {
      const ids = yield* smartPick(general.slice(0, 5), {}, {}, 20, 10)
      expect(ids).toHaveLength(5)
      expect(new Set(ids).size).toBe(5)
    }).pipe(Random.withSeed('small')))
})

describe('statePractice', () => {
  it.effect('practises all ten questions of the chosen state, the missed ones first', () =>
    Effect.gen(function* () {
      const progress: Progress = { 'BE-7': { c: 0, w: 1, st: 0, t: 5 }, 'general-0': { c: 0, w: 1, st: 0, t: 5 } }
      const ids = yield* statePractice(catalog, 'BE', progress, {}, 10)
      expect(ids).toHaveLength(10)
      expect(new Set(ids)).toEqual(new Set(berlin.map(x => x.id)))
      expect(ids[0]).toBe('BE-7')
    }).pipe(Random.withSeed('state')))

  it.effect('is empty without a chosen state', () =>
    Effect.gen(function* () {
      expect(yield* statePractice(catalog, null, {}, {}, 10)).toEqual([])
    }))
})

describe('matchesFilter', () => {
  const progress: Progress = { 'general-0': { c: 0, w: 1, st: 0, t: 5 } }
  const marked = { 'general-1': 3 }

  it('filters by status, by bookmark, or not at all', () => {
    const pick = (filter: CatalogFilter) =>
      general.slice(0, 3).filter(x => matchesFilter(x.id, filter, progress, marked)).map(x => x.id)
    expect(pick('all')).toEqual(['general-0', 'general-1', 'general-2'])
    expect(pick('weak')).toEqual(['general-0'])
    expect(pick('new')).toEqual(['general-1', 'general-2'])
    expect(pick('marked')).toEqual(['general-1'])
  })
})

describe('learnQueue', () => {
  const numbered = [3, 1, 2].map(n => ({ ...q(`general-${n}`), n }))
  const state = { ...q('BY-1', 'BY'), n: 1 }

  it('lists unread questions in official order, general before state', () => {
    expect(learnQueue([state, ...numbered], { 'general-1': 1 })).toEqual(['general-2', 'general-3', 'BY-1'])
  })

  it('once everything is read, a second pass continues with the cards read longest ago', () => {
    const all = { 'general-1': 30, 'general-2': 10, 'general-3': 20 }
    expect(learnQueue(numbered, all)).toEqual(['general-2', 'general-3', 'general-1'])
  })
})
