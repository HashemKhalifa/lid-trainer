import { Context, Effect, Layer, Schema } from 'effect'
import { initialState } from '../domain/app'
import { AppState } from '../domain/model'

const KEY = 'lid.v2'

export interface KeyValue {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export class Store extends Context.Service<Store, {
  readonly load: Effect.Effect<AppState>
  readonly save: (state: AppState) => Effect.Effect<void>
}>()('Store') {}

const decode = Schema.decodeUnknownEffect(AppState)
const encode = Schema.encodeSync(Schema.fromJsonString(AppState))

/**
 * Saved progress is untrusted input. Fields added in later versions are filled from defaults, so old
 * progress survives schema growth. Anything still undecodable starts fresh rather than crashing, and the
 * raw data is copied to a backup key first so the next save cannot destroy it.
 */
export const storageLayer = (storage: KeyValue) => {
  const fromRaw = (raw: string) =>
    Effect.try(() => JSON.parse(raw) as unknown).pipe(
      Effect.flatMap(json => decode(typeof json === 'object' && json !== null ? { ...initialState, ...json } : json)),
      Effect.tapError(() => Effect.try(() => storage.setItem(`${KEY}.backup`, raw)).pipe(Effect.ignore)),
    )
  return Layer.succeed(Store, {
    load: Effect.try(() => storage.getItem(KEY)).pipe(
      Effect.flatMap(raw => (raw === null ? Effect.succeed(initialState) : fromRaw(raw))),
      Effect.orElseSucceed(() => initialState),
    ),
    save: state => Effect.try(() => storage.setItem(KEY, encode(state))).pipe(Effect.ignore),
  })
}
