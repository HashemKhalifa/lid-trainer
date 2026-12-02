import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decodeData } from './build'
import { catalogDate, printDocument, printFooter } from './print'
import { SITE } from './site'

const root = join(import.meta.dirname, '../..')
const json = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'))
const data = decodeData({
  'public/data/questions.json': json('public/data/questions.json'),
  'public/data/en.json': json('public/data/en.json'),
  'public/data/explain.json': json('public/data/explain.json'),
})
const explain = new Map(Object.entries(data.explain))
const doc = (code: 'BY' | 'BE' = 'BY') =>
  printDocument({ questions: data.catalog.questions, explain, code, version: '2026-11-23.144456', base: 'http://localhost:1/lid-trainer/' })
const sections = (html: string) => [...html.matchAll(/<section class="q[^"]*" id="([^"]+)">([\s\S]*?)<\/section>/g)]

describe('the print page of one Bundesland (real data)', () => {
  const html = doc()

  it('has the title block: test, Bundesland, catalog date, source and the site', () => {
    expect(html).toContain('Alle 310 Fragen mit Antworten')
    expect(html).toContain('Bundesland: <b>Bayern</b>')
    expect(html).toContain('Fragenkatalog vom 23.11.2026')
    expect(html).toContain('Gesamtfragenkatalog des Bundesamts für Migration und Flüchtlinge (BAMF)')
    expect(html).toContain(`href="${SITE}bundesland/bayern"`)
    expect(html).toContain('<base href="http://localhost:1/lid-trainer/">')
  })

  it('lists questions 1–300 in order, then the state\'s 10, and no other state\'s', () => {
    const ids = sections(html).map(m => m[1])
    expect(ids).toHaveLength(310)
    expect(ids.slice(0, 300)).toEqual(Array.from({ length: 300 }, (_, i) => `general-${String(i + 1).padStart(3, '0')}`))
    expect(ids.slice(300)).toEqual(Array.from({ length: 10 }, (_, i) => `BY-${String(i + 1).padStart(2, '0')}`))
    expect(sections(doc('BE')).slice(300).every(m => m[1]!.startsWith('BE-'))).toBe(true)
  })

  it('marks exactly one answer per question as right, with ✓ and bold text, not by colour', () => {
    for (const [, id, body] of sections(html)) {
      const q = data.catalog.questions.find(x => x.id === id)!
      const rights = body!.match(/<li class="right"><span class="mark">✓<\/span>/g) ?? []
      expect(rights, id).toHaveLength(1)
      expect(body, id).toContain(`<strong>${q.a[q.s]!.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')}</strong>`)
      expect(body!.match(/<li/g), id).toHaveLength(4)
    }
  })

  it('keeps the pictures with their size, and the photo credits', () => {
    const imgs = html.match(/<img [^>]*>/g) ?? []
    expect(imgs.length).toBeGreaterThan(10)
    for (const tag of imgs) expect(tag).toMatch(/ width="\d+" height="\d+"/)
    const withCredit = data.catalog.questions.filter(q => q.state === null && q.q.includes('©'))
    for (const q of withCredit) expect(sections(html).find(m => m[1] === q.id)![2]).toContain('<p class="credit">©')
  })

  it('adds the short German explanation to every question', () => {
    for (const [, id, body] of sections(html)) expect(body, id).toContain('<p class="explain">')
  })

  it('never splits a question across pages, and puts the state\'s questions on a new page', () => {
    expect(html).toMatch(/\.q \{ break-inside: avoid;/)
    expect(html).toMatch(/\.state-part \{ break-before: page; \}/)
  })
})

describe('print helpers', () => {
  it('reads the catalog date from its version', () => {
    expect(catalogDate('2026-11-23.144456')).toBe('23.11.2026')
    expect(catalogDate('v7')).toBe('v7')
  })
  it('numbers the pages in the footer', () => {
    expect(printFooter('BW')).toContain('Einbürgerungstest Baden-Württemberg')
    expect(printFooter('BW')).toMatch(/<span class="pageNumber"><\/span> von <span class="totalPages"><\/span>/)
  })
})
