import type { AppState, Choice, Mode, Progress, Question, Session, StateCode } from './model'
import { parseDay } from './plan'
import { EXAM } from './rules'

export type Action =
  | { readonly type: 'setState'; readonly state: StateCode | null }
  | { readonly type: 'start'; readonly mode: Mode; readonly ids: ReadonlyArray<string>; readonly now: number }
  | { readonly type: 'choose'; readonly choice: Choice; readonly now: number }
  | { readonly type: 'goto'; readonly index: number }
  | { readonly type: 'next'; readonly now: number }
  | { readonly type: 'finish'; readonly now: number }
  | { readonly type: 'tick'; readonly now: number }
  | { readonly type: 'leave' }
  | { readonly type: 'restore'; readonly state: AppState }
  | { readonly type: 'toggleMark'; readonly id: string; readonly now: number }
  | { readonly type: 'setExamDate'; readonly date: string | null }

export const initialState: AppState = { state: 'BY', progress: {}, exams: [], read: {}, marked: {}, session: null, examDate: null }

/** Enough for the Verlauf page's trend; older attempts say little about readiness today. */
export const MAX_EXAM_HISTORY = 50

const record = (progress: Progress, id: string, correct: boolean, now: number): Progress => {
  const e = progress[id] ?? { c: 0, w: 0, st: 0, t: 0 }
  return {
    ...progress,
    [id]: correct ? { c: e.c + 1, w: e.w, st: e.st + 1, t: now } : { c: e.c, w: e.w + 1, st: 0, t: now },
  }
}

export const update = (byId: ReadonlyMap<string, Question>) => {
  const isCorrect = (id: string, pick: Choice | null) => pick !== null && byId.get(id)?.s === pick

  const finish = (state: AppState, s: Session, at: number): AppState => {
    // An exam that ran out while the phone slept ends at its deadline, not when the app woke up.
    const now = s.deadline === null ? at : Math.min(at, s.deadline)
    const score = s.mode === 'learn'
      ? s.ids.filter(id => id in state.read).length
      : s.ids.filter((id, i) => isCorrect(id, s.picks[i] ?? null)).length
    const result = { score, total: s.ids.length }
    if (s.mode !== 'exam') return { ...state, session: { ...s, result } }
    // Skipped questions count as wrong for the score but say nothing about what you know.
    const progress = s.ids.reduce((p, id, i) => {
      const pick = s.picks[i] ?? null
      return pick === null ? p : record(p, id, isCorrect(id, pick), now)
    }, state.progress)
    // The Bundesland the exam was drawn for (its state questions), not today's choice, which may have changed since.
    const drawnFor = s.ids.map(id => byId.get(id)?.state).find(x => x != null) ?? state.state
    const exams = [{ date: now, ...result, state: drawnFor }, ...state.exams].slice(0, MAX_EXAM_HISTORY)
    return { ...state, progress, exams, session: { ...s, result } }
  }

  return (state: AppState, action: Action): AppState => {
    if (action.type === 'setState') return { ...state, state: action.state }
    if (action.type === 'leave') return { ...state, session: null }
    if (action.type === 'restore') return { ...action.state, session: null }
    // Only a real calendar day is kept; anything else (an empty date field) clears it.
    if (action.type === 'setExamDate') {
      const examDate = parseDay(action.date) === null ? null : action.date
      return examDate === state.examDate ? state : { ...state, examDate }
    }
    // Bookmarks are independent of any session, so they work on a result screen or in the catalog too.
    if (action.type === 'toggleMark') {
      const { [action.id]: was, ...rest } = state.marked
      return { ...state, marked: was === undefined ? { ...state.marked, [action.id]: action.now } : rest }
    }
    if (action.type === 'start') {
      if (action.ids.length === 0) return state
      const deadline = action.mode === 'exam' ? action.now + EXAM.minutes * 60_000 : null
      return {
        ...state,
        session: { mode: action.mode, ids: action.ids, index: 0, picks: action.ids.map(() => null), deadline, result: null },
      }
    }

    const s = state.session
    if (s === null || s.result !== null) return state
    // Timers do not run while iOS suspends the app, so every timed action enforces the deadline itself.
    if (s.deadline !== null && 'now' in action && action.now >= s.deadline) return finish(state, s, s.deadline)

    switch (action.type) {
      case 'goto':
        return action.index >= 0 && action.index < s.ids.length ? { ...state, session: { ...s, index: action.index } } : state
      case 'next': {
        const id = s.ids[s.index]
        const last = s.index >= s.ids.length - 1
        const read = s.mode === 'learn' && id !== undefined ? { ...state.read, [id]: action.now } : state.read
        const moved = { ...state, read }
        if (last) return s.mode === 'exam' ? state : finish(moved, s, action.now)
        return { ...moved, session: { ...s, index: s.index + 1 } }
      }
      case 'finish':
        return finish(state, s, action.now)
      case 'tick':
        return s.deadline !== null && action.now >= s.deadline ? finish(state, s, action.now) : state
      case 'choose': {
        const id = s.ids[s.index]
        if (id === undefined || s.mode === 'learn') return state
        const picks = s.picks.with(s.index, action.choice)
        if (s.mode === 'exam') {
          return { ...state, session: { ...s, picks, index: Math.min(s.index + 1, s.ids.length - 1) } }
        }
        if (s.picks[s.index] !== null) return state
        return { ...state, progress: record(state.progress, id, isCorrect(id, action.choice), action.now), session: { ...s, picks } }
      }
    }
  }
}
