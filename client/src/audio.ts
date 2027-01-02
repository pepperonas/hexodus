import type { Color } from '../../shared/game/index.ts'
import { DROP_TEXTS, END_ONYX_TEXTS, END_PEARL_TEXTS, GREET_TEXTS } from './audio/texts.ts'
import {
  END_COUNT,
  END_F_KEY,
  END_LONG_FROM,
  END_M_KEY,
  endUrl,
  GREET_COUNT,
  GREET_KEY,
  GREET_LONG_FROM,
  greetUrl,
  VoiceDeck,
  voiceForFallen,
  voiceForWinner,
  voiceUrl,
  type VoiceGender,
} from './audio/voice.ts'
import type { StageSound } from './render/stage.ts'

export interface SpeechEnvelope {
  bins: Float32Array
  step: number
  start: number
  end: number
}

export interface SpeechEvent {
  text: string
  gender: VoiceGender
  kind: 'drop' | 'greet' | 'end'
  duration: number
  delay: number
  envelope?: SpeechEnvelope
}

/** Extracts a fast 40 Hz normalized RMS loudness envelope and real voiced start/end bounds from a decoded clip. */
export function analyzeSpeech(buf: AudioBuffer): SpeechEnvelope {
  const data = buf.getChannelData(0)
  const step = 0.025
  const win = Math.max(1, Math.round(buf.sampleRate * step))
  const count = Math.max(1, Math.ceil(data.length / win))
  const bins = new Float32Array(count)
  let peak = 0
  for (let i = 0; i < count; i++) {
    const from = i * win
    const to = Math.min(data.length, from + win)
    let sum = 0
    let n = 0
    for (let k = from; k < to; k += 4) {
      const v = data[k]!
      sum += v * v
      n++
    }
    const rms = n ? Math.sqrt(sum / n) : 0
    bins[i] = rms
    if (rms > peak) peak = rms
  }
  if (peak > 0) for (let i = 0; i < count; i++) bins[i] = bins[i]! / peak
  let startIdx = 0
  while (startIdx < count - 1 && bins[startIdx]! <= 0.08) startIdx++
  let endIdx = count - 1
  while (endIdx > startIdx && bins[endIdx]! <= 0.06) endIdx--
  return { bins, step, start: startIdx * step, end: Math.min(buf.duration, (endIdx + 1) * step) }
}

/** All sound is made here: struck stone, rolling, falling, the hiss of the lava, the hum of the deep, and the voices of the abyss. */
export class Sound implements StageSound {
  private ctx: AudioContext | null = null
  private out!: GainNode
  private wet!: GainNode
  private voiceGain!: GainNode
  private noise!: AudioBuffer
  private volume = 0.7
  private muted = false
  private readonly deck = new VoiceDeck()
  private readonly greetDeck = new VoiceDeck({ count: GREET_COUNT, longFrom: GREET_LONG_FROM, cooldown: 8, key: GREET_KEY })
  private readonly endDecks: Record<VoiceGender, VoiceDeck> = {
    m: new VoiceDeck({ count: END_COUNT, longFrom: END_LONG_FROM, cooldown: 5, key: END_M_KEY }),
    f: new VoiceDeck({ count: END_COUNT, longFrom: END_LONG_FROM, cooldown: 5, key: END_F_KEY }),
  }
  private readonly cache = new Map<string, AudioBuffer>()
  private readonly inflight = new Map<string, Promise<AudioBuffer | null>>()
  private speaking: { src: AudioBufferSourceNode; gain: GainNode } | null = null
  private greetEl: HTMLAudioElement | null = null
  private voiceBusy = false
  private voiceWaiters: (() => void)[] = []
  private voiceDoneTimer: ReturnType<typeof setTimeout> | undefined
  private speechGen = 0
  private greeted = false
  private greetingPending = false
  private greetPick: { gender: VoiceGender; id: number } | null = null
  private greetRaw: Promise<ArrayBuffer | null> | null = null
  /** Voices speak during matches, never during background attract mode or instruction films. */
  voice = false
  onSpeech: ((e: SpeechEvent) => void) | null = null
  onSpeechStop: (() => void) | null = null

  /** Browsers allow sound only after a gesture. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended' && !document.hidden) void this.ctx.resume()
      return
    }
    let c: AudioContext
    try {
      c = this.ctx = new AudioContext()
    } catch {
      return
    }
    const comp = c.createDynamicsCompressor()
    comp.threshold.value = -10
    comp.knee.value = 18
    comp.ratio.value = 3
    comp.attack.value = 0.012
    comp.release.value = 0.18
    comp.connect(c.destination)
    this.out = c.createGain()
    this.out.connect(comp)
    this.voiceGain = c.createGain()
    this.voiceGain.gain.value = 0.92
    this.voiceGain.connect(this.out)
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)
    const d = this.noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    // a cavern: a long dark echo made from decaying noise
    const ir = c.createBuffer(2, c.sampleRate * 2.6, c.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const x = ir.getChannelData(ch)
      let low = 0
      for (let i = 0; i < x.length; i++) {
        const t = i / x.length
        low += (Math.random() * 2 - 1 - low) * (0.5 - 0.42 * t)
        x[i] = low * (1 - t) ** 3.2
      }
    }
    const rev = c.createConvolver()
    rev.buffer = ir
    this.wet = c.createGain()
    this.wet.gain.value = 0.5
    this.wet.connect(rev).connect(this.out)
    this.ambience()
    this.apply()
    if (this.voice) this.primeVoice()
    document.addEventListener('visibilitychange', () => void (document.hidden ? c.suspend() : c.resume()))
  }
  set(volume: number, muted: boolean): void {
    this.volume = volume
    this.muted = muted
    this.apply()
    if (muted) this.stopVoice()
  }
  private apply(): void {
    if (this.ctx) this.out.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05)
    if (this.greetEl) this.greetEl.volume = this.muted ? 0 : this.volume
  }

  private env(g: GainNode, peak: number, attack: number, decay: number, at = 0): number {
    const t = this.ctx!.currentTime + at
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay)
    return t
  }
  private send(node: AudioNode, pan: number, wet: number): void {
    const c = this.ctx!
    const p = c.createStereoPanner()
    p.pan.value = Math.max(-0.8, Math.min(0.8, pan * 0.7))
    node.connect(p)
    p.connect(this.out)
    const w = c.createGain()
    w.gain.value = wet
    p.connect(w).connect(this.wet)
  }
  private tone(f: number, peak: number, decay: number, o: { type?: OscillatorType; to?: number; attack?: number; at?: number; pan?: number; wet?: number } = {}): void {
    const c = this.ctx!
    const osc = c.createOscillator()
    osc.type = o.type ?? 'sine'
    const g = c.createGain()
    const t = this.env(g, peak, o.attack ?? 0.001, decay, o.at)
    osc.frequency.setValueAtTime(f, t)
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + decay)
    osc.connect(g)
    this.send(g, o.pan ?? 0, o.wet ?? 0.25)
    osc.start(t)
    osc.stop(t + decay + (o.attack ?? 0) + 0.05)
  }
  private hiss(freq: number, q: number, peak: number, decay: number, o: { type?: BiquadFilterType; to?: number; attack?: number; pan?: number; wet?: number; at?: number } = {}): void {
    const c = this.ctx!
    const s = c.createBufferSource()
    s.buffer = this.noise
    s.loop = true
    const f = c.createBiquadFilter()
    f.type = o.type ?? 'bandpass'
    f.Q.value = q
    const g = c.createGain()
    const t = this.env(g, peak, o.attack ?? 0.001, decay, o.at)
    f.frequency.setValueAtTime(freq, t)
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + decay)
    s.connect(f).connect(g)
    this.send(g, o.pan ?? 0, o.wet ?? 0.2)
    s.start(t, Math.random())
    s.stop(t + decay + (o.attack ?? 0) + 0.05)
  }

  /** Physical modal ping driven by a micro-impulse: authentic stone resonance without synth-oscillator hum. */
  private modalPing(freq: number, q: number, peak: number, at = 0, pan = 0, wet = 0.12): void {
    const c = this.ctx!
    const s = c.createBufferSource()
    s.buffer = this.noise
    const f = c.createBiquadFilter()
    f.type = 'bandpass'
    f.frequency.value = freq
    f.Q.value = q
    const g = c.createGain()
    const t = c.currentTime + at
    g.gain.setValueAtTime(peak, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.0018)
    s.connect(g).connect(f)
    this.send(f, pan, wet)
    s.start(t, Math.random() * 1.5)
    s.stop(t + 0.25)
  }

  /** Subtle volcanic basalt tick during the final 10 seconds of a timed turn. */
  clockTick(urgent: boolean): void {
    if (!this.ctx) return
    this.modalPing(urgent ? 1220 : 920, 12, urgent ? 0.36 : 0.24, 0, 0, 0.08)
    this.hiss(170, 1.4, urgent ? 0.14 : 0.09, 0.04, { to: 85, wet: 0.08 })
  }
  hit(k: number, x: number): void {
    if (!this.ctx) return
    // Vulkan-Basalt & Tiefen-Stein: heavy textured rock impact + subtle modal stone body + basalt grit scatter
    this.hiss(3400, 0.9, 0.48 * k, 0.012, { to: 1400, pan: x, wet: 0.12 })
    this.hiss(240, 1.2, 0.65 * k, 0.055, { to: 95, pan: x, wet: 0.16 })
    this.modalPing(1650 + Math.random() * 240, 14, 1.2 * k, 0, x, 0.14)
    this.modalPing(2850 + Math.random() * 350, 18, 0.85 * k, 0, x, 0.12)
    if (k > 0.6) {
      for (let i = 0; i < 4; i++) {
        this.hiss(3000 + Math.random() * 2800, 2.5, 0.11 * k, 0.012, { at: 0.025 + i * 0.022, pan: x + (Math.random() - 0.5) * 0.35, wet: 0.15 })
      }
    }
  }
  roll(x: number): void {
    if (!this.ctx) return
    // Gritty granite glide over volcanic basalt
    this.hiss(520, 0.85, 0.12, 0.32, { to: 310, attack: 0.04, pan: x, wet: 0.15 })
    for (let i = 0; i < 5; i++) this.hiss(2100 + Math.random() * 1400, 2.8, 0.042, 0.018, { at: 0.03 + i * 0.048, pan: x, wet: 0.1 })
  }
  select(): void {
    if (!this.ctx) return
    this.hiss(2200, 1.6, 0.22, 0.012, { to: 1200, wet: 0.1 })
    this.hiss(360, 1.8, 0.22, 0.024, { to: 190, wet: 0.1 })
  }
  tap(): void {
    if (!this.ctx) return
    this.hiss(1800, 1.8, 0.18, 0.011, { to: 950, wet: 0.06 })
    this.hiss(320, 2.0, 0.16, 0.02, { to: 160, wet: 0.06 })
  }
  /** Stone creeps over the edge, heard in slow motion: a deep, dragging grind for so many seconds. */
  tip(s: number, x: number): void {
    if (!this.ctx) return
    this.hiss(195, 1.6, 0.22, s * 0.35, { to: 98, attack: s * 0.65, pan: x, wet: 0.42 })
    this.hiss(1250, 2.2, 0.055, s * 0.3, { to: 680, attack: s * 0.6, pan: x, wet: 0.25 })
  }
  /** The air it falls through for so many seconds: it grows louder and higher, as the ball gets faster. */
  drop(s = 2): void {
    if (!this.ctx) return
    this.hiss(200, 0.8, 0.18, 0.12, { attack: s, wet: 0.6 })
    this.hiss(540, 1.4, 0.08, 0.1, { attack: s, wet: 0.65 })
  }
  splash(): void {
    if (!this.ctx) return
    // Deep volcanic rock plunge + crust fracture cascade + molten hiss
    this.hiss(140, 0.7, 0.8, 0.45, { type: 'lowpass', to: 42, attack: 0.004, wet: 0.55 })
    for (let i = 0; i < 10; i++) this.hiss(700 + Math.random() * 2200, 2.0, 0.25, 0.04, { at: i * 0.028 + Math.random() * 0.015, wet: 0.5 })
    this.hiss(1800, 0.4, 0.44, 1.6, { type: 'lowpass', to: 140, attack: 0.02, wet: 0.55 })
    this.hiss(5600, 0.65, 0.12, 2.1, { attack: 0.08, wet: 0.5 })
  }
  /** The lake throws a fountain: a rumble that swells, then roars and patters down. */
  erupt(x: number): void {
    if (!this.ctx) return
    this.hiss(110, 0.7, 0.38, 1.5, { type: 'lowpass', to: 65, attack: 0.35, pan: x, wet: 0.65 })
    this.hiss(240, 0.6, 0.34, 1.7, { type: 'lowpass', to: 900, attack: 0.4, pan: x, wet: 0.65 })
    this.hiss(3200, 0.6, 0.06, 1.8, { attack: 0.5, at: 0.3, pan: x, wet: 0.6 })
  }
  /** A lava pocket vents in the melt: soft, slow low-frequency swell without any sharp click or slap. */
  blurp(k: number, x: number): void {
    if (!this.ctx) return
    this.hiss(340 + Math.random() * 140, 0.9, 0.008 + 0.02 * k, 0.28 + k * 0.32, { type: 'lowpass', to: 140, attack: 0.08, pan: x, wet: 0.5 })
  }
  finale(win: boolean | null): void {
    if (!this.ctx) return
    const notes = win === null ? [220, 277.2, 329.6] : win ? [146.8, 220, 293.7, 370, 440, 587.3] : [146.8, 174.6, 207.7, 103.8]
    notes.forEach((f, i) => {
      this.tone(f, 0.13, win ? 3.4 : 4, { type: 'sawtooth', attack: 0.25, at: i * (win ? 0.13 : 0.3), wet: 1, pan: (i % 3) - 1 })
      this.tone(f / 2, 0.12, 3.6, { attack: 0.3, at: i * 0.13, wet: 0.6 })
    })
  }

  /** Allows a fresh greeting when the app is reopened from the background or bfcache. */
  resetGreet(): void {
    this.greeted = false
    this.greetingPending = false
  }
  /** Pre-fetches the next welcome greeting's bytes before any AudioContext exists (zero console warnings). */
  prepareGreet(): void {
    if (this.greeted || this.muted || this.greetPick) return
    const gender: VoiceGender = Math.random() < 0.5 ? 'm' : 'f'
    const id = this.greetDeck.peek()
    this.greetPick = { gender, id }
    this.greetRaw = fetch(greetUrl(gender, id))
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null)
  }
  /**
   * Tries to play a welcome greeting immediately on app open/reopen.
   * If the browser blocks autoplay until a user gesture, calls `onBlocked` without creating an AudioContext early.
   */
  tryGreetAuto(onBlocked: () => void, onPlayed?: () => void): void {
    if (this.greeted || this.greetingPending || this.muted || document.hidden) return
    if (this.ctx) {
      if (this.ctx.state === 'running') {
        if (this.greet()) onPlayed?.()
        else onBlocked()
        return
      }
      this.greetingPending = true
      void this.ctx.resume().then(
        () => {
          this.greetingPending = false
          if (this.ctx?.state === 'running') {
            if (this.greet()) onPlayed?.()
            else onBlocked()
          } else {
            this.prepareGreet()
            onBlocked()
          }
        },
        () => {
          this.greetingPending = false
          this.prepareGreet()
          onBlocked()
        },
      )
      return
    }
    const gender: VoiceGender = this.greetPick?.gender ?? (Math.random() < 0.5 ? 'm' : 'f')
    const id = this.greetPick?.id ?? this.greetDeck.peek()
    this.greetPick = { gender, id }
    this.greetingPending = true
    const el = new Audio(greetUrl(gender, id))
    el.volume = this.muted ? 0 : this.volume
    void el.play().then(
      () => {
        this.greetingPending = false
        if (this.greeted || this.muted || document.hidden) {
          el.pause()
          return
        }
        this.greeted = true
        this.greetDeck.draw()
        this.greetPick = null
        this.greetRaw = null
        this.stopVoice()
        this.greetEl = el
        this.markVoiceBusy(7500)
        const finishEl = () => {
          if (this.greetEl === el) this.greetEl = null
          this.resolveVoiceWaiters()
        }
        el.onended = finishEl
        el.onerror = finishEl
        const text = GREET_TEXTS[id - 1]
        const dur = Number.isFinite(el.duration) && el.duration > 1 ? el.duration : 4.2
        if (Number.isFinite(el.duration) && el.duration > 1.2) {
          clearTimeout(this.voiceDoneTimer)
          this.voiceDoneTimer = setTimeout(() => this.resolveVoiceWaiters(), Math.max(400, (el.duration - 0.85) * 1000))
        }
        if (text) this.onSpeech?.({ text, gender, kind: 'greet', duration: dur, delay: 0 })
        onPlayed?.()
      },
      () => {
        this.greetingPending = false
        el.pause()
        this.prepareGreet()
        onBlocked()
      },
    )
  }
  /** Plays one diabolical German welcome greeting on user gesture. Returns true once handled or muted. */
  greet(): boolean {
    if (this.greeted || this.muted) return true
    if (!this.ctx || this.ctx.state !== 'running') return false
    this.greeted = true
    const id = this.greetDeck.draw()
    const pick = this.greetPick?.id === id ? this.greetPick : { gender: (Math.random() < 0.5 ? 'm' : 'f') as VoiceGender, id }
    const raw = this.greetPick?.id === id ? this.greetRaw : null
    this.greetPick = null
    this.greetRaw = null
    const url = greetUrl(pick.gender, id)
    this.stopVoice()
    const gen = this.speechGen
    this.markVoiceBusy(7500)
    const load = raw
      ? raw.then((data) => (data && this.ctx ? this.ctx.decodeAudioData(data) : null)).catch(() => null)
      : this.loadAudio(url)
    const text = GREET_TEXTS[id - 1]
    void load.then((buf) => this.playVoice(buf, gen, 0.04, false, text ? { text, gender: pick.gender, kind: 'greet' } : undefined))
    return true
  }
  /** True while a greeting or verdict vocal is loading or speaking its words. */
  isSpeaking(): boolean {
    return this.voiceBusy && !this.muted
  }
  /** Resolves immediately when no vocal is active; otherwise waits until the spoken words finish. */
  whenVoiceDone(): Promise<void> {
    if (!this.isSpeaking()) return Promise.resolve()
    return new Promise((ok) => this.voiceWaiters.push(ok))
  }
  private markVoiceBusy(safetyMs = 7500): void {
    this.voiceBusy = true
    clearTimeout(this.voiceDoneTimer)
    this.voiceDoneTimer = setTimeout(() => this.resolveVoiceWaiters(), safetyMs)
  }
  private resolveVoiceWaiters(): void {
    this.voiceBusy = false
    clearTimeout(this.voiceDoneTimer)
    this.voiceDoneTimer = undefined
    for (const fn of this.voiceWaiters.splice(0)) fn()
  }
  /** Preloads the next shuffled drop saying and game-end verdicts so playback starts with zero latency. */
  primeVoice(): void {
    if (!this.ctx || !this.voice || this.muted) return
    const id = this.deck.peek()
    void this.loadAudio(voiceUrl('m', id))
    void this.loadAudio(voiceUrl('f', id))
    void this.loadAudio(endUrl('m', this.endDecks.m.peek()))
    void this.loadAudio(endUrl('f', this.endDecks.f.peek()))
  }
  /** Fades out any active abyssal voice line and cancels pending playback. */
  stopVoice(): void {
    this.speechGen++
    this.resolveVoiceWaiters()
    this.onSpeechStop?.()
    if (this.greetEl) {
      this.greetEl.pause()
      this.greetEl = null
    }
    const cur = this.speaking
    this.speaking = null
    if (!cur || !this.ctx) return
    const t = this.ctx.currentTime
    try {
      cur.gain.gain.cancelScheduledValues(t)
      cur.gain.gain.setValueAtTime(Math.max(0.0001, cur.gain.gain.value), t)
      cur.gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06)
      cur.src.stop(t + 0.07)
    } catch {
      /* already stopped */
    }
  }
  /** Plays a diabolical German saying when a marble plunges off the board (Onyx -> male, Pearl -> female). Returns spoken seconds. */
  taunt(fallen: Color): number {
    if (!this.ctx || !this.voice || this.muted) return 0
    const gender = voiceForFallen(fallen)
    const id = this.deck.draw()
    this.stopVoice()
    const gen = this.speechGen
    const text = DROP_TEXTS[id - 1]
    const url = voiceUrl(gender, id)
    const cached = this.cache.get(url)
    const spoken = cached
      ? Math.max(1.7, cached.duration - 1.15)
      : text
        ? Math.max(1.8, Math.min(5.6, 0.9 + text.length * 0.068))
        : 2.6
    void this.loadAudio(url).then((buf) => this.playVoice(buf, gen, 0.08, true, text ? { text, gender, kind: 'drop' } : undefined))
    this.primeVoice()
    return spoken
  }
  /** Plays a victory verdict naming Onyx or Pearl when a match ends with a winner. */
  victory(winner: Color | null): void {
    if (!winner || !this.ctx || this.muted) return
    const gender = voiceForWinner(winner)
    const id = this.endDecks[gender].draw()
    this.stopVoice()
    const gen = this.speechGen
    this.markVoiceBusy(8000)
    const text = (gender === 'm' ? END_ONYX_TEXTS : END_PEARL_TEXTS)[id - 1]
    void this.loadAudio(endUrl(gender, id)).then((buf) => this.playVoice(buf, gen, 0.35, false, text ? { text, gender, kind: 'end' } : undefined))
    if (this.voice) void this.loadAudio(endUrl(gender, this.endDecks[gender].peek()))
  }
  private playVoice(
    buf: AudioBuffer | null,
    gen: number,
    delay: number,
    matchOnly: boolean,
    meta?: { text: string; gender: VoiceGender; kind: 'drop' | 'greet' | 'end' },
  ): void {
    if (!buf || gen !== this.speechGen || !this.ctx || this.muted || document.hidden) {
      if (gen === this.speechGen) this.resolveVoiceWaiters()
      return
    }
    if (matchOnly && !this.voice) {
      this.resolveVoiceWaiters()
      return
    }
    const c = this.ctx
    const src = c.createBufferSource()
    src.buffer = buf
    const gain = c.createGain()
    gain.gain.value = 1
    src.connect(gain).connect(this.voiceGain)
    const entry = { src, gain }
    this.speaking = entry
    const envelope = analyzeSpeech(buf)
    if (meta?.kind !== 'drop') {
      const doneMs = Math.max(250, Math.round((delay + Math.min(buf.duration, envelope.end + 0.14)) * 1000))
      this.markVoiceBusy(doneMs)
    }
    src.onended = () => {
      if (this.speaking === entry) this.speaking = null
      if (gen === this.speechGen) this.resolveVoiceWaiters()
    }
    src.start(c.currentTime + delay)
    if (meta) this.onSpeech?.({ ...meta, duration: buf.duration, delay, envelope })
  }
  private loadAudio(url: string): Promise<AudioBuffer | null> {
    const hit = this.cache.get(url)
    if (hit) return Promise.resolve(hit)
    const pending = this.inflight.get(url)
    if (pending) return pending
    const c = this.ctx
    if (!c) return Promise.resolve(null)
    const job = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .then((data) => (data ? c.decodeAudioData(data) : null))
      .then((buf) => {
        if (buf) {
          this.cache.set(url, buf)
          if (this.cache.size > 20) {
            const oldest = this.cache.keys().next().value
            if (oldest !== undefined) this.cache.delete(oldest)
          }
        }
        return buf
      })
      .catch(() => null)
      .finally(() => {
        this.inflight.delete(url)
      })
    this.inflight.set(url, job)
    return job
  }

  /** The hum and warm continuous volcanic hiss of the abyss (smooth airflow, zero clicking/clapping bursts). */
  private ambience(): void {
    const c = this.ctx!
    const bed = c.createGain()
    bed.gain.value = 0
    bed.gain.setTargetAtTime(0.13, c.currentTime, 3)
    bed.connect(this.out)
    const s = c.createBufferSource()
    s.buffer = this.noise
    s.loop = true
    const f = c.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = 150
    const lfo = c.createOscillator()
    lfo.frequency.value = 0.07
    const depth = c.createGain()
    depth.gain.value = 70
    lfo.connect(depth).connect(f.frequency)
    s.connect(f).connect(bed)
    s.start()
    lfo.start()
    for (const [hz, a] of [[43.65, 0.5], [65.4, 0.22], [87.6, 0.1]] as const) {
      const o = c.createOscillator()
      o.frequency.value = hz
      const g = c.createGain()
      g.gain.value = a
      o.connect(g).connect(bed)
      o.start()
    }
  }
}
