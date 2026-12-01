import { describe, expect, it } from 'vitest'
import type { Question } from '../domain/model'
import {
  SITE, alternatesOf, breadcrumbLd, clip, fileOf, headHtml, ldScript, noindexHead, questionDescription, questionTitle,
  sitemapXml, withApp, withHead,
} from './site'

const q = (over: Partial<Question>): Question =>
  ({ id: 'general-001', n: 1, state: null, q: 'Frage?', a: ['eins', 'zwei', 'drei', 'vier'], s: 3, img: [], ...over })

describe('clip: shorten at a word boundary', () => {
  it('keeps short text as it is (whitespace tidied)', () => {
    expect(clip('Kurz  und\n gut', 60)).toBe('Kurz und gut')
  })

  it('cuts at the last whole word, then adds …, never longer than the limit', () => {
    const text = 'In Deutschland dürfen Menschen offen etwas gegen die Regierung sagen, weil hier Meinungsfreiheit gilt.'
    const out = clip(text, 60)
    expect(out).toBe('In Deutschland dürfen Menschen offen etwas gegen die…')
    expect(out.length).toBeLessThanOrEqual(60)
  })

  it('drops punctuation left dangling before the …', () => {
    expect(clip('Eins, zwei, drei, vier, fünf', 18)).toBe('Eins, zwei, drei…')
  })

  it('a single overlong word is cut hard', () => {
    expect(clip('Donaudampfschifffahrtsgesellschaft', 10)).toBe('Donaudamp…')
  })
})

describe('question titles and descriptions', () => {
  it('title: "Frage n: <question> – Antwort | LiD Trainer", the question trimmed to about 60 characters', () => {
    const long = q({ n: 21, q: 'In Deutschland dürfen Menschen offen etwas gegen die Regierung sagen, weil ...' })
    expect(questionTitle(long)).toBe('Frage 21: In Deutschland dürfen Menschen offen etwas gegen die… – Antwort | LiD Trainer')
    expect(questionTitle(q({ q: 'Wer wählt den Bundeskanzler?' }))).toBe('Frage 1: Wer wählt den Bundeskanzler? – Antwort | LiD Trainer')
  })

  it('a trailing "..." of an unfinished question becomes one …', () => {
    expect(questionTitle(q({ q: 'Deutschland ist ein Rechtsstaat, weil ...' }))).toBe('Frage 1: Deutschland ist ein Rechtsstaat, weil … – Antwort | LiD Trainer')
  })

  it('leaves a photo credit out of the title', () => {
    expect(questionTitle(q({ n: 55, q: 'Was zeigt dieses Bild? © Deutscher Bundestag/Achim Melde' }))).toBe('Frage 55: Was zeigt dieses Bild? – Antwort | LiD Trainer')
  })

  it('state questions name their Bundesland', () => {
    expect(questionTitle(q({ id: 'BY-03', n: 3, state: 'BY', q: 'Wie heißt die Hauptstadt?' }))).toBe('Bayern Frage 3: Wie heißt die Hauptstadt? – Antwort | LiD Trainer')
  })

  it('description: "Richtige Antwort: <answer>." then the explanation, at most 155 characters', () => {
    expect(questionDescription(q({ a: ['a', 'b', 'c', 'hier Meinungsfreiheit gilt.'] }), 'Sie steht in Artikel 5.'))
      .toBe('Richtige Antwort: hier Meinungsfreiheit gilt. Sie steht in Artikel 5.')
    expect(questionDescription(q({}), 'Weil.')).toBe('Richtige Antwort: vier. Weil.')
    const long = questionDescription(q({}), 'Wort '.repeat(60))
    expect(long.length).toBeLessThanOrEqual(155)
    expect(long.endsWith('Wort…')).toBe(true)
  })

  it('an unfinished question ("... vom ...") is completed by its answer, so the answer reads as a sentence', () => {
    const vs = q({ n: 52, q: 'Was bedeutet "Volkssouveränität"? Alle Staatsgewalt geht vom ...', a: ['a', 'Volke aus.', 'c', 'd'], s: 1 })
    expect(questionDescription(vs, 'Das Volk wählt.')).toBe('Richtige Antwort: Alle Staatsgewalt geht vom Volke aus. Das Volk wählt.')
  })

  it('a picture label ("Bild 1", or "3" on a map) is followed by the explanation that says what it shows', () => {
    const wappen = q({ a: ['Bild 1', 'Bild 2', 'Bild 3', 'Bild 4'], s: 0, img: ['a', 'b', 'c', 'd'] })
    expect(questionDescription(wappen, 'Bild 1 zeigt das Bundeswappen.')).toBe('Richtige Antwort: Bild 1 – Bild 1 zeigt das Bundeswappen.')
    const map = q({ id: 'MV-08', state: 'MV', n: 8, a: ['1', '2', '3', '4'], s: 2, img: ['karte'] })
    expect(questionDescription(map, 'Mecklenburg-Vorpommern liegt im Nordosten.')).toBe('Richtige Antwort: 3 – Mecklenburg-Vorpommern liegt im Nordosten.')
  })
})

describe('files: GitHub Pages serves /x from x.html and /x/ from x/index.html', () => {
  it('maps paths to files', () => {
    expect(fileOf('')).toBe('index.html')
    expect(fileOf('en/')).toBe('en/index.html')
    expect(fileOf('frage/21')).toBe('frage/21.html')
    expect(fileOf('bundesland/bayern')).toBe('bundesland/bayern.html')
  })
})

describe('hreflang: a German page and its English twin name each other; x-default is the German one', () => {
  it('pairs pages that declare a twin', () => {
    const alt = alternatesOf([
      { path: 'frage/21', lang: 'de' }, { path: 'en/question/21', lang: 'en', twin: 'frage/21' }, { path: 'katalog', lang: 'de' },
    ])
    const pair = [
      { hreflang: 'de', path: 'frage/21' }, { hreflang: 'en', path: 'en/question/21' }, { hreflang: 'x-default', path: 'frage/21' },
    ]
    expect(alt.get('frage/21')).toEqual(pair)
    expect(alt.get('en/question/21')).toEqual(pair)
    expect(alt.get('katalog')).toEqual([])
  })

  it('refuses a twin that does not exist or is not German', () => {
    expect(() => alternatesOf([{ path: 'en/x', lang: 'en', twin: 'nope' }])).toThrow(/nope/)
    expect(() => alternatesOf([{ path: 'en/x', lang: 'en', twin: 'en/y' }, { path: 'en/y', lang: 'en' }])).toThrow(/German/)
  })
})

describe('JSON-LD', () => {
  it('BreadcrumbList with absolute URLs and 1-based positions', () => {
    expect(breadcrumbLd([{ name: 'Einbürgerungstest', path: '' }, { name: 'Frage 21', path: 'frage/21' }])).toEqual({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Einbürgerungstest', item: SITE },
        { '@type': 'ListItem', position: 2, name: 'Frage 21', item: `${SITE}frage/21` },
      ],
    })
  })

  it('a script tag that parses back and cannot be closed early by the data', () => {
    const tag = ldScript({ name: '</script><b>' })
    expect(tag).not.toContain('</script><b>')
    expect(JSON.parse(tag.replace(/^<script type="application\/ld\+json">/, '').replace(/<\/script>$/, ''))).toEqual({ name: '</script><b>' })
  })
})

describe('sitemap', () => {
  it('lists absolute URLs with the content date and their hreflang links', () => {
    const xml = sitemapXml([
      { path: '', alternates: [{ hreflang: 'de', path: '' }, { hreflang: 'en', path: 'en/' }, { hreflang: 'x-default', path: '' }] },
      { path: 'frage/21', alternates: [] },
    ], '2026-12-01')
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">')
    expect(xml).toContain(`<url>\n    <loc>${SITE}frage/21</loc>\n    <lastmod>2026-12-01</lastmod>\n  </url>`)
    expect(xml).toContain(`<xhtml:link rel="alternate" hreflang="en" href="${SITE}en/"/>`)
    expect(xml.match(/<url>/g)).toHaveLength(2)
  })
})

describe('page heads', () => {
  const template = `<!doctype html><html lang="de"><head>
<meta charset="utf-8">
<title>Alt</title>
<meta name="description" content="alt">
<link rel="canonical" href="${SITE}">
<link rel="alternate" hreflang="de" href="${SITE}">
<meta name="robots" content="index, follow">
<meta property="og:title" content="alt">
<meta name="twitter:title" content="alt">
<script type="application/ld+json">{"@type":"WebApplication"}</script>
<link rel="manifest" href="manifest.webmanifest">
</head><body><main id="app"><p>Lädt …</p></main>
<section id="about"><h2>Über</h2><p>Text</p></section>
<div id="confirm"></div></body></html>`

  it('replaces the home page head with the page own one', () => {
    const html = withHead(template, headHtml({
      title: 'Frage 21 & mehr', description: 'Richtige "Antwort"', path: 'frage/21', alternates: [], jsonLd: [{ '@type': 'BreadcrumbList' }],
    }))
    expect(html.match(/<title>/g)).toHaveLength(1)
    expect(html).toContain('<title>Frage 21 &amp; mehr</title>')
    expect(html).toContain('<meta name="description" content="Richtige &quot;Antwort&quot;">')
    expect(html.match(/rel="canonical"/g)).toHaveLength(1)
    expect(html).toContain(`<link rel="canonical" href="${SITE}frage/21">`)
    expect(html).not.toContain('hreflang')
    expect(html).not.toContain('WebApplication')
    expect(html).toContain(`<meta property="og:url" content="${SITE}frage/21">`)
    expect(html).toContain('<link rel="manifest"')
  })

  it('an app route gets noindex and no canonical', () => {
    const html = withHead(template, noindexHead(), { keep: true })
    expect(html).toContain('<meta name="robots" content="noindex">')
    expect(html).not.toContain('rel="canonical"')
    expect(html).not.toContain('hreflang')
    expect(html).toContain('<title>Alt</title>')
  })

  it('puts the prerendered view into #app, marked for the app to take over, and drops the home text', () => {
    const html = withApp(template, '<h1>Frage</h1>', 'question')
    expect(html).toContain('<main id="app" data-screen="question" data-prerendered="question"><h1>Frage</h1></main>')
    expect(html).not.toContain('id="about"')
    expect(withApp(template, 'x', 'static')).toContain('<main id="app" data-screen="static" data-prerendered="static">x</main>')
  })

  it('fails loudly when the template no longer has what it replaces', () => {
    expect(() => withHead('<html><head></head></html>', '')).toThrow(/template/)
    expect(() => withApp('<html></html>', '', 'static')).toThrow(/template/)
  })
})
