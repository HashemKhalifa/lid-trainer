import { describe, expect, it } from '@effect/vitest'
import { type Action, initialState, update } from './app'
import type { AppState, Question } from './model'
import { statusOf } from './rules'

const q = (id: string, s: 0 | 1 | 2 | 3 = 0): Question =>
  ({ id, n: 1, state: null, q: id, a: ['a', 'b', 'c', 'd'], s, img: [] })
const byId = new Map(['q1', 'q2', 'q3'].map(id => [id, q(id)]))
const run = (actions: ReadonlyArray<Action>, from: AppState = initialState) => actions.reduce(update(byId), from)
const MIN = 60_000

describe('practice session', () => {
  it('records each answer immediately and locks the card once answered', () => {
    const s = run([
      { type: 'start', mode: 'practice', ids: ['q1', 'q2'], now: 0 },
      { type: 'choose', choice: 2, now: 1 },
      { type: 'choose', choice: 0, now: 2 },
    ])
    expect(s.session?.picks).toEqual([2, null])
    expect(statusOf(s.progress['q1'])).toBe('weak')
    expect(s.progress['q1']?.c).toBe(0)
  })

  it('ends with a score after the last card', () => {
    const s = run([
      { type: 'start', mode: 'practice', ids: ['q1', 'q2'], now: 0 },
      { type: 'choose', choice: 0, now: 1 },
      { type: 'goto', index: 1 },
      { type: 'choose', choice: 3, now: 2 },
      { type: 'finish', now: 3 },
    ])
    expect(s.session?.result).toEqual({ score: 1, total: 2 })
    expect(s.exams).toEqual([])
  })

  it('marks a question mastered after three correct answers in a row', () => {
    const once = (now: number): ReadonlyArray<Action> => [
      { type: 'start', mode: 'practice', ids: ['q1'], now },
      { type: 'choose', choice: 0, now },
      { type: 'leave' },
    ]
    expect(statusOf(run([...once(1), ...once(2)]).progress['q1'])).toBe('learning')
    expect(statusOf(run([...once(1), ...once(2), ...once(3)]).progress['q1'])).toBe('mastered')
  })
})

describe('exam session', () => {
  const exam: Action = { type: 'start', mode: 'exam', ids: ['q1', 'q2', 'q3'], now: 0 }

  it('lets you change answers, advances after each pick, and records nothing until submit', () => {
    const s = run([exam, { type: 'choose', choice: 1, now: 1 }, { type: 'goto', index: 0 }, { type: 'choose', choice: 0, now: 2 }])
    expect(s.session?.picks).toEqual([0, null, null])
    expect(s.session?.index).toBe(1)
    expect(s.progress).toEqual({})
  })

  it('on submit scores unanswered as wrong, records answered progress, and saves the attempt', () => {
    const s = run([exam, { type: 'choose', choice: 0, now: 1 }, { type: 'finish', now: 5 }])
    expect(s.session?.result).toEqual({ score: 1, total: 3 })
    expect(statusOf(s.progress['q1'])).toBe('learning')
    expect(s.progress['q2']).toBeUndefined()
    expect(s.exams).toEqual([{ date: 5, score: 1, total: 3, state: 'BY' }])
  })

  it('records the Bundesland the exam was drawn for, even if the chosen one changed meanwhile', () => {
    const he: Question = { ...q('HE-01'), state: 'HE' }
    const withState = update(new Map([...byId, [he.id, he]]))
    const s = [
      { type: 'start', mode: 'exam', ids: ['q1', 'HE-01', 'q2'], now: 0 },
      { type: 'setState', state: 'BY' },
      { type: 'finish', now: 5 },
    ].reduce((st: AppState, a) => withState(st, a as Action), { ...initialState, state: 'HE' })
    expect(s.exams[0]?.state).toBe('HE')
  })

  it('submits itself when the 60 minutes run out, and not before', () => {
    const running = run([exam, { type: 'tick', now: 60 * MIN - 1 }])
    expect(running.session?.result).toBeNull()
    const over = run([{ type: 'tick', now: 60 * MIN }], running)
    expect(over.session?.result).toEqual({ score: 0, total: 3 })
  })

  it('ignores answers after the exam was submitted', () => {
    const s = run([exam, { type: 'finish', now: 1 }, { type: 'choose', choice: 0, now: 2 }])
    expect(s.session?.picks).toEqual([null, null, null])
  })
})

describe('leave', () => {
  it('drops the session but keeps progress', () => {
    const s = run([{ type: 'start', mode: 'practice', ids: ['q1'], now: 0 }, { type: 'choose', choice: 0, now: 1 }, { type: 'leave' }])
    expect(s.session).toBeNull()
    expect(s.progress['q1']?.c).toBe(1)
  })
})

describe('learn session (read-through with answers shown)', () => {
  it('marks each card read when you move past it, without touching quiz progress', () => {
    const s = run([
      { type: 'start', mode: 'learn', ids: ['q1', 'q2', 'q3'], now: 0 },
      { type: 'next', now: 7 },
      { type: 'next', now: 8 },
    ])
    expect(Object.keys(s.read)).toEqual(['q1', 'q2'])
    expect(s.session?.index).toBe(2)
    expect(s.progress).toEqual({})
  })

  it('finishes after the last card and counts it as read', () => {
    const s = run([{ type: 'start', mode: 'learn', ids: ['q1'], now: 0 }, { type: 'next', now: 1 }])
    expect(Object.keys(s.read)).toEqual(['q1'])
    expect(s.session?.result).toEqual({ score: 1, total: 1 })
  })
})

describe('exam deadline (phone asleep, timers suspended)', () => {
  const exam: Action = { type: 'start', mode: 'exam', ids: ['q1', 'q2', 'q3'], now: 0 }

  it('an answer given after the 60 minutes does not count; the exam is submitted at the deadline', () => {
    const s = run([exam, { type: 'choose', choice: 0, now: 60 * MIN + 5 }])
    expect(s.session?.picks).toEqual([null, null, null])
    expect(s.session?.result).toEqual({ score: 0, total: 3 })
    expect(s.exams[0]?.date).toBe(60 * MIN)
  })

  it('a late submit is dated at the deadline, not when the phone woke up', () => {
    const s = run([exam, { type: 'finish', now: 24 * 60 * MIN }])
    expect(s.exams[0]?.date).toBe(60 * MIN)
  })
})

describe('exam progress', () => {
  it('only answered questions change progress; skipped ones keep their mastery', () => {
    const mastered = { q2: { c: 3, w: 0, st: 3, t: 1 } }
    const s = run([
      { type: 'start', mode: 'exam', ids: ['q1', 'q2', 'q3'], now: 0 },
      { type: 'choose', choice: 1, now: 1 },
      { type: 'finish', now: 2 },
    ], { ...initialState, progress: mastered })
    expect(statusOf(s.progress['q1'])).toBe('weak')
    expect(statusOf(s.progress['q2'])).toBe('mastered')
    expect(s.progress['q3']).toBeUndefined()
    expect(s.session?.result).toEqual({ score: 0, total: 3 })
  })
})

describe('restore from backup', () => {
  it('replaces all progress with the backup and drops any running session', () => {
    const backup = { ...initialState, state: 'BE' as const, read: { q1: 5 }, progress: { q2: { c: 3, w: 0, st: 3, t: 9 } } }
    const s = run([{ type: 'start', mode: 'practice', ids: ['q1'], now: 0 }, { type: 'restore', state: backup }])
    expect(s).toEqual({ ...backup, session: null })
  })
})

describe('bookmarks', () => {
  it('starts with nothing marked', () => {
    expect(initialState.marked).toEqual({})
  })

  it('toggleMark marks a question with the time, and a second toggle removes it', () => {
    const once = run([{ type: 'toggleMark', id: 'q2', now: 42 }])
    expect(once.marked).toEqual({ q2: 42 })
    const twice = run([{ type: 'toggleMark', id: 'q2', now: 50 }], once)
    expect(twice.marked).toEqual({})
  })

  it('works during a session without touching it, even after the session ended', () => {
    const s = run([
      { type: 'start', mode: 'practice', ids: ['q1'], now: 0 },
      { type: 'choose', choice: 0, now: 1 },
      { type: 'finish', now: 2 },
      { type: 'toggleMark', id: 'q1', now: 3 },
    ])
    expect(s.marked).toEqual({ q1: 3 })
    expect(s.session?.result).toEqual({ score: 1, total: 1 })
  })

  it('a restored backup brings its own bookmarks', () => {
    const backup = { ...initialState, marked: { q3: 7 } }
    const s = run([{ type: 'toggleMark', id: 'q1', now: 1 }, { type: 'restore', state: backup }])
    expect(s.marked).toEqual({ q3: 7 })
  })
})

describe('exam history', () => {
  it('keeps the latest 50 exams, newest first', () => {
    const exam = (now: number): ReadonlyArray<Action> => [
      { type: 'start', mode: 'exam', ids: ['q1'], now },
      { type: 'finish', now: now + 1 },
    ]
    const s = run(Array.from({ length: 55 }, (_, i) => exam(i * 10)).flat())
    expect(s.exams).toHaveLength(50)
    expect(s.exams[0]?.date).toBe(541)
  })
})

describe('exam date', () => {
  it('sets, changes and clears a real calendar day, and keeps it through a session', () => {
    const set = run([{ type: 'setExamDate', date: '2027-01-15' }])
    expect(set.examDate).toBe('2027-01-15')
    const kept = run([{ type: 'start', mode: 'practice', ids: ['q1'], now: 0 }, { type: 'leave' }], set)
    expect(kept.examDate).toBe('2027-01-15')
    expect(run([{ type: 'setExamDate', date: '2027-02-01' }], set).examDate).toBe('2027-02-01')
    expect(run([{ type: 'setExamDate', date: null }], set).examDate).toBeNull()
  })

  it('an invalid or empty value clears it; the same value changes nothing', () => {
    const set = run([{ type: 'setExamDate', date: '2027-01-15' }])
    expect(run([{ type: 'setExamDate', date: '' }], set).examDate).toBeNull()
    expect(run([{ type: 'setExamDate', date: '2027-02-30' }], set).examDate).toBeNull()
    expect(run([{ type: 'setExamDate', date: '2027-01-15' }], set)).toBe(set)
  })
})
