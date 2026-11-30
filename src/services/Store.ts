import { Context, Data, Effect, Layer, Schema } from 'effect'
import { initialState } from '../domain/app'
import { AppState } from '../domain/model'

const KEY = 'lid.v2'
const BACKUP_APP = 'lid-trainer'

/** Synchronous key-value storage: window.localStorage, or a Map in tests. */
export interface SyncStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

interface KeyValue {
  readonly get: (key: string) => Effect.Effect<string | null, unknown>
  readonly set: (key: string, value: string) => Effect.Effect<void, unknown>
}

export class Store extends Context.Service<Store, {
  readonly load: Effect.Effect<AppState>
  readonly save: (state: AppState) => Effect.Effect<void>
}>()('Store') {}

const decode = Schema.decodeUnknownEffect(AppState)
const encode = Schema.encodeSync(Schema.fromJsonString(AppState))

/** Fields added in later versions are filled from defaults, so older saved progress keeps decoding. */
const decodeWithDefaults = (json: unknown) =>
  typeof json === 'object' && json !== null && !Array.isArray(json)
    ? decode({ ...initialState, ...json })
    : Effect.fail(new Error('not an object'))

const parse = (raw: string) => Effect.try(() => JSON.parse(raw) as unknown)

const syncKeyValue = (storage: SyncStorage): KeyValue => ({
  get: key => Effect.try(() => storage.getItem(key)),
  set: (key, value) => Effect.try(() => storage.setItem(key, value)),
})

/**
 * Saved progress is untrusted input. Anything undecodable starts fresh rather than crashing, and the raw
 * data is copied to a backup key first so the next save cannot destroy it.
 */
const storeFrom = (kv: KeyValue, fallback: (key: string) => Effect.Effect<string | null, unknown> = () => Effect.succeed(null)) => {
  const fromRaw = (raw: string) =>
    parse(raw).pipe(
      Effect.flatMap(decodeWithDefaults),
      Effect.tapError(() => kv.set(`${KEY}.backup`, raw).pipe(Effect.ignore)),
    )
  const readRaw = kv.get(KEY).pipe(
    Effect.flatMap(raw => raw !== null ? Effect.succeed(raw) : fallback(KEY).pipe(
      // Migrate once from the older storage; the database copy wins from then on.
      Effect.tap(old => (old === null ? Effect.void : kv.set(KEY, old))),
    )),
  )
  return Store.of({
    load: readRaw.pipe(
      Effect.flatMap(raw => (raw === null ? Effect.succeed(initialState) : fromRaw(raw))),
      Effect.orElseSucceed(() => initialState),
    ),
    save: state => kv.set(KEY, encode(state)).pipe(Effect.ignore),
  })
}

export const storageLayer = (storage: SyncStorage) => Layer.succeed(Store, storeFrom(syncKeyValue(storage)))

// --- IndexedDB: the on-device database.

const promised = <A>(request: IDBRequest<A>) =>
  new Promise<A>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const openDatabase = (name: string) =>
  Effect.tryPromise(() => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('kv')
    return promised(request)
  })

const indexedDbKeyValue = (db: IDBDatabase): KeyValue => ({
  get: key =>
    Effect.tryPromise(() => promised(db.transaction('kv').objectStore('kv').get(key))).pipe(
      Effect.map(value => (typeof value === 'string' ? value : null)),
    ),
  // Resolve only when the transaction is committed, so a save is durable once it reports success.
  set: (key, value) =>
    Effect.tryPromise(() => new Promise<void>((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite')
      tx.objectStore('kv').put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })),
})

/**
 * Progress lives in IndexedDB on the device. Data saved by the older localStorage version moves over on
 * first load. If IndexedDB cannot open (very old browser, private mode quirks), localStorage is used instead.
 */
export const deviceLayer = (options: { readonly dbName?: string; readonly legacy: SyncStorage }) =>
  Layer.effect(Store, openDatabase(options.dbName ?? 'lid').pipe(
    Effect.map(db => storeFrom(indexedDbKeyValue(db), syncKeyValue(options.legacy).get)),
    Effect.orElseSucceed(() => storeFrom(syncKeyValue(options.legacy))),
  ))

// --- Backup file: progress exported to a file the user keeps (e.g. in iCloud Drive).

export class BackupError extends Data.TaggedError('BackupError') {}

export const exportBackup = (state: AppState) =>
  JSON.stringify({ app: BACKUP_APP, version: 1, exportedAt: new Date().toISOString(), state: JSON.parse(encode(state)) }, null, 1)

export const importBackup = (text: string) =>
  parse(text).pipe(
    Effect.flatMap(json => {
      const file = json as { app?: unknown; state?: unknown } | null
      return file !== null && typeof file === 'object' && file.app === BACKUP_APP
        ? decodeWithDefaults(file.state)
        : Effect.fail(new Error('not a LiD backup'))
    }),
    Effect.mapError(() => new BackupError()),
  )
