import { describe, expect, it } from 'vitest'
import type { Session } from './model'
import { classifySwipe, paginate, swipeAction } from './nav'

const session = (over: Partial<Session> = {}): Session => ({
  mode: 'learn', ids: ['a', 'b', 'c'], index: 1, picks: [null, null, null], deadline: null, result: null, ...over,
})
const NOW = 1_000

describe('swipeAction: what a horizontal swipe on the card does', () => {
  it('learn: next marks the card read and moves on, back goes to the previous card', () => {
    expect(swipeAction(session(), 'next', NOW)).toEqual({ type: 'next', now: NOW })
    expect(swipeAction(session(), 'prev', NOW)).toEqual({ type: 'goto', index: 0 })
  })

  it('there is nothing before the first card', () => {
    expect(swipeAction(session({ index: 0 }), 'prev', NOW)).toBeNull()
  })

  it('practice: you cannot swipe past a question you have not answered', () => {
    expect(swipeAction(session({ mode: 'practice' }), 'next', NOW)).toBeNull()
    expect(swipeAction(session({ mode: 'practice', picks: [0, 2, null] }), 'next', NOW)).toEqual({ type: 'next', now: NOW })
    expect(swipeAction(session({ mode: 'practice' }), 'prev', NOW)).toEqual({ type: 'goto', index: 0 })
  })

  it('exam: swiping moves freely between questions but never submits', () => {
    const exam = session({ mode: 'exam', deadline: NOW + 60_000 })
    expect(swipeAction(exam, 'next', NOW)).toEqual({ type: 'goto', index: 2 })
    expect(swipeAction({ ...exam, index: 2 }, 'next', NOW)).toBeNull()
    expect(swipeAction(exam, 'prev', NOW)).toEqual({ type: 'goto', index: 0 })
  })

  it('a finished session does not swipe', () => {
    expect(swipeAction(session({ result: { score: 3, total: 3 } }), 'next', NOW)).toBeNull()
  })
})

describe('classifySwipe: turning a finished drag into an intent', () => {
  const W = 430
  const drag = (dx: number, dy = 0, ms = 300) => classifySwipe({ dx, dy, ms, width: W })

  it('a long enough horizontal drag is next (to the left) or prev (to the right)', () => {
    expect(drag(-120)).toBe('next')
    expect(drag(120)).toBe('prev')
  })

  it('a short slow drag springs back', () => {
    expect(drag(-40, 0, 600)).toBeNull()
  })

  it('a short fast flick still counts', () => {
    expect(drag(-45, 0, 80)).toBe('next')
  })

  it('a mostly vertical drag is a scroll, not a swipe', () => {
    expect(drag(-120, 140)).toBeNull()
  })

  it('a tap is nothing', () => {
    expect(drag(0, 0, 50)).toBeNull()
    expect(drag(4, 3, 50)).toBeNull()
  })
})

describe('paginate: the catalog in pages', () => {
  it('splits a list into pages of the given size', () => {
    expect(paginate(310, 0, 50)).toEqual({ page: 0, pages: 7, start: 0, end: 50 })
    expect(paginate(310, 6, 50)).toEqual({ page: 6, pages: 7, start: 300, end: 310 })
  })

  it('clamps a page past either end', () => {
    expect(paginate(310, 9, 50).page).toBe(6)
    expect(paginate(310, -1, 50).page).toBe(0)
  })

  it('an empty list is one empty page', () => {
    expect(paginate(0, 3, 50)).toEqual({ page: 0, pages: 1, start: 0, end: 0 })
  })
})
