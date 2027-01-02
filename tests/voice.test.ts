import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BLACK, WHITE } from '../shared/game/index.ts'
import { analyzeSpeech, Sound } from '../client/src/audio.ts'
import { alignBeats } from '../client/src/ui/caption.ts'
import { DROP_TEXTS, END_ONYX_TEXTS, END_PEARL_TEXTS, GREET_TEXTS } from '../client/src/audio/texts.ts'
import {
  END_COUNT,
  END_LONG_FROM,
  endUrl,
  GREET_COUNT,
  GREET_LONG_FROM,
  greetUrl,
  LONG_FROM,
  VOICE_COUNT,
  VOICE_KEY,
  VoiceDeck,
  voiceForFallen,
  voiceForWinner,
  voiceUrl,
} from '../client/src/audio/voice.ts'

function memoryStore() {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  }
}

function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 48271) % 2147483647
    return (s - 1) / 2147483646
  }
}

describe('voice deck', () => {
  it('maps Onyx scoring/winning to male and Pearl scoring/winning to female', () => {
    expect(voiceForFallen(WHITE)).toBe('m')
    expect(voiceForFallen(BLACK)).toBe('f')
    expect(voiceForWinner(BLACK)).toBe('m')
    expect(voiceForWinner(WHITE)).toBe('f')
    expect(voiceUrl('m', 1)).toBe('./voices/m/001.mp3?v=3')
    expect(voiceUrl('f', 100)).toBe('./voices/f/100.mp3?v=3')
    expect(greetUrl('m', 1)).toBe('./voices/greet/m/001.mp3?v=3')
    expect(greetUrl('f', 50)).toBe('./voices/greet/f/050.mp3?v=3')
    expect(endUrl('m', 25)).toBe('./voices/end/m/025.mp3?v=3')
    expect(endUrl('f', 1)).toBe('./voices/end/f/001.mp3?v=3')
  })

  it('plays all 100 drop sayings without any repeat before starting a new cycle', () => {
    const deck = new VoiceDeck({ store: memoryStore(), rng: rng(42) })
    const first = Array.from({ length: VOICE_COUNT }, () => deck.draw())
    expect(new Set(first).size).toBe(VOICE_COUNT)
    expect(Math.min(...first)).toBe(1)
    expect(Math.max(...first)).toBe(VOICE_COUNT)

    // Cycle boundary guard: none of the last 12 sayings may reappear in the first 12 of the next cycle
    const tail = new Set(first.slice(-12))
    const nextCycle = Array.from({ length: VOICE_COUNT }, () => deck.draw())
    expect(new Set(nextCycle).size).toBe(VOICE_COUNT)
    for (const id of nextCycle.slice(0, 12)) expect(tail.has(id)).toBe(false)
  })

  it('plays all 50 greetings and 25 per-side victory verdicts with full variance', () => {
    const greet = new VoiceDeck({ count: GREET_COUNT, longFrom: GREET_LONG_FROM, cooldown: 8, store: memoryStore(), rng: rng(19) })
    const g1 = Array.from({ length: GREET_COUNT }, () => greet.draw())
    const g2 = Array.from({ length: GREET_COUNT }, () => greet.draw())
    expect(new Set(g1).size).toBe(GREET_COUNT)
    expect(new Set(g2).size).toBe(GREET_COUNT)
    for (const id of g2.slice(0, 8)) expect(g1.slice(-8)).not.toContain(id)

    const end = new VoiceDeck({ count: END_COUNT, longFrom: END_LONG_FROM, cooldown: 5, store: memoryStore(), rng: rng(23) })
    const e1 = Array.from({ length: END_COUNT }, () => end.draw())
    const e2 = Array.from({ length: END_COUNT }, () => end.draw())
    expect(new Set(e1).size).toBe(END_COUNT)
    expect(new Set(e2).size).toBe(END_COUNT)
    for (const id of e2.slice(0, 5)) expect(e1.slice(-5)).not.toContain(id)
  })

  it('never places three long sayings back-to-back inside a cycle', () => {
    const deck = new VoiceDeck({ store: memoryStore(), rng: rng(7) })
    const all = Array.from({ length: VOICE_COUNT }, () => deck.draw())
    let run = 0
    for (const id of all) {
      run = id >= LONG_FROM ? run + 1 : 0
      expect(run).toBeLessThan(3)
    }
  })

  it('persists remaining shuffled sayings across reloads and recovers from corrupt storage', () => {
    const store = memoryStore()
    const a = new VoiceDeck({ store, rng: rng(13) })
    const seen = Array.from({ length: 35 }, () => a.draw())
    const peeked = a.peek()

    const b = new VoiceDeck({ store, rng: rng(99) })
    expect(b.peek()).toBe(peeked)
    const rest = Array.from({ length: VOICE_COUNT - 35 }, () => b.draw())
    expect(new Set([...seen, ...rest]).size).toBe(VOICE_COUNT)

    store.setItem(VOICE_KEY, '{bad json')
    const c = new VoiceDeck({ store, rng: rng(3) })
    expect(c.draw()).toBeGreaterThanOrEqual(1)
  })

  it('keeps all 200 German voice texts unique and clean', () => {
    expect(DROP_TEXTS).toHaveLength(VOICE_COUNT)
    expect(GREET_TEXTS).toHaveLength(GREET_COUNT)
    expect(END_ONYX_TEXTS).toHaveLength(END_COUNT)
    expect(END_PEARL_TEXTS).toHaveLength(END_COUNT)
    const all = [...DROP_TEXTS, ...GREET_TEXTS, ...END_ONYX_TEXTS, ...END_PEARL_TEXTS]
    expect(new Set(all).size).toBe(all.length)
    for (const line of all) {
      expect(line.trim().length).toBeGreaterThan(4)
      expect(line).not.toMatch(/abalone|autopilot|cheat/i)
    }
  })

  it('ships all 350 mp3 voice files (200 drops, 100 greetings, 50 game-end verdicts)', () => {
    for (const g of ['m', 'f'] as const) {
      for (let i = 1; i <= VOICE_COUNT; i++) {
        const p = join('client/public/voices', g, `${String(i).padStart(3, '0')}.mp3`)
        expect(existsSync(p), `missing ${p}`).toBe(true)
        expect(statSync(p).size, `too small: ${p}`).toBeGreaterThan(3000)
      }
      for (let i = 1; i <= GREET_COUNT; i++) {
        const p = join('client/public/voices/greet', g, `${String(i).padStart(3, '0')}.mp3`)
        expect(existsSync(p), `missing ${p}`).toBe(true)
        expect(statSync(p).size, `too small: ${p}`).toBeGreaterThan(3000)
      }
      for (let i = 1; i <= END_COUNT; i++) {
        const p = join('client/public/voices/end', g, `${String(i).padStart(3, '0')}.mp3`)
        expect(existsSync(p), `missing ${p}`).toBe(true)
        expect(statSync(p).size, `too small: ${p}`).toBeGreaterThan(3000)
      }
    }
  })

  it('extracts speech envelopes and aligns pause-separated phrases to voiced islands', () => {
    // 4 s clip at 8 kHz: silence 0..0.3s, phrase 1 0.3..1.4s, pause 1.4..2.2s, phrase 2 2.2..3.1s, tail 3.1..4.0s
    const sr = 8000
    const data = new Float32Array(sr * 4)
    for (let i = Math.round(0.3 * sr); i < Math.round(1.4 * sr); i++) data[i] = 0.6
    for (let i = Math.round(2.2 * sr); i < Math.round(3.1 * sr); i++) data[i] = 0.8
    const fakeBuf = { sampleRate: sr, duration: 4, getChannelData: () => data } as unknown as AudioBuffer
    const env = analyzeSpeech(fakeBuf)
    expect(env.start).toBeCloseTo(0.3, 1)
    expect(env.end).toBeCloseTo(3.1, 1)
    const { beats, speechEnd } = alignBeats('Oh, wie tragisch … für dich.', 4, 0.1, env)
    expect(speechEnd).toBeCloseTo(3.2, 1)
    expect(beats[0]!.at).toBeCloseTo(0.4, 1)
    const punch = beats.find((b) => b.word.includes('für'))!
    expect(punch.at).toBeGreaterThanOrEqual(2.25)
    expect(punch.at).toBeLessThanOrEqual(2.4)
    // Fallback without envelope still produces monotonic timings
    const fb = alignBeats('Geschmolzen. Vergessen.', 4, 0.1)
    expect(fb.beats).toHaveLength(2)
    expect(fb.beats[1]!.at).toBeGreaterThan(fb.beats[0]!.at)
  })

  it('resolves whenVoiceDone immediately when idle or stopped', async () => {
    const s = new Sound()
    expect(s.isSpeaking()).toBe(false)
    await expect(s.whenVoiceDone()).resolves.toBeUndefined()
    s.stopVoice()
    expect(s.isSpeaking()).toBe(false)
  })
})
