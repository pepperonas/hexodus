import { BLACK, type Color } from '../../../shared/game/index.ts'
import type { Lang } from '../i18n.ts'

export const VOICE_COUNT = 100
/** Drop quotes 1..72 are short & punchy; 73..100 are slightly longer. */
export const LONG_FROM = 73
export const GREET_COUNT = 50
/** Greeting quotes 1..35 are short & punchy; 36..50 are slightly longer. */
export const GREET_LONG_FROM = 36
export const END_COUNT = 25
/** Victory quotes 1..18 are short & punchy; 19..25 are slightly longer. */
export const END_LONG_FROM = 19

export const VOICE_KEY = 'hexodus-voices'
export const GREET_KEY = 'hexodus-voices-greet'
export const END_M_KEY = 'hexodus-voices-end-m'
export const END_F_KEY = 'hexodus-voices-end-f'

export type VoiceGender = 'm' | 'f'

/** Onyx (BLACK) pushes Pearl (WHITE) off -> male voice; Pearl pushes Onyx off -> female voice. */
export const voiceForFallen = (fallen: Color): VoiceGender => (fallen === BLACK ? 'f' : 'm')

/** Onyx (BLACK) wins -> male voice; Pearl (WHITE) wins -> female voice. */
export const voiceForWinner = (winner: Color): VoiceGender => (winner === BLACK ? 'm' : 'f')

const pad3 = (id: number): string => String(id).padStart(3, '0')
const base = (lang: Lang): string => (lang === 'en' ? './voices/en' : './voices')
const ver = (lang: Lang): string => (lang === 'en' ? '?v=1' : '?v=4')
export const voiceUrl = (gender: VoiceGender, id: number, lang: Lang = 'de'): string => `${base(lang)}/${gender}/${pad3(id)}.mp3${ver(lang)}`
export const greetUrl = (gender: VoiceGender, id: number, lang: Lang = 'de'): string => `${base(lang)}/greet/${gender}/${pad3(id)}.mp3${ver(lang)}`
export const endUrl = (gender: VoiceGender, id: number, lang: Lang = 'de'): string => `${base(lang)}/end/${gender}/${pad3(id)}.mp3${ver(lang)}`

interface Store {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
}

interface Persisted {
  bag: number[]
  recent: number[]
}

export interface DeckOptions {
  count?: number
  longFrom?: number
  cooldown?: number
  key?: string
  store?: Store | null
  rng?: () => number
}

/**
 * Maximum-variance shuffle deck persisted across games:
 * - Never repeats any saying until all sayings in the deck have been heard.
 * - Guards cycle boundaries so the last `cooldown` sayings cannot reappear immediately after reshuffling.
 * - Avoids three long sayings in a row so pacing stays punchy.
 */
export class VoiceDeck {
  private bag: number[] = []
  private recent: number[] = []
  private readonly count: number
  private readonly longFrom: number
  private readonly cooldown: number
  private readonly key: string
  private readonly store: Store | null
  private readonly rng: () => number

  constructor(opts: DeckOptions = {}) {
    this.count = opts.count ?? VOICE_COUNT
    this.longFrom = opts.longFrom ?? LONG_FROM
    this.cooldown = Math.min(opts.cooldown ?? 12, Math.floor(this.count / 3))
    this.key = opts.key ?? VOICE_KEY
    this.store = opts.store !== undefined ? opts.store : typeof localStorage !== 'undefined' ? localStorage : null
    this.rng = opts.rng ?? Math.random
    this.load()
  }

  private isValidId(n: unknown): n is number {
    return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= this.count
  }

  /** Returns the next quote ID without consuming it (used for zero-latency preloading). */
  peek(): number {
    if (!this.bag.length) {
      this.refill()
      this.save()
    }
    return this.bag[this.bag.length - 1]!
  }

  /** Draws the next unique quote ID and persists the remaining shuffled bag. */
  draw(): number {
    if (!this.bag.length) this.refill()
    const id = this.bag.pop()!
    this.recent.push(id)
    if (this.recent.length > this.cooldown) this.recent.splice(0, this.recent.length - this.cooldown)
    this.save()
    return id
  }

  private refill(): void {
    const a = Array.from({ length: this.count }, (_, i) => i + 1)
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1))
      const tmp = a[i]!
      a[i] = a[j]!
      a[j] = tmp
    }
    // We pop from the end, so the next `cooldown` draws live at the tail of `a`.
    if (this.recent.length && this.cooldown > 0) {
      const blocked = new Set(this.recent)
      const tailStart = Math.max(0, a.length - this.cooldown)
      for (let i = tailStart; i < a.length; i++) {
        if (!blocked.has(a[i]!)) continue
        for (let k = 0; k < tailStart; k++) {
          if (!blocked.has(a[k]!)) {
            const tmp = a[i]!
            a[i] = a[k]!
            a[k] = tmp
            break
          }
        }
      }
    }
    // Prevent three long quotes in a row in draw order (from tail to head).
    let run = 0
    for (let i = a.length - 1; i >= 0; i--) {
      if (a[i]! >= this.longFrom) {
        run++
        if (run >= 3) {
          for (let j = i - 1; j >= 0; j--) {
            if (a[j]! < this.longFrom) {
              const tmp = a[i]!
              a[i] = a[j]!
              a[j] = tmp
              run = 0
              break
            }
          }
        }
      } else {
        run = 0
      }
    }
    this.bag = a
  }

  private load(): void {
    if (!this.store) return
    try {
      const raw = this.store.getItem(this.key)
      if (!raw) return
      const data = JSON.parse(raw) as Partial<Persisted>
      if (Array.isArray(data.bag)) {
        const seen = new Set<number>()
        const clean: number[] = []
        for (const n of data.bag) {
          if (this.isValidId(n) && !seen.has(n)) {
            seen.add(n)
            clean.push(n)
          }
        }
        this.bag = clean
      }
      if (Array.isArray(data.recent)) {
        this.recent = data.recent.filter((n) => this.isValidId(n)).slice(-this.cooldown)
      }
    } catch {
      this.bag = []
      this.recent = []
    }
  }

  private save(): void {
    if (!this.store) return
    try {
      const payload: Persisted = { bag: this.bag, recent: this.recent }
      this.store.setItem(this.key, JSON.stringify(payload))
    } catch {
      /* storage blocked */
    }
  }
}
