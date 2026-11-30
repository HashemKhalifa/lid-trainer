import { Effect, Random } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import type { Progress, Question, StateCode } from './model'
import { composeExam, learnQueue, smartPick, statusOf, verdict } from './rules'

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

describe('smartPick', () => {
  const progress: Progress = {
    'general-0': { c: 0, w: 1, st: 0, t: 5 },
    'general-1': { c: 0, w: 2, st: 0, t: 9 },
    'general-2': { c: 3, w: 0, st: 3, t: 1 },
    'general-3': { c: 1, w: 0, st: 1, t: 2 },
  }

  it.effect('takes missed questions first, then unseen, never mastered while others remain', () =>
    Effect.gen(function* () {
      const pool = general.slice(0, 6)
      const ids = yield* smartPick(pool, progress, {}, 4)
      expect(new Set(ids)).toEqual(new Set(['general-0', 'general-1', 'general-4', 'general-5']))
    }).pipe(Random.withSeed('pick')))

  it.effect('among untested questions, ones already read in Lernen come before unread ones', () =>
    Effect.gen(function* () {
      const read = { 'general-10': 1, 'general-11': 2, 'general-12': 3 }
      const ids = yield* smartPick(general.slice(0, 50), {}, read, 3)
      expect(new Set(ids)).toEqual(new Set(['general-10', 'general-11', 'general-12']))
    }).pipe(Random.withSeed('read-first')))

  it.effect('only uses the pool it is given and never repeats', () =>
    Effect.gen(function* () {
      const ids = yield* smartPick(general.slice(0, 5), {}, {}, 20)
      expect(ids).toHaveLength(5)
      expect(new Set(ids).size).toBe(5)
    }).pipe(Random.withSeed('small')))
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
