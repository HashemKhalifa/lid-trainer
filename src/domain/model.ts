import { Schema } from 'effect'

export const STATES = {
  BW: 'Baden-Württemberg', BY: 'Bayern', BE: 'Berlin', BB: 'Brandenburg', HB: 'Bremen',
  HH: 'Hamburg', HE: 'Hessen', MV: 'Mecklenburg-Vorpommern', NI: 'Niedersachsen',
  NW: 'Nordrhein-Westfalen', RP: 'Rheinland-Pfalz', SL: 'Saarland', SN: 'Sachsen',
  ST: 'Sachsen-Anhalt', SH: 'Schleswig-Holstein', TH: 'Thüringen',
} as const

export const StateCode = Schema.Literals(['BW', 'BY', 'BE', 'BB', 'HB', 'HH', 'HE', 'MV', 'NI', 'NW', 'RP', 'SL', 'SN', 'ST', 'SH', 'TH'])
export type StateCode = typeof StateCode.Type

export const Choice = Schema.Literals([0, 1, 2, 3])
export type Choice = typeof Choice.Type

export const Question = Schema.Struct({
  id: Schema.String,
  n: Schema.Int,
  state: Schema.NullOr(StateCode),
  q: Schema.String,
  a: Schema.Tuple([Schema.String, Schema.String, Schema.String, Schema.String]),
  s: Choice,
  img: Schema.Array(Schema.String),
})
export type Question = typeof Question.Type

/** English study aid for one question: our own translation, not part of the official catalogue. */
export const Translation = Schema.Struct({
  q: Schema.String,
  a: Schema.Tuple([Schema.String, Schema.String, Schema.String, Schema.String]),
})
export type Translation = typeof Translation.Type
export const Translations = Schema.Record(Schema.String, Translation)
export type Translations = typeof Translations.Type

/** Our own short explanation of a question's answer (data/explain.json), in German and English. */
export const Explanation = Schema.Struct({ topic: Schema.String, de: Schema.String, en: Schema.String })
export type Explanation = typeof Explanation.Type
export const Explanations = Schema.Record(Schema.String, Explanation)
export type Explanations = typeof Explanations.Type

export const Catalog = Schema.Struct({ version: Schema.String, questions: Schema.Array(Question) })
export type Catalog = typeof Catalog.Type

/** c = times correct, w = times wrong, st = current correct streak, t = last answered (epoch ms). */
export const Entry = Schema.Struct({ c: Schema.Int, w: Schema.Int, st: Schema.Int, t: Schema.Finite })
export type Entry = typeof Entry.Type

export const Progress = Schema.Record(Schema.String, Entry)
export type Progress = typeof Progress.Type

export const Mode = Schema.Literals(['learn', 'practice', 'exam'])
export type Mode = typeof Mode.Type

export const Result = Schema.Struct({ score: Schema.Int, total: Schema.Int })
export type Result = typeof Result.Type

export const Session = Schema.Struct({
  mode: Mode,
  ids: Schema.Array(Schema.String),
  index: Schema.Int,
  picks: Schema.Array(Schema.NullOr(Choice)),
  /** Exam only: epoch ms when the exam submits itself. */
  deadline: Schema.NullOr(Schema.Finite),
  result: Schema.NullOr(Result),
})
export type Session = typeof Session.Type

export const ExamRecord = Schema.Struct({
  date: Schema.Finite,
  score: Schema.Int,
  total: Schema.Int,
  state: Schema.NullOr(StateCode),
})
export type ExamRecord = typeof ExamRecord.Type

export const AppState = Schema.Struct({
  state: Schema.NullOr(StateCode),
  progress: Progress,
  exams: Schema.Array(ExamRecord),
  /** Questions read in learn mode, with when they were read (epoch ms). */
  read: Schema.Record(Schema.String, Schema.Finite),
  /** Bookmarked questions ("Merken"), with when they were marked (epoch ms). */
  marked: Schema.Record(Schema.String, Schema.Finite),
  session: Schema.NullOr(Session),
  /** The day of the real exam, a local calendar day `YYYY-MM-DD`; null when not entered. See domain/plan.ts. */
  examDate: Schema.NullOr(Schema.String),
})
export type AppState = typeof AppState.Type
