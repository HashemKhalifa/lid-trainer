import { describe, expect, it } from 'vitest'
import { answerText, completedAnswer, firstSentence, isBareLabel, splitCredit } from './text'

describe('splitCredit: a photo credit is not part of the question', () => {
  it('splits "… © Holder" into the question and the credit', () => {
    expect(splitCredit('Was zeigt dieses Bild? © Deutscher Bundestag/Achim Melde'))
      .toEqual({ text: 'Was zeigt dieses Bild?', credit: '© Deutscher Bundestag/Achim Melde' })
  })

  it('leaves a question without a credit as it is', () => {
    expect(splitCredit('Wie heißt die deutsche Verfassung?')).toEqual({ text: 'Wie heißt die deutsche Verfassung?', credit: '' })
  })
})

describe('isBareLabel: an answer that means nothing without its picture', () => {
  it('"Bild 1", "Image 4" and a bare number are labels', () => {
    for (const s of ['Bild 1', 'Image 4', '3', ' 2 ']) expect(isBareLabel(s), s).toBe(true)
  })

  it('real answers are not', () => {
    for (const s of ['16', 'Grundgesetz', '5 Jahre', 'Bild']) expect(isBareLabel(s), s).toBe(false)
  })
})

describe('firstSentence', () => {
  it('ends at the first full stop, not at an ordinal like "14."', () => {
    expect(firstSentence('Bild 1 zeigt das Bundeswappen: einen schwarzen Adler. Es ist alt.')).toBe('Bild 1 zeigt das Bundeswappen: einen schwarzen Adler.')
    expect(firstSentence('Am 3. Oktober 1990 kam die Einheit. Seitdem …')).toBe('Am 3. Oktober 1990 kam die Einheit.')
    expect(firstSentence('Ohne Punkt')).toBe('Ohne Punkt')
  })
})

describe('answerText: the answer as text on its own', () => {
  it('a picture label gets the first sentence of the explanation', () => {
    expect(answerText('Bild 1', 'Bild 1 zeigt das Bundeswappen. Mehr.')).toBe('Bild 1 – Bild 1 zeigt das Bundeswappen.')
    // mv-8: one map, numbered areas; the answer is "3".
    expect(answerText('3', 'Mecklenburg-Vorpommern liegt im Nordosten. Es grenzt an Polen.')).toBe('3 – Mecklenburg-Vorpommern liegt im Nordosten.')
  })

  it('any other answer stays as it is', () => {
    expect(answerText(' Grundgesetz ', 'Das Grundgesetz gilt seit 1949.')).toBe('Grundgesetz')
    expect(answerText('Bild 1', undefined)).toBe('Bild 1')
  })
})

describe('completedAnswer: an unfinished question ("... geht vom ...") completed by its answer', () => {
  it('keeps an answer to a full question as it is', () => {
    expect(completedAnswer('Wie heißt die deutsche Verfassung?', 'Grundgesetz')).toBe('Grundgesetz')
  })

  it('puts the last part of the stem in front of the answer', () => {
    expect(completedAnswer('Was bedeutet "Volkssouveränität"? Alle Staatsgewalt geht vom ...', 'Volke aus.'))
      .toBe('Alle Staatsgewalt geht vom Volke aus.')
    expect(completedAnswer('Deutschland ist ...', 'ein Bundesstaat.')).toBe('Deutschland ist ein Bundesstaat.')
    expect(completedAnswer('Welches Recht gehört zu den Grundrechten? Das Recht auf …', 'Asyl')).toBe('Das Recht auf Asyl')
    expect(completedAnswer('Which fundamental right applies only to foreigners? The right to ...', 'asylum')).toBe('The right to asylum')
  })

  it('does not split at an ordinal ("bis zum 14. Lebensjahr")', () => {
    expect(completedAnswer('Eltern entscheiden bis zum 14. Lebensjahr, ob es am ...', 'Unterricht teilnimmt.'))
      .toBe('Eltern entscheiden bis zum 14. Lebensjahr, ob es am Unterricht teilnimmt.')
  })

  it('shortens a long stem from the front, so the answer always fits a description', () => {
    const out = completedAnswer(`${'Sehr langer Satzanfang mit vielen Wörtern '.repeat(4)}und am Ende ...`, 'die Antwort.')
    expect(out.startsWith('… ')).toBe(true)
    expect(out.endsWith('und am Ende die Antwort.')).toBe(true)
    expect(out.length).toBeLessThanOrEqual(112)
  })

  it('ignores a photo credit after the stem', () => {
    expect(completedAnswer('Deutschland ist ... © Bundesregierung', 'ein Bundesstaat.')).toBe('Deutschland ist ein Bundesstaat.')
  })
})
