import { Effect } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { initialState } from '../domain/app'
import type { AppState } from '../domain/model'
import { Store, exportBackup, importBackup, storageLayer } from './Store'

const memory = (seed?: string) => {
  const data = new Map<string, string>(seed === undefined ? [] : [['lid.v2', seed]])
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) }
}

const sample: AppState = {
  ...initialState,
  state: 'BE',
  progress: { 'general-001': { c: 2, w: 1, st: 2, t: 10 } },
  exams: [{ date: 1, score: 20, total: 33, state: 'BE' }],
  marked: { 'BE-03': 7 },
}

type Storage = ReturnType<typeof memory>
const withStore = <A>(storage: Storage, f: (store: typeof Store.Service) => Effect.Effect<A>) =>
  Effect.gen(function* () { return yield* f(yield* Store) }).pipe(Effect.provide(storageLayer(storage)))

describe('Store', () => {
  it.effect('saves and loads the same state', () =>
    Effect.gen(function* () {
      const storage = memory()
      yield* withStore(storage, store => store.save(sample))
      expect(yield* withStore(storage, store => store.load)).toEqual(sample)
    }))

  it.effect('starts fresh when nothing is saved', () =>
    Effect.gen(function* () {
      expect(yield* withStore(memory(), store => store.load)).toEqual(initialState)
    }))

  it.effect('starts fresh instead of crashing on corrupt or foreign data, keeping the raw data as a backup', () =>
    Effect.gen(function* () {
      for (const seed of ['{not json', '{"state":"XX","progress":5}']) {
        const storage = memory(seed)
        expect(yield* withStore(storage, store => store.load)).toEqual(initialState)
        expect(storage.getItem('lid.v2.backup')).toBe(seed)
      }
    }))

  it.effect('a full storage quota does not break the app', () =>
    Effect.gen(function* () {
      const full: Storage = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError') } }
      yield* withStore(full, store => store.save(sample))
    }))
})

describe('Store after a schema change', () => {
  it.effect('progress saved by an older version is not destroyed by the next save', () =>
    Effect.gen(function* () {
      // Shape written before the `read` field existed: real progress, valid JSON, no longer decodes.
      const old = JSON.stringify({ state: 'BY', progress: { 'general-001': { c: 5, w: 0, st: 5, t: 1 } }, exams: [], session: null })
      const storage = memory(old)
      const loaded = yield* withStore(storage, store => store.load)
      expect(loaded.progress['general-001']?.c).toBe(5)
      yield* withStore(storage, store => store.save(loaded))
      const kept = [...['lid.v2', 'lid.v2.backup']].map(k => storage.getItem(k)).some(v => v?.includes('"c":5'))
      expect(kept).toBe(true)
    }))
})

describe('bookmarks in storage', () => {
  it.effect('data saved before bookmarks existed loads with none marked', () =>
    Effect.gen(function* () {
      const old = JSON.stringify({
        state: 'BE', progress: { 'general-001': { c: 1, w: 0, st: 1, t: 1 } }, exams: [], read: { 'general-002': 3 }, session: null,
      })
      const loaded = yield* withStore(memory(old), store => store.load)
      expect(loaded.marked).toEqual({})
      expect(loaded.read).toEqual({ 'general-002': 3 })
      expect(loaded.progress['general-001']?.c).toBe(1)
    }))

  it.effect('saving and loading keeps them', () =>
    Effect.gen(function* () {
      const storage = memory()
      yield* withStore(storage, store => store.save(sample))
      expect((yield* withStore(storage, store => store.load)).marked).toEqual({ 'BE-03': 7 })
    }))

  it.effect('a backup file round-trips them', () =>
    Effect.gen(function* () {
      expect(yield* importBackup(exportBackup(sample))).toEqual(sample)
    }))

  it.effect('an old backup file without them still imports', () =>
    Effect.gen(function* () {
      const file = JSON.stringify({ app: 'lid-trainer', version: 1, state: { state: 'BY', progress: {}, exams: [], read: {}, session: null } })
      expect((yield* importBackup(file)).marked).toEqual({})
    }))
})
