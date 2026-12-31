import type { StageSound } from './render/stage.ts'

/** All sound is made here: struck stone, rolling, falling, the hiss of the lava and the hum of the deep. */
export class Sound implements StageSound {
  private ctx: AudioContext | null = null
  private out!: GainNode
  private wet!: GainNode
  private noise!: AudioBuffer
  private volume = 0.7
  private muted = false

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
    comp.threshold.value = -14
    comp.connect(c.destination)
    this.out = c.createGain()
    this.out.connect(comp)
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
    document.addEventListener('visibilitychange', () => void (document.hidden ? c.suspend() : c.resume()))
  }
  set(volume: number, muted: boolean): void {
    this.volume = volume
    this.muted = muted
    this.apply()
  }
  private apply(): void {
    if (this.ctx) this.out.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05)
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

  hit(k: number, x: number): void {
    if (!this.ctx) return
    // stone on stone: a few inharmonic modes and a short click
    const f = (1500 + Math.random() * 260) * (k > 0.6 ? 0.82 : 1.1)
    for (const [m, a, d] of [[1, 0.24, 0.075], [1.83, 0.13, 0.05], [2.71, 0.09, 0.035], [0.41, 0.2, 0.06]] as const) this.tone(f * m, a * k, d, { pan: x, wet: 0.3 })
    this.hiss(3800, 0.8, 0.3 * k, 0.018, { pan: x })
    if (k > 0.6) this.tone(120, 0.34 * k, 0.16, { to: 62, pan: x })
  }
  roll(x: number): void {
    if (this.ctx) this.hiss(420, 0.9, 0.11, 0.34, { to: 260, attack: 0.05, pan: x })
  }
  select(): void {
    if (this.ctx) this.tone(620, 0.06, 0.07, { type: 'triangle', to: 780, wet: 0.4 })
  }
  tap(): void {
    if (this.ctx) this.tone(300, 0.07, 0.05, { type: 'triangle', wet: 0.3 })
  }
  /** Stone creeps over the edge, heard in slow motion: a deep, dragging grind for so many seconds. */
  tip(s: number, x: number): void {
    if (!this.ctx) return
    this.hiss(170, 2.2, 0.2, s * 0.35, { to: 95, attack: s * 0.65, pan: x, wet: 0.5 })
    this.tone(58, 0.2, s * 0.4, { to: 41, attack: s * 0.6, pan: x, wet: 0.6 })
  }
  /** The air it falls through for so many seconds: it grows louder and higher, as the ball gets faster. */
  drop(s = 2): void {
    if (!this.ctx) return
    this.hiss(190, 0.8, 0.17, 0.12, { attack: s, wet: 0.7 })
    this.hiss(520, 1.4, 0.075, 0.1, { attack: s, wet: 0.8 })
    this.tone(196, 0.16, s, { to: 52, attack: 0.08, wet: 0.9 })
  }
  splash(): void {
    if (!this.ctx) return
    this.tone(72, 0.85, 1.3, { to: 26, wet: 0.7 })
    // the crust cracks first
    for (let i = 0; i < 6; i++) this.hiss(900 + Math.random() * 2200, 2.5, 0.16, 0.03 + Math.random() * 0.05, { at: i * 0.035 + Math.random() * 0.03, wet: 0.6 })
    this.tone(38, 0.5, 2.2, { to: 24, attack: 0.05, wet: 0.9 })
    this.hiss(1500, 0.4, 0.4, 1.6, { type: 'lowpass', to: 130, attack: 0.012, wet: 0.7 })
    this.hiss(5200, 0.7, 0.07, 2.2, { attack: 0.12, wet: 0.6 })
  }
  /** A bubble bursts in the melt: a wet, falling gulp. */
  blurp(k: number, x: number): void {
    if (!this.ctx) return
    const f = 150 - k * 70 + Math.random() * 40
    this.tone(f, 0.05 + 0.2 * k, 0.16 + 0.16 * k, { to: f * 0.42, attack: 0.02, pan: x, wet: 0.9 })
    this.hiss(700 + Math.random() * 500, 1.2, 0.02 + 0.06 * k, 0.3 + k * 0.4, { to: 240, attack: 0.03, pan: x, wet: 0.8 })
  }
  finale(win: boolean | null): void {
    if (!this.ctx) return
    const notes = win === null ? [220, 277.2, 329.6] : win ? [146.8, 220, 293.7, 370, 440, 587.3] : [146.8, 174.6, 207.7, 103.8]
    notes.forEach((f, i) => {
      this.tone(f, 0.13, win ? 3.4 : 4, { type: 'sawtooth', attack: 0.25, at: i * (win ? 0.13 : 0.3), wet: 1, pan: (i % 3) - 1 })
      this.tone(f / 2, 0.12, 3.6, { attack: 0.3, at: i * 0.13, wet: 0.6 })
    })
  }

  /** The hum of the abyss and, at random, the crackle of the crust. */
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
    const crackle = () => {
      if (!document.hidden && c.state === 'running') this.hiss(1800 + Math.random() * 3000, 3, 0.012 + Math.random() * 0.022, 0.03 + Math.random() * 0.05, { pan: Math.random() * 2 - 1, wet: 0.8 })
      setTimeout(crackle, 180 + Math.random() * 1500)
    }
    crackle()
  }
}
