import 'fake-indexeddb/auto'
import { Effect } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { initialState } from '../domain/app'
import type { AppState } from '../domain/model'
import { Store, deviceLayer, exportBackup, importBackup } from './Store'

const sample: AppState = {
  ...initialState,
  progress: { 'general-001': { c: 4, w: 1, st: 3, t: 99 } },
  read: { 'general-001': 50 },
  exams: [{ date: 7, score: 25, total: 33, state: 'BY' }],
}

const memory = (entries: Record<string, string> = {}) => {
  const data = new Map(Object.entries(entries))
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
}

let n = 0
const freshDb = () => `lid-test-${++n}`
const withDevice = <A>(db: string, legacy: ReturnType<typeof memory>, f: (s: typeof Store.Service) => Effect.Effect<A>) =>
  Effect.gen(function* () { return yield* f(yield* Store) }).pipe(Effect.provide(deviceLayer({ dbName: db, legacy })))

describe('on-device database (IndexedDB)', () => {
  it.effect('progress survives an app restart', () =>
    Effect.gen(function* () {
      const db = freshDb()
      yield* withDevice(db, memory(), s => s.save(sample))
      expect(yield* withDevice(db, memory(), s => s.load)).toEqual(sample)
    }))

  it.effect('moves progress saved by the older localStorage version into the database', () =>
    Effect.gen(function* () {
      const db = freshDb()
      const legacy = memory({ 'lid.v2': JSON.stringify(sample) })
      expect(yield* withDevice(db, legacy, s => s.load)).toEqual(sample)
      expect(yield* withDevice(db, memory(), s => s.load)).toEqual(sample)
    }))

  it.effect('never lets old localStorage data overwrite newer database progress', () =>
    Effect.gen(function* () {
      const db = freshDb()
      yield* withDevice(db, memory(), s => s.save(sample))
      const stale = memory({ 'lid.v2': JSON.stringify(initialState) })
      expect(yield* withDevice(db, stale, s => s.load)).toEqual(sample)
    }))
})

describe('backup file', () => {
  it.effect('restores exactly what was exported', () =>
    Effect.gen(function* () {
      expect(yield* importBackup(exportBackup(sample))).toEqual(sample)
    }))

  it.effect('rejects a file that is not a LiD backup', () =>
    Effect.gen(function* () {
      for (const text of ['hello', '{"progress":"nope"}', '[]']) {
        const result = yield* Effect.exit(importBackup(text))
        expect(result._tag).toBe('Failure')
      }
    }))
})
