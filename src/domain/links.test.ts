import { describe, expect, it } from 'vitest'
import type { Question } from './model'
import { crumbsOf, neighbours, pageLabel, related } from './links'

const q = (id: string, n: number, state: Question['state'] = null): Question =>
  ({ id, n, state, q: id, a: ['a', 'b', 'c', 'd'], s: 0, img: [] })
const general = Array.from({ length: 12 }, (_, i) => q(`general-${String(i + 1).padStart(3, '0')}`, i + 1))
const by = Array.from({ length: 10 }, (_, i) => q(`BY-${String(i + 1).padStart(2, '0')}`, i + 1, 'BY'))
const be = Array.from({ length: 10 }, (_, i) => q(`BE-${String(i + 1).padStart(2, '0')}`, i + 1, 'BE'))
const all = [...general, ...by, ...be]
const ids = (qs: ReadonlyArray<Question>) => qs.map(x => x.id)

describe('neighbours: previous and next in the official order, within the same part of the catalog', () => {
  it('general questions run 1…300', () => {
    expect(neighbours(all, general[4]!)).toEqual({ prev: general[3], next: general[5] })
  })

  it('the ends have no neighbour beyond them (and never link to themselves)', () => {
    expect(neighbours(all, general[0]!)).toEqual({ prev: null, next: general[1] })
    expect(neighbours(all, general[11]!)).toEqual({ prev: general[10], next: null })
  })

  it("a state's questions stay within that state", () => {
    expect(neighbours(all, by[0]!)).toEqual({ prev: null, next: by[1] })
    expect(neighbours(all, by[9]!)).toEqual({ prev: by[8], next: null })
    expect(neighbours(all, be[3]!)).toEqual({ prev: be[2], next: be[4] })
  })
})

describe('related: a few more questions of the same topic, the ones after it first', () => {
  const topics: Record<string, string> = Object.fromEntries(general.map((x, i) => [x.id, i % 3 === 0 ? 'A' : 'B']))
  const topicOf = (x: Question) => topics[x.id] ?? null

  it('picks the next ones of the topic in order, wrapping around, never itself', () => {
    // Topic A: 1, 4, 7, 10
    expect(ids(related(all, topicOf, general[6]!, 5))).toEqual(['general-010', 'general-001', 'general-004'])
    expect(ids(related(all, topicOf, general[1]!, 3))).toEqual(['general-003', 'general-005', 'general-006'])
  })

  it('state questions relate to the other questions of their state', () => {
    expect(ids(related(all, () => null, by[8]!, 4))).toEqual(['BY-10', 'BY-01', 'BY-02', 'BY-03'])
  })

  it('a general question without a topic has none', () => {
    expect(related(all, () => null, general[0]!, 4)).toEqual([])
  })
})

describe('names and breadcrumbs of a question page', () => {
  it('names general questions by number, state questions with their Bundesland', () => {
    expect(pageLabel(general[11]!)).toBe('Frage 12')
    expect(pageLabel(by[2]!)).toBe('Bayern Frage 3')
  })

  it('general: Einbürgerungstest › Fragenkatalog › Frage n', () => {
    expect(crumbsOf(general[0]!)).toEqual([
      { name: 'Einbürgerungstest', path: '' }, { name: 'Fragenkatalog', path: 'katalog' }, { name: 'Frage 1', path: 'frage/1' },
    ])
  })

  it('state: Einbürgerungstest › Bundesland › Frage n', () => {
    expect(crumbsOf(by[2]!)).toEqual([
      { name: 'Einbürgerungstest', path: '' }, { name: 'Bayern', path: 'bundesland/bayern' }, { name: 'Frage 3', path: 'frage/by-3' },
    ])
  })
})
