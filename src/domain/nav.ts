import type { Action } from './app'
import type { Session } from './model'

export type Direction = 'next' | 'prev'

/** What swiping the card does. The same rules as the buttons: practice waits for an answer, the exam never submits. */
export const swipeAction = (s: Session, dir: Direction, now: number): Action | null => {
  if (s.result !== null) return null
  if (dir === 'prev') return s.index > 0 ? { type: 'goto', index: s.index - 1 } : null
  if (s.mode === 'exam') return s.index < s.ids.length - 1 ? { type: 'goto', index: s.index + 1 } : null
  if (s.mode === 'practice' && (s.picks[s.index] ?? null) === null) return null
  return { type: 'next', now }
}

export const SWIPE = {
  /** Touches that start this close to the left edge belong to the system back swipe. */
  edge: 24,
  /** A drag this far (or this share of the screen, whichever is smaller) commits. */
  distance: 96,
  share: 0.25,
  /** Or a quick flick: at least this far, at this speed (px/ms). */
  flick: 30,
  speed: 0.45,
  /** Horizontal must dominate vertical by this factor, otherwise it is a scroll. */
  dominance: 1.2,
} as const

export interface Drag {
  readonly dx: number
  readonly dy: number
  readonly ms: number
  readonly width: number
}

export const classifySwipe = ({ dx, dy, ms, width }: Drag): Direction | null => {
  const ax = Math.abs(dx)
  if (ax < SWIPE.dominance * Math.abs(dy)) return null
  const far = ax >= Math.min(SWIPE.distance, width * SWIPE.share)
  const flick = ax >= SWIPE.flick && ax / Math.max(ms, 1) >= SWIPE.speed
  if (!far && !flick) return null
  return dx > 0 ? 'prev' : 'next'
}

/** One page of a long list. The page is clamped, so a shrinking list (a narrower search) never shows an empty page. */
export const paginate = (total: number, page: number, size: number) => {
  const pages = Math.max(1, Math.ceil(total / size))
  const current = Math.min(Math.max(0, page), pages - 1)
  const start = current * size
  return { page: current, pages, start, end: Math.min(total, start + size) }
}
