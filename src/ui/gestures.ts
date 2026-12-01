import { type Direction, SWIPE, classifySwipe } from '../domain/nav'

export interface SwipeHost {
  /**
   * What follows the finger, if anything is on screen: the question card in a session, or the catalog's
   * list (where a swipe turns the page). It needs `touch-action: pan-y` so the browser leaves sideways drags to us.
   */
  readonly surface: () => HTMLElement | null
  /** Whether it can move this way. If not (first/last card or page), it only stretches a little and springs back. */
  readonly canMove: (dir: Direction) => boolean
  readonly onSwipe: (dir: Direction) => void
}

/** Pixels the finger travels before we decide between a swipe and a scroll (WebKit decides on the first move). */
const SLOP = 8
const OUT_MS = 170
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const settle = (el: HTMLElement, transform: string, ms: number, ease: string) =>
  new Promise<void>(resolve => {
    if (reducedMotion()) { el.style.transform = transform; return resolve() }
    el.style.transition = `transform ${ms}ms ${ease}`
    el.style.transform = transform
    setTimeout(resolve, ms)
  })

const reset = (el: HTMLElement) => {
  el.style.transition = ''
  el.style.transform = ''
  el.style.willChange = ''
}

/** Past the end the card stretches less the further you pull, like UIScrollView. */
const rubber = (d: number, width: number) => (1 - 1 / ((Math.abs(d) * 0.55) / width + 1)) * width * Math.sign(d)

/**
 * Left/right swipes on the question card move between questions (on the catalog list, between pages);
 * vertical drags stay native scrolling.
 * Going back (closing a view) is left to the system: iOS edge swipe, Android back, the browser's back button.
 * Mouse input is left alone, because desktop has keys and buttons. Returns whether a click ends a swipe.
 */
export const installSwipes = (host: SwipeHost): (() => boolean) => {
  let drag: {
    id: number; x: number; y: number; t: number
    el: HTMLElement; locked: 'x' | 'y' | null; dx: number; dy: number
  } | null = null
  let busy = false
  let suppressUntil = 0

  document.addEventListener('pointerdown', e => {
    if (busy || drag || e.pointerType === 'mouse' || !e.isPrimary) return
    // The left edge belongs to the system back swipe.
    if (e.clientX <= SWIPE.edge) return
    const target = e.target as HTMLElement
    const el = host.surface()
    if (!el || !el.contains(target) || target.closest('input, select')) return
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, el, locked: null, dx: 0, dy: 0 }
  })

  document.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return
    drag.dx = e.clientX - drag.x
    drag.dy = e.clientY - drag.y
    if (drag.locked === null) {
      if (Math.abs(drag.dx) < SLOP && Math.abs(drag.dy) < SLOP) return
      drag.locked = Math.abs(drag.dx) > SWIPE.dominance * Math.abs(drag.dy) ? 'x' : 'y'
      if (drag.locked === 'y') { drag = null; return }
      drag.el.style.willChange = 'transform'
    }
    const free = host.canMove(drag.dx < 0 ? 'next' : 'prev')
    drag.el.style.transform = `translate3d(${free ? drag.dx : rubber(drag.dx, innerWidth)}px,0,0)`
  })

  // iOS may otherwise turn a sideways drag into a page scroll despite touch-action (WebKit bug 232545).
  document.addEventListener('touchmove', e => { if (drag?.locked === 'x') e.preventDefault() }, { passive: false })

  const end = (e: PointerEvent, cancelled: boolean) => {
    if (!drag || e.pointerId !== drag.id) return
    const d = drag
    drag = null
    if (d.locked !== 'x') return
    suppressUntil = performance.now() + 350
    const el = d.el
    const width = innerWidth
    const swipe = cancelled ? null : classifySwipe({ dx: d.dx, dy: d.dy, ms: e.timeStamp - d.t, width })
    if (swipe === null || !host.canMove(swipe)) {
      void settle(el, 'translate3d(0,0,0)', 240, 'cubic-bezier(.2,.9,.3,1.15)').then(() => reset(el))
      return
    }
    busy = true
    void settle(el, `translate3d(${swipe === 'next' ? -width : width}px,0,0)`, OUT_MS, 'cubic-bezier(.2,.7,.3,1)').then(() => {
      host.onSwipe(swipe)
      reset(el)
      busy = false
    })
  }
  document.addEventListener('pointerup', e => end(e, false))
  document.addEventListener('pointercancel', e => end(e, true))

  return () => performance.now() < suppressUntil
}
