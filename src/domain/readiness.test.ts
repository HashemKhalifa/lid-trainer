import { describe, expect, it } from '@effect/vitest'
import type { Entry, ExamRecord, Progress, Question, StateCode } from './model'
import { examTrend, questionProbability, readiness, scoreDistribution } from './readiness'

const q = (id: string, state: StateCode | null = null): Question =>
  ({ id, n: 1, state, q: id, a: ['a', 'b', 'c', 'd'], s: 0, img: [] })

const general = Array.from({ length: 300 }, (_, i) => q(`general-${i}`))
const bayern = Array.from({ length: 10 }, (_, i) => q(`BY-${i}`, 'BY'))
const berlin = Array.from({ length: 10 }, (_, i) => q(`BE-${i}`, 'BE'))
const catalog = [...general, ...bayern, ...berlin]

const all = (entry: Entry, ids: ReadonlyArray<Question>): Progress => Object.fromEntries(ids.map(x => [x.id, entry]))
const mastered: Entry = { c: 3, w: 0, st: 3, t: 1 }

describe('questionProbability', () => {
  it('is the guessing chance for a question never answered', () => {
    expect(questionProbability(undefined)).toBe(0.25)
  })

  it('stays low after a miss and never drops below guessing', () => {
    expect(questionProbability({ c: 0, w: 1, st: 0, t: 1 })).toBe(0.25)
    expect(questionProbability({ c: 5, w: 1, st: 0, t: 1 })).toBeLessThanOrEqual(0.5)
  })

  it('rises with the current streak and is high once mastered, but never certain', () => {
    const p1 = questionProbability({ c: 1, w: 0, st: 1, t: 1 })
    const p2 = questionProbability({ c: 2, w: 0, st: 2, t: 1 })
    const p3 = questionProbability(mastered)
    expect(p1).toBeLessThan(p2)
    expect(p2).toBeLessThan(p3)
    expect(p3).toBeGreaterThan(0.9)
    expect(questionProbability({ c: 50, w: 0, st: 50, t: 1 })).toBeLessThan(1)
  })
})

describe('scoreDistribution', () => {
  it('is certain when every probability is 0 or 1', () => {
    const d = scoreDistribution(1, 0)
    expect(d).toHaveLength(34)
    expect(d[30]).toBe(1)
  })

  it('a fair coin on all 33 questions passes 17 exactly half the time', () => {
    const d = scoreDistribution(0.5, 0.5)
    expect(d.slice(17).reduce((a, b) => a + b, 0)).toBeCloseTo(0.5, 12)
    expect(d.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
  })
})

describe('readiness', () => {
  it('with nothing answered expects the guessing score and almost never 17', () => {
    const r = readiness(catalog, {}, 'BY')
    expect(r.expected).toBeCloseTo(8.25, 10)
    expect(r.pCitizenship).toBeLessThan(0.001)
    expect(r.pLiD).toBeLessThan(0.01)
  })

  it('with everything mastered expects nearly full marks and a near-certain pass', () => {
    const r = readiness(catalog, all(mastered, [...general, ...bayern]), 'BY')
    expect(r.expected).toBeGreaterThan(31)
    expect(r.pCitizenship).toBeGreaterThan(0.9999)
  })

  it('only counts the chosen state; another state mastered does not help', () => {
    const generalOnly = readiness(catalog, all(mastered, general), 'BY')
    const plusBerlin = readiness(catalog, all(mastered, [...general, ...berlin]), 'BY')
    const plusBayern = readiness(catalog, all(mastered, [...general, ...bayern]), 'BY')
    expect(plusBerlin.expected).toBe(generalOnly.expected)
    expect(plusBayern.expected).toBeGreaterThan(generalOnly.expected)
  })

  it('half the general pool mastered gives a score in between', () => {
    const r = readiness(catalog, all(mastered, general.slice(0, 150)), 'BY')
    expect(r.expected).toBeGreaterThan(15)
    expect(r.expected).toBeLessThan(25)
    expect(r.pLiD).toBeGreaterThan(r.pCitizenship)
  })

  it('without a chosen state assumes guessing on the 3 state questions', () => {
    const r = readiness(catalog, all(mastered, general), null)
    expect(r.state).toBe(0.25)
  })

  it('is cheap enough for every render', () => {
    const progress = all({ c: 2, w: 1, st: 2, t: 1 }, catalog)
    const start = performance.now()
    for (let i = 0; i < 100; i++) readiness(catalog, progress, 'BY')
    expect((performance.now() - start) / 100).toBeLessThan(5)
  })
})

describe('examTrend', () => {
  const exam = (date: number, score: number): ExamRecord => ({ date, score, total: 33, state: 'BY' })

  it('is empty with no exams', () => {
    expect(examTrend([])).toEqual({ scores: [], best: null, recentAverage: null })
  })

  it('lists the last scores oldest first, the best ever, and the average of the latest three', () => {
    // Exams are stored newest first.
    const exams = [exam(5, 30), exam(4, 20), exam(3, 25), exam(2, 33), exam(1, 10)]
    expect(examTrend(exams, 4)).toEqual({ scores: [33, 25, 20, 30], best: 33, recentAverage: 25 })
  })

  it('averages fewer than three when that is all there is', () => {
    expect(examTrend([exam(2, 20), exam(1, 15)]).recentAverage).toBe(17.5)
  })
})
