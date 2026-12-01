import { describe, expect, it } from 'vitest'
import type { Progress, Question, StateCode } from './model'
import { jumpTarget, searchCatalog } from './search'

const q = (n: number, state: StateCode | null, text: string, answer = 'Antwort'): Question => ({
  id: state ? `${state}-${String(n).padStart(2, '0')}` : `general-${String(n).padStart(3, '0')}`,
  n, state, q: text, a: [answer, 'b', 'c', 'd'], s: 0, img: [],
})

const pool = [
  q(1, null, 'Was ist das Grundgesetz?'),
  q(3, null, 'Wie viele Bundesländer gibt es?', '16'),
  q(21, null, 'Wer wählt den Bundestag?'),
  q(121, null, 'Was geschah 1921?'),
  q(3, 'BY', 'Welches Wappen gehört zu Bayern?'),
]
const ids = (list: ReadonlyArray<Question>) => list.map(x => x.id)
const search = (query: string, filter: Parameters<typeof searchCatalog>[2] = 'all', progress: Progress = {}, marked = {}) =>
  ids(searchCatalog(pool, query, filter, progress, marked))

describe('jumpTarget: a typed question number', () => {
  it('reads general numbers, with or without "Nr."', () => {
    expect(jumpTarget('21')).toBe('general-021')
    expect(jumpTarget(' 21 ')).toBe('general-021')
    expect(jumpTarget('Nr. 21')).toBe('general-021')
    expect(jumpTarget('nr21')).toBe('general-021')
  })

  it('reads state numbers as "by 3", "BY-3", "by3" or "BY 03"', () => {
    for (const s of ['by 3', 'BY-3', 'by3', 'BY 03', 'by-3']) expect(jumpTarget(s), s).toBe('BY-03')
  })

  it('is null for words and impossible numbers', () => {
    for (const s of ['', 'Wappen', '0', '1000', 'xx 3', 'by 0', '21 Fragen', '1.5']) expect(jumpTarget(s), s).toBeNull()
  })
})

describe('searchCatalog', () => {
  it('without a query lists the pool in order, by filter', () => {
    expect(search('')).toEqual(ids(pool))
    expect(search('', 'marked', {}, { 'general-021': 1 })).toEqual(['general-021'])
    expect(search('', 'weak', { 'general-003': { c: 0, w: 1, st: 0, t: 1 } })).toEqual(['general-003'])
  })

  it('finds words in the question and its right answer, case-insensitively', () => {
    expect(search('wappen')).toEqual(['BY-03'])
    expect(search('16')).toEqual(['general-003'])
  })

  it('shows a typed number first, then other matches', () => {
    expect(search('21')).toEqual(['general-021', 'general-121'])
    // "3" is Nr. 3 first; BY 3 shares the number and still shows.
    expect(search('3')).toEqual(['general-003', 'BY-03'])
    expect(search('by 3')).toEqual(['BY-03'])
  })

  it('a typed number shows even when the filter would hide it: it was asked for by name', () => {
    expect(search('21', 'marked')).toEqual(['general-021'])
  })

  it('a number outside the pool shows nothing extra', () => {
    expect(search('be 3')).toEqual([])
  })
})
