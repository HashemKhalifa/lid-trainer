import { describe, expect, it } from 'vitest'
import type { Question, Translation } from '../domain/model'
import { STATES } from '../domain/model'
import {
  EN_STATES, EN_TOPICS, enAnswerText, enCrumbs, enDescription, enDocument, enLabel, enQuestionPath, enStatePath,
  enTitle, flashcardLd,
} from './english'

const q = (over: Partial<Question>): Question =>
  ({ id: 'general-001', n: 1, state: null, q: 'Frage?', a: ['eins', 'zwei', 'drei', 'vier'], s: 3, img: [], ...over })
const t = (over: Partial<Translation>): Translation => ({ q: 'Question?', a: ['one', 'two', 'three', 'four'], ...over })

describe('English paths: the German slugs under en/', () => {
  it('question, state and catalog paths', () => {
    expect(enQuestionPath(q({ id: 'general-021', n: 21 }))).toBe('en/question/21')
    expect(enQuestionPath(q({ id: 'BY-03', n: 3, state: 'BY' }))).toBe('en/question/by-3')
    expect(enStatePath('BW')).toBe('en/state/baden-wuerttemberg')
    expect(enStatePath('TH')).toBe('en/state/thueringen')
  })

  it('names every Bundesland and topic in English', () => {
    expect(Object.keys(EN_STATES).sort()).toEqual(Object.keys(STATES).sort())
    expect(EN_STATES.BY).toBe('Bavaria')
    expect(Object.keys(EN_TOPICS)).toHaveLength(7)
  })
})

describe('English titles and descriptions', () => {
  it('title: "Question n: <question> – Answer | LiD Trainer", trimmed at a word boundary', () => {
    expect(enLabel(q({ n: 21 }))).toBe('Question 21')
    expect(enTitle(q({ n: 21 }), t({ q: 'In Germany, people may openly speak out against the government because ...' })))
      .toBe('Question 21: In Germany, people may openly speak out against the… – Answer | LiD Trainer')
    expect(enTitle(q({ id: 'BY-03', n: 3, state: 'BY' }), t({ q: 'What is the capital?' })))
      .toBe('Bavaria Question 3: What is the capital? – Answer | LiD Trainer')
  })

  it('description: "Correct answer: <answer>." then the explanation, at most 155 characters', () => {
    expect(enDescription(q({}), t({}), 'Because.')).toBe('Correct answer: four. Because.')
    const long = enDescription(q({}), t({}), 'word '.repeat(60))
    expect(long.length).toBeLessThanOrEqual(155)
    expect(long.endsWith('word…')).toBe(true)
  })

  it('a picture answer ("Image 1") is said with the explanation, so the answer means something on its own', () => {
    const pictures = q({ a: ['Bild 1', 'Bild 2', 'Bild 3', 'Bild 4'], s: 0, img: ['a', 'b', 'c', 'd'] })
    expect(enAnswerText(pictures, t({ a: ['Image 1', 'Image 2', 'Image 3', 'Image 4'] }), 'Image 1 shows the eagle.'))
      .toBe('Image 1 – Image 1 shows the eagle.')
    // mv-8: one map with numbered areas, so "3" is the answer although the question has no picture answers.
    const map = q({ id: 'MV-08', state: 'MV', n: 8, a: ['1', '2', '3', '4'], s: 2, img: ['map'] })
    expect(enAnswerText(map, t({ a: ['1', '2', '3', '4'] }), 'Mecklenburg-Western Pomerania is in the north-east. It borders Poland.'))
      .toBe('3 – Mecklenburg-Western Pomerania is in the north-east.')
    expect(enAnswerText(q({}), t({}), 'Ignored.')).toBe('four')
  })

  it('a description completes an unfinished question with its answer, and says what a picture label shows', () => {
    expect(enDescription(q({ s: 0 }), t({ q: 'Germany is ...', a: ['a federal state.', 'b', 'c', 'd'] }), 'It has 16 states.'))
      .toBe('Correct answer: Germany is a federal state. It has 16 states.')
    expect(enDescription(q({ s: 0 }), t({ a: ['Image 1', 'b', 'c', 'd'] }), 'Image 1 shows the eagle.'))
      .toBe('Correct answer: Image 1 – Image 1 shows the eagle.')
  })
})

describe('English breadcrumbs', () => {
  it('home › catalog › question, or home › the Bundesland › question', () => {
    expect(enCrumbs(q({ id: 'general-021', n: 21 }))).toEqual([
      { name: 'Citizenship test', path: 'en/' }, { name: 'All questions', path: 'en/catalog' }, { name: 'Question 21', path: 'en/question/21' },
    ])
    expect(enCrumbs(q({ id: 'BY-03', n: 3, state: 'BY' }))[1]).toEqual({ name: 'Bavaria', path: 'en/state/bayern' })
  })
})

describe('Education Q&A (Flashcard) JSON-LD', () => {
  it('a Quiz whose parts are Flashcard questions with an accepted answer', () => {
    const ld = flashcardLd('Question 21', [{ question: 'Q?', answer: 'A.' }])
    expect(ld).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Quiz',
      name: 'Question 21',
      inLanguage: 'en',
      about: { '@type': 'Thing', name: 'German citizenship test (Leben in Deutschland)' },
      hasPart: [{ '@type': 'Question', eduQuestionType: 'Flashcard', text: 'Q?', acceptedAnswer: { '@type': 'Answer', text: 'A.' } }],
    })
  })
})

describe('the English page document', () => {
  it('a static page: lang="en", the root as <base>, the shared style, no app bundle', () => {
    const html = enDocument({ base: '/lid-trainer/', style: 'body{}', head: '<title>T</title>', body: '<h1>Hi</h1>' })
    expect(html.startsWith('<!doctype html>\n<html lang="en">')).toBe(true)
    expect(html).toContain('<base href="/lid-trainer/">')
    expect(html).toContain('<style>body{}</style>')
    expect(html).toContain('<main><h1>Hi</h1></main>')
    expect(html).not.toContain('<script type="module"')
  })
})
