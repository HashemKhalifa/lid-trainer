import { describe, expect, it } from 'vitest'
import type { Question } from './model'
import { MAX_PIECE, type VoiceLike, fit, pickVoice, readAloud, sentences, speakable } from './speech'

const q = (over: Partial<Question> = {}): Question => ({
  id: 'general-001', n: 1, state: null,
  q: 'In Deutschland dürfen Menschen offen etwas gegen die Regierung sagen, weil ...',
  a: ['hier Religionsfreiheit gilt.', 'die Menschen Steuern zahlen.', 'die Menschen das Wahlrecht haben.', 'hier Meinungsfreiheit gilt.'],
  s: 3, img: [], ...over,
})
const EXPLAIN = 'Die Meinungsfreiheit steht in Art. 5 GG. Jeder Mensch darf seine Meinung frei sagen. Dafür wird niemand bestraft.'

describe('speakable: text as a German voice should get it', () => {
  it('writes out abbreviations and the § sign', () => {
    expect(speakable('Nach Art. 1 Abs. 2 GG, z. B. bzw. § 3')).toBe('Nach Artikel 1 Absatz 2 Grundgesetz, zum Beispiel beziehungsweise Paragraf 3')
  })

  it('reads a gender pair as "… oder …", but keeps CDU/CSU, Bündnis 90/Die Grünen and 1521/22', () => {
    expect(speakable('die Bürgermeisterin/den Bürgermeister')).toBe('die Bürgermeisterin oder den Bürgermeister')
    expect(speakable('CDU/CSU, Bündnis 90/Die Grünen, 1521/22')).toBe('CDU/CSU, Bündnis 90/Die Grünen, 1521/22')
  })

  it('turns "..." into one ellipsis and tidies spaces', () => {
    expect(speakable('  Alle Staatsgewalt geht vom   ... ')).toBe('Alle Staatsgewalt geht vom …')
  })
})

describe('sentences', () => {
  it('splits at the end of a sentence', () => {
    expect(sentences('Erstens ist gut. Zweitens auch! Drittens? „Ja“ sagt er.')).toEqual(['Erstens ist gut.', 'Zweitens auch!', 'Drittens?', '„Ja“ sagt er.'])
  })

  it('keeps ordinal numbers and dates inside the sentence', () => {
    expect(sentences('Bis zum 14. Lebensjahr entscheiden die Eltern. Am 3. Oktober 1990 kam die Einheit.'))
      .toEqual(['Bis zum 14. Lebensjahr entscheiden die Eltern.', 'Am 3. Oktober 1990 kam die Einheit.'])
  })

  it('a year at the end of a sentence still ends it', () => {
    expect(sentences('Die Grenzen gelten seit 1990. Im Vertrag steht es.')).toEqual(['Die Grenzen gelten seit 1990.', 'Im Vertrag steht es.'])
  })

  it('does not split after a single letter (z. B., an initial) or before a lower-case word', () => {
    expect(sentences('Das ist z. B. so. Konrad A. Meier kam. Er sagt: ok. und geht.')).toEqual(['Das ist z. B. so.', 'Konrad A. Meier kam.', 'Er sagt: ok. und geht.'])
  })
})

describe('fit: no piece longer than an engine reads safely', () => {
  it('leaves a short sentence alone', () => {
    expect(fit('Kurz und gut.')).toEqual(['Kurz und gut.'])
  })

  it('cuts a long sentence at the comma nearest its middle, again until every piece fits', () => {
    const long = Array.from({ length: 8 }, (_, i) => `Teil ${i} mit ein paar Wörtern mehr`).join(', ') + '.'
    const parts = fit(long, 60)
    expect(parts.length).toBeGreaterThan(2)
    expect(parts.every(p => p.length <= 60)).toBe(true)
    expect(parts.join(' ')).toBe(long)
  })

  it('a long sentence without any comma stays whole rather than being cut mid-phrase', () => {
    const long = 'Wort '.repeat(50).trim()
    expect(fit(long, 60)).toEqual([long])
  })
})

describe('readAloud: what the speaker button reads', () => {
  it('reads the question, then the answers as "A: …", "B: …" in the order shown', () => {
    expect(readAloud(q(), { revealed: false })).toEqual([
      'In Deutschland dürfen Menschen offen etwas gegen die Regierung sagen, weil …',
      'A: hier Religionsfreiheit gilt.',
      'B: die Menschen Steuern zahlen.',
      'C: die Menschen das Wahlrecht haben.',
      'D: hier Meinungsfreiheit gilt.',
    ])
  })

  it('before the answer it never says the solution, even with an explanation at hand', () => {
    const read = readAloud(q(), { revealed: false, explanation: EXPLAIN })
    expect(read.join(' ')).not.toContain('Richtig')
    expect(read.join(' ')).not.toContain('Meinungsfreiheit steht')
  })

  it('on a revealed card then names the right answer and reads the explanation sentence by sentence', () => {
    const read = readAloud(q(), { revealed: true, explanation: EXPLAIN })
    expect(read.slice(5)).toEqual([
      'Richtig ist D: hier Meinungsfreiheit gilt.',
      'Die Meinungsfreiheit steht in Artikel 5 Grundgesetz.',
      'Jeder Mensch darf seine Meinung frei sagen.',
      'Dafür wird niemand bestraft.',
    ])
  })

  it('the second tap in Üben (question already read) reads only the right answer and the explanation', () => {
    expect(readAloud(q(), { revealed: true, explanation: EXPLAIN, onlyReveal: true })[0]).toBe('Richtig ist D: hier Meinungsfreiheit gilt.')
    expect(readAloud(q(), { revealed: true, explanation: EXPLAIN, onlyReveal: true })).toHaveLength(4)
  })

  it('without an explanation (not loaded) a revealed card still names the right answer', () => {
    expect(readAloud(q(), { revealed: true }).at(-1)).toBe('Richtig ist D: hier Meinungsfreiheit gilt.')
  })

  it('picture answers are read as their labels, and a photo credit is not read', () => {
    const wappen = q({ q: 'Welches ist das Wappen der Bundesrepublik Deutschland? © Bundesregierung/Engelbert Reineke', a: ['Bild 1', 'Bild 2', 'Bild 3', 'Bild 4'], s: 0 })
    expect(readAloud(wappen, { revealed: false })).toEqual([
      'Welches ist das Wappen der Bundesrepublik Deutschland?', 'A: Bild 1', 'B: Bild 2', 'C: Bild 3', 'D: Bild 4',
    ])
  })

  it('a question of two sentences comes in two pieces', () => {
    expect(readAloud(q({ q: 'Deutschland ist ein Rechtsstaat. Was ist damit gemeint?' }), { revealed: false }).slice(0, 2))
      .toEqual(['Deutschland ist ein Rechtsstaat.', 'Was ist damit gemeint?'])
  })

  it('no piece is longer than MAX_PIECE where the text has a comma to cut at', () => {
    const long = `${'Ein langer Satz mit vielen Wörtern, '.repeat(12)}und am Ende ein Punkt.`
    expect(readAloud(q(), { revealed: true, explanation: long }).every(p => p.length <= MAX_PIECE)).toBe(true)
  })
})

describe('pickVoice', () => {
  const v = (name: string, lang: string, localService = true, isDefault = false): VoiceLike => ({ name, lang, localService, default: isDefault })

  it('null without a German voice', () => {
    expect(pickVoice([v('Samantha', 'en-US'), v('Thomas', 'fr-FR')])).toBeNull()
    expect(pickVoice([])).toBeNull()
  })

  it('prefers a voice on the device over a network one', () => {
    expect(pickVoice([v('Google Deutsch', 'de-DE', false), v('Anna', 'de-DE')])?.name).toBe('Anna')
  })

  it('prefers de-DE over de-AT and de-CH', () => {
    expect(pickVoice([v('Jonas', 'de-AT'), v('Anna', 'de-DE'), v('Leni', 'de-CH')])?.name).toBe('Anna')
  })

  it('prefers an enhanced or premium voice when one is installed', () => {
    expect(pickVoice([v('Anna', 'de-DE'), v('Anna (Premium)', 'de-DE')])?.name).toBe('Anna (Premium)')
    expect(pickVoice([v('Helena', 'de-DE'), v('Petra (Erweitert)', 'de-DE')])?.name).toBe('Petra (Erweitert)')
  })

  it('never picks a novelty voice while a normal one exists', () => {
    expect(pickVoice([v('Grandma (Deutsch (Deutschland))', 'de-DE', true, true), v('Rocko (Deutsch (Deutschland))', 'de-DE'), v('Anna', 'de-DE')])?.name).toBe('Anna')
  })

  it('accepts the underscore form some Android engines report (de_DE)', () => {
    expect(pickVoice([v('Deutsch', 'de_DE')])?.name).toBe('Deutsch')
  })
})
