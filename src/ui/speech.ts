/**
 * The speech engine behind "Vorlesen": a thin wrapper around the Web Speech API (speechSynthesis), German voice,
 * on the device where there is one (iPhone: works offline). What to read comes from src/domain/speech.ts.
 *
 * Engine quirks handled here:
 *  - Voices arrive late (Chrome, Safari: `voiceschanged`); until a German one is known, `ready()` is false and the
 *    speaker buttons stay invisible (their space is kept, see .speak-toggle in style.css).
 *  - iOS speaks only when the first speak() happens inside a tap: speak() queues every piece at once, synchronously.
 *  - Short pieces (a sentence, an answer): long utterances stall or get cut off on some engines.
 *  - Utterances are kept referenced until they end, or Chrome may collect them and never fire `end`.
 *  - Some engines miss `end` after a cancel or when the page was hidden: a slow check ends a reading that went quiet.
 */
import { pickVoice } from '../domain/speech'

export interface Speech {
  /** A German voice is available: the speaker buttons may show. */
  readonly ready: () => boolean
  /** A reading is in progress. */
  readonly speaking: () => boolean
  /** Stops whatever is being read and reads these pieces, in order. Returns the reading's token. */
  readonly speak: (pieces: ReadonlyArray<string>) => number
  /** Adds pieces to the reading `token`, if it is still going (an explanation that arrived late). */
  readonly append: (token: number, pieces: ReadonlyArray<string>) => void
  readonly stop: () => void
}

const RATE = 0.9
const QUIET_CHECK_MS = 1000

/** `onChange` runs when the voice becomes (un)available later on, and when a reading starts or ends. */
export const createSpeech = (onChange: () => void): Speech => {
  const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : undefined
  const Utterance = typeof window !== 'undefined' ? window.SpeechSynthesisUtterance : undefined
  if (!synth || !Utterance) {
    return { ready: () => false, speaking: () => false, speak: () => 0, append: () => {}, stop: () => {} }
  }

  let voice: SpeechSynthesisVoice | null = null
  const loadVoices = () => {
    const before = voice
    try { voice = pickVoice(synth.getVoices()) } catch { voice = null }
    if (voice !== before) onChange()
  }

  let token = 0
  let live: Array<SpeechSynthesisUtterance> = []
  let quietChecks = 0
  let timer: ReturnType<typeof setInterval> | undefined

  const finish = () => {
    if (live.length === 0 && timer === undefined) return
    live = []
    clearInterval(timer)
    timer = undefined
    onChange()
  }

  const queue = (run: number, pieces: ReadonlyArray<string>) => {
    for (const text of pieces) {
      const u = new Utterance(text)
      u.lang = voice?.lang.replace('_', '-') ?? 'de-DE'
      if (voice) u.voice = voice
      u.rate = RATE
      const done = () => {
        if (run !== token) return
        live = live.filter(x => x !== u)
        if (live.length === 0) finish()
      }
      u.onend = done
      // A cancel of ours reports "interrupted" / "canceled" on an older run (ignored above); anything else ends the piece.
      u.onerror = done
      live.push(u)
      synth.speak(u)
    }
    if (synth.paused) synth.resume()
  }

  const stop = () => {
    token++
    if (synth.speaking || synth.pending) synth.cancel()
    finish()
  }

  const speak = (pieces: ReadonlyArray<string>) => {
    stop()
    if (voice === null || pieces.length === 0) return token
    const run = token
    queue(run, pieces)
    quietChecks = 0
    // Ends a reading whose last `end` never came (seen on iOS after a call or Siri, and in Chrome after a cancel).
    timer = setInterval(() => {
      quietChecks = synth.speaking || synth.pending ? 0 : quietChecks + 1
      if (quietChecks >= 2 && run === token) finish()
    }, QUIET_CHECK_MS)
    onChange()
    return run
  }

  const append = (run: number, pieces: ReadonlyArray<string>) => {
    if (run === token && live.length > 0 && pieces.length > 0) queue(run, pieces)
  }

  // The first look is silent: the caller asks ready() when it draws; later arrivals tell it.
  try { voice = pickVoice(synth.getVoices()) } catch { voice = null }
  if (typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', loadVoices)
  else synth.onvoiceschanged = loadVoices

  return { ready: () => voice !== null, speaking: () => live.length > 0, speak, append, stop }
}
