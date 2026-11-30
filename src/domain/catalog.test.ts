import { readFileSync } from 'node:fs'
import { Effect } from 'effect'
import { describe, expect, it } from '@effect/vitest'
import { decodeCatalog, decodeTranslations } from './catalog'
import { STATES } from './model'

const read = (file: string) => JSON.parse(readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8'))
const raw = () => read('questions.json')

describe('official catalogue', () => {
  it.effect('has 300 general questions and 10 per Bundesland', () =>
    Effect.gen(function* () {
      const { questions } = yield* decodeCatalog(raw())
      expect(questions).toHaveLength(460)
      expect(questions.filter(q => q.state === null)).toHaveLength(300)
      for (const code of Object.keys(STATES)) {
        expect(questions.filter(q => q.state === code)).toHaveLength(10)
      }
      expect(new Set(questions.map(q => q.id)).size).toBe(460)
    }))

  it.effect('every image a question references exists on disk', () =>
    Effect.gen(function* () {
      const { questions } = yield* decodeCatalog(raw())
      for (const src of questions.flatMap(q => q.img)) {
        expect(() => readFileSync(new URL(`../../public/${src}`, import.meta.url))).not.toThrow()
      }
    }))

  it.effect('rejects a question whose solution is not one of four answers', () =>
    Effect.gen(function* () {
      const bad = { version: 'x', questions: [{ id: 'g', n: 1, state: null, q: '?', a: ['a', 'b', 'c', 'd'], s: 4, img: [] }] }
      const result = yield* Effect.exit(decodeCatalog(bad))
      expect(result._tag).toBe('Failure')
    }))

  it.effect('every question has an English translation with four answers', () =>
    Effect.gen(function* () {
      const { questions } = yield* decodeCatalog(raw())
      const en = yield* decodeTranslations(read('en.json'))
      expect(questions.filter(q => !en[q.id])).toEqual([])
      expect(Object.keys(en)).toHaveLength(questions.length)
    }))
})
