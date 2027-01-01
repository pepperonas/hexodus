import type { SpeechEnvelope, SpeechEvent } from '../audio.ts'

const ACCENT_RE =
  /(glut|lava|abgrund|feuer|feuersee|hexodus|onyx|perle|perlen|zischen|tiefe|basalt|asche|verderben|schmelze|flammen|tragisch|gnadenlos|vergessen|erbarmen|dunkel|herrscht|triumphiert|brett|finsternis|untergang|geschmolzen|heiß|beendet|schwerkraft|weg)/i

const GLUE = new Set([
  'in', 'die', 'der', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer',
  'im', 'am', 'an', 'auf', 'für', 'zu', 'mit', 'von', 'und', 'oder', 'nicht', 'so', 'wie',
  'bei', 'über', 'gegen', 'du', 'dich', 'dir', 'ist', 'war', 'hat', 'wird', 'nur', 'noch',
  'mehr', 'bis', 'als', 'hier', 'da', 'es', 'sie', 'er', 'ihn', 'ihm', 'ihr', 'sich', 'man',
])

/** Flank positions around the central falling marble so the dive & splash stay unobstructed; climax lands dead center. */
const FLANK_SLOTS = [
  { x: 24, y: 22, tilt: -5.2 },
  { x: 76, y: 23, tilt: 4.8 },
  { x: 23, y: 75, tilt: 3.8 },
  { x: 77, y: 74, tilt: -4.4 },
  { x: 50, y: 18, tilt: -1.6 },
  { x: 21, y: 48, tilt: -5.4 },
  { x: 79, y: 49, tilt: 5.0 },
  { x: 50, y: 80, tilt: 2.0 },
] as const

export interface BeatTiming {
  word: string
  at: number
  end: number
  accent: boolean
  isLast: boolean
}

interface Beat extends BeatTiming {
  x: number
  y: number
  tilt: number
}

interface Spark {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  life: number
  age: number
  pearl: boolean
}

interface Ring {
  x: number
  y: number
  r: number
  maxR: number
  age: number
  life: number
  pearl: boolean
  big: boolean
}

function buildBeats(text: string): string[] {
  const raw = text.split(/\s+/).filter(Boolean)
  const words: string[] = []
  for (const tok of raw) {
    if (tok === '…' && words.length) words[words.length - 1] += ' …'
    else words.push(tok)
  }
  if (words.length <= 5) return words
  const beats: string[] = []
  let i = 0
  while (i < words.length) {
    const cur = words[i]!
    const clean = cur.replace(/[^a-zA-ZäöüÄÖÜß]/g, '').toLowerCase()
    const endsPause = /[.!?…,:]$/.test(cur)
    if (!endsPause && GLUE.has(clean) && i + 1 < words.length) {
      const next = words[i + 1]!
      const nextClean = next.replace(/[^a-zA-ZäöüÄÖÜß]/g, '').toLowerCase()
      if (!/[.!?…]$/.test(next) && GLUE.has(nextClean) && i + 2 < words.length && cur.length + next.length < 10) {
        beats.push(`${cur} ${next} ${words[i + 2]!}`)
        i += 3
      } else {
        beats.push(`${cur} ${next}`)
        i += 2
      }
    } else {
      beats.push(cur)
      i += 1
    }
  }
  return beats
}

function wordWeight(w: string): number {
  const clean = w.replace(/[^a-zA-ZäöüÄÖÜß]/g, '')
  const sylls = (clean.match(/[aeiouyäöü]+/gi) ?? []).length
  return Math.max(1.1, sylls * 0.95 + clean.length * 0.08)
}

function pauseAfter(w: string): number {
  if (w.endsWith('…')) return 2.4
  if (/[.!?]$/.test(w)) return 2.1
  if (/[,;:]$/.test(w)) return 1.1
  return 0
}

/**
 * Aligns spoken beats onto real voiced islands in the decoded audio envelope (when available),
 * so pauses like `…` and `.` land on the exact millisecond the voice resumes speaking.
 */
export function alignBeats(text: string, duration: number, delay: number, envelope?: SpeechEnvelope): { beats: BeatTiming[]; speechEnd: number } {
  const words = buildBeats(text)
  if (!words.length) return { beats: [], speechEnd: delay }

  const phrases: string[][] = [[]]
  for (const w of words) {
    phrases[phrases.length - 1]!.push(w)
    if (/[.!?…]$/.test(w)) phrases.push([])
  }
  if (!phrases[phrases.length - 1]!.length) phrases.pop()

  if (envelope && envelope.bins.length > 0) {
    const { bins, step, start, end } = envelope
    const islands: { start: number; end: number }[] = []
    let inVoice = false
    let s0 = 0
    let gap = 0
    for (let i = 0; i < bins.length; i++) {
      if (bins[i]! > 0.085) {
        if (!inVoice) {
          inVoice = true
          s0 = i
        }
        gap = 0
      } else if (inVoice) {
        gap++
        if (gap >= 8) {
          islands.push({ start: s0 * step, end: (i - gap + 1) * step })
          inVoice = false
          gap = 0
        }
      }
    }
    if (inVoice) islands.push({ start: s0 * step, end })
    if (!islands.length) islands.push({ start, end })

    while (islands.length > phrases.length) {
      let best = 0
      let bestGap = Infinity
      for (let i = 0; i < islands.length - 1; i++) {
        const g = islands[i + 1]!.start - islands[i]!.end
        if (g < bestGap) {
          bestGap = g
          best = i
        }
      }
      islands.splice(best, 2, { start: islands[best]!.start, end: islands[best + 1]!.end })
    }

    if (islands.length === phrases.length) {
      const out: BeatTiming[] = []
      phrases.forEach((ph, pi) => {
        const isl = islands[pi]!
        const span = Math.max(0.24, isl.end - isl.start)
        const ws = ph.map((w) => wordWeight(w) + (/[,;:]$/.test(w) ? 0.7 : 0))
        const total = ws.reduce((a, b) => a + b, 0)
        let cur = delay + isl.start
        ph.forEach((word, wi) => {
          const dur = (ws[wi]! / total) * span
          const isLast = pi === phrases.length - 1 && wi === ph.length - 1
          out.push({ word, at: cur, end: cur + dur, accent: ACCENT_RE.test(word) || isLast, isLast })
          cur += dur
        })
      })
      return { beats: out, speechEnd: delay + end }
    }

    // Island count differs from punctuation phrases: still use exact real voiced start & end bounds
    const span = Math.max(0.55, end - start)
    const ws = words.map((w) => wordWeight(w) + pauseAfter(w))
    const total = ws.reduce((a, b) => a + b, 0)
    let cur = delay + start
    const out: BeatTiming[] = words.map((word, i) => {
      const dur = (ws[i]! / total) * span
      const isLast = i === words.length - 1
      const item: BeatTiming = { word, at: cur, end: cur + dur, accent: ACCENT_RE.test(word) || isLast, isLast }
      cur += dur
      return item
    })
    return { beats: out, speechEnd: delay + end }
  }

  // Fallback when playing via HTMLAudioElement without decoded PCM (autoplay greeting)
  const lead = 0.24
  const tail = 1.05
  const speechSpan = Math.max(0.9, duration - lead - tail)
  const ws = words.map((w) => wordWeight(w) + pauseAfter(w))
  const total = ws.reduce((a, b) => a + b, 0)
  let cur = delay + lead
  const out: BeatTiming[] = words.map((word, i) => {
    const dur = (ws[i]! / total) * speechSpan
    const isLast = i === words.length - 1
    const item: BeatTiming = { word, at: cur, end: cur + dur, accent: ACCENT_RE.test(word) || isLast, isLast }
    cur += dur
    return item
  })
  return { beats: out, speechEnd: delay + lead + speechSpan }
}

function pickPositions(count: number, narrow: boolean): { x: number; y: number; tilt: number }[] {
  const minX = narrow ? 32 : 20
  const maxX = narrow ? 68 : 80
  const clampX = (v: number) => Math.max(minX, Math.min(maxX, v))
  if (count === 1) return [{ x: 50, y: 50, tilt: 0 }]
  if (count === 2) {
    return [
      { x: clampX(30), y: 27, tilt: -4.6 },
      { x: 50, y: 58, tilt: 1.8 },
    ]
  }
  if (count === 3) {
    return [
      { x: clampX(26), y: 24, tilt: -5.2 },
      { x: clampX(74), y: 29, tilt: 4.6 },
      { x: 50, y: 60, tilt: -1.4 },
    ]
  }
  if (count === 4) {
    return [
      { x: clampX(25), y: 22, tilt: -5.2 },
      { x: clampX(75), y: 26, tilt: 4.6 },
      { x: clampX(27), y: 75, tilt: 3.6 },
      { x: 50, y: 55, tilt: -1.6 },
    ]
  }
  const pool = [...FLANK_SLOTS]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = pool[i]!
    pool[i] = pool[j]!
    pool[j] = tmp
  }
  const out: { x: number; y: number; tilt: number }[] = []
  for (let i = 0; i < count - 1; i++) {
    const s = pool[i % pool.length]!
    out.push({
      x: clampX(s.x + (Math.random() - 0.5) * 5),
      y: Math.max(18, Math.min(82, s.y + (Math.random() - 0.5) * 5)),
      tilt: s.tilt + (Math.random() - 0.5) * 2.0,
    })
  }
  out.push({ x: 50, y: 55, tilt: (Math.random() - 0.5) * 2.8 })
  return out
}

/** Maximum simultaneously visible beats before older ones burn away cleanly (keeps long quotes uncluttered). */
const MAX_VISIBLE = 4

/**
 * Letter-by-letter forged runes (Buchstaben-Feuersturm) in Uncial Antiqua synchronized to the real
 * voice loudness envelope and speech pauses:
 * - Onyx (male) in volcanic ember; Pearl (female) in luminous ivory-amber.
 * - Live `--v` loudness modulation lets active runes breathe and glow with the speaker's voice.
 * - Canvas particles and rAF loop run only while a caption is active (0% idle CPU).
 */
export class Caption {
  private readonly flash: HTMLDivElement
  private readonly fxCanvas: HTMLCanvasElement
  private readonly ctx2d: CanvasRenderingContext2D | null
  private readonly field: HTMLDivElement
  private readonly sparks: Spark[] = []
  private readonly rings: Ring[] = []
  private readonly charTimers: ReturnType<typeof setTimeout>[] = []
  private gen = 0
  private raf = 0
  private fxRaf = 0
  private fxLast = 0
  private hideTimer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly root: HTMLElement,
    private readonly reduced: () => boolean,
  ) {
    this.flash = document.createElement('div')
    this.flash.className = 'cap-flash'
    this.fxCanvas = document.createElement('canvas')
    this.fxCanvas.className = 'cap-fx'
    this.ctx2d = this.fxCanvas.getContext('2d')
    this.field = document.createElement('div')
    this.field.className = 'cap-field'
    this.root.replaceChildren(this.flash, this.fxCanvas, this.field)
  }

  private clearCharTimers(): void {
    for (const tm of this.charTimers.splice(0)) clearTimeout(tm)
  }

  show(ev: SpeechEvent): void {
    const gen = ++this.gen
    clearTimeout(this.hideTimer)
    this.clearCharTimers()
    cancelAnimationFrame(this.raf)

    const pearl = ev.gender === 'f'
    const isReduced = this.reduced()
    this.root.hidden = false
    this.root.className = `${pearl ? 'cap-f' : 'cap-m'} cap-runes${isReduced ? ' cap-still' : ''}`
    this.field.style.setProperty('--v', '0')
    this.field.replaceChildren()

    if (isReduced) {
      const p = document.createElement('p')
      p.className = 'cap-plain'
      p.textContent = ev.text
      this.field.appendChild(p)
      const ms = Math.max(1800, (ev.delay + ev.duration - 0.3) * 1000)
      this.hideTimer = setTimeout(() => {
        if (gen === this.gen) this.fadeOut(gen)
      }, ms)
      return
    }

    this.resizeFx()
    const narrow = innerWidth < 680
    const { beats, speechEnd } = alignBeats(ev.text, ev.duration, ev.delay, ev.envelope)
    if (!beats.length) return
    const positions = pickPositions(beats.length, narrow)

    const sched: Beat[] = beats.map((b, i) => ({
      ...b,
      x: positions[i]!.x,
      y: positions[i]!.y,
      tilt: positions[i]!.tilt,
    }))

    const slots: HTMLSpanElement[] = []
    const charGroups: HTMLSpanElement[][] = sched.map((s, idx) => {
      const slot = document.createElement('span')
      slot.className = `cap-slot${s.accent ? ' accent' : ''}`
      slot.style.setProperty('--x', `${s.x.toFixed(1)}%`)
      slot.style.setProperty('--y', `${s.y.toFixed(1)}%`)
      slot.style.setProperty('--tilt', `${s.tilt.toFixed(1)}deg`)
      slot.style.setProperty('--z', String(s.isLast ? 30 : idx + 2))
      const chars: HTMLSpanElement[] = []
      let ci = 0
      for (const ch of s.word) {
        if (ch === ' ') {
          const sp = document.createElement('span')
          sp.className = 'cap-sp'
          sp.textContent = '\u00A0'
          slot.appendChild(sp)
          continue
        }
        const c = document.createElement('span')
        c.className = 'cap-ch'
        c.textContent = ch
        c.style.setProperty('--r', `${((ci % 2 ? 1 : -1) * (6 + (ci % 3) * 2.5)).toFixed(1)}deg`)
        slot.appendChild(c)
        chars.push(c)
        ci++
      }
      this.field.appendChild(slot)
      slots.push(slot)
      return chars
    })

    // Clamp every slot inside the safe viewport margins so long German words never clip on narrow screens
    const fieldRect = this.field.getBoundingClientRect()
    const padX = Math.max(16, fieldRect.width * 0.04)
    const padY = Math.max(16, fieldRect.height * 0.05)
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i]!
      const r = slot.getBoundingClientRect()
      let shiftX = 0
      let shiftY = 0
      if (r.left < fieldRect.left + padX) shiftX = fieldRect.left + padX - r.left
      else if (r.right > fieldRect.right - padX) shiftX = fieldRect.right - padX - r.right
      if (r.top < fieldRect.top + padY) shiftY = fieldRect.top + padY - r.top
      else if (r.bottom > fieldRect.bottom - padY) shiftY = fieldRect.bottom - padY - r.bottom
      if (shiftX !== 0 || shiftY !== 0) {
        const s = sched[i]!
        const nx = s.x + (shiftX / Math.max(1, fieldRect.width)) * 100
        const ny = s.y + (shiftY / Math.max(1, fieldRect.height)) * 100
        s.x = nx
        s.y = ny
        slot.style.setProperty('--x', `${nx.toFixed(1)}%`)
        slot.style.setProperty('--y', `${ny.toFixed(1)}%`)
      }
    }

    const t0 = performance.now()
    let revealed = 0
    const env = ev.envelope
    const last = sched[sched.length - 1]!
    const exitAt = Math.min(ev.delay + ev.duration - 0.12, Math.max(last.end + 0.55, speechEnd + 0.55))

    const tick = () => {
      if (gen !== this.gen) return
      const elapsed = (performance.now() - t0) / 1000
      if (env) {
        const local = elapsed - ev.delay
        const bin = local >= 0 ? Math.min(env.bins.length - 1, Math.floor(local / env.step)) : -1
        const vol = bin >= 0 ? env.bins[bin]! : 0
        this.field.style.setProperty('--v', vol.toFixed(3))
      }
      while (revealed < sched.length && elapsed >= sched[revealed]!.at) {
        const idx = revealed++
        const s = sched[idx]!
        const slot = slots[idx]!
        const chars = charGroups[idx]!
        for (let j = 0; j < idx; j++) {
          slots[j]!.classList.remove('now')
          if (idx - j >= MAX_VISIBLE) slots[j]!.classList.add('vanish')
          else slots[j]!.classList.add('older')
        }
        slot.classList.add('now')

        const big = s.accent || s.isLast
        const wordMs = Math.max(115, Math.min(420, (s.end - s.at) * 760))
        const stepMs = wordMs / Math.max(1, chars.length)
        chars.forEach((ch, ci) => {
          const tm = setTimeout(() => {
            if (gen !== this.gen) return
            ch.classList.add('in')
            if (ci === 0 || ci === chars.length - 1) {
              const cr = ch.getBoundingClientRect()
              this.spawnBurst(cr.left + cr.width / 2, cr.top + cr.height / 2, pearl, big && ci === chars.length - 1)
            }
          }, Math.round(ci * stepMs))
          this.charTimers.push(tm)
        })
        this.hitFlash(s.x, s.y, big)
      }
      if (elapsed >= exitAt) {
        this.fadeOut(gen)
        return
      }
      this.raf = requestAnimationFrame(tick)
    }
    this.raf = requestAnimationFrame(tick)
  }

  stop(): void {
    const gen = ++this.gen
    clearTimeout(this.hideTimer)
    this.clearCharTimers()
    cancelAnimationFrame(this.raf)
    if (this.root.hidden) return
    this.root.classList.add('cap-exit')
    this.hideTimer = setTimeout(() => {
      if (gen !== this.gen) return
      this.root.hidden = true
      this.root.className = ''
      this.field.replaceChildren()
    }, 320)
  }

  private fadeOut(gen: number): void {
    this.clearCharTimers()
    this.root.classList.add('cap-exit')
    this.hideTimer = setTimeout(() => {
      if (gen !== this.gen) return
      this.root.hidden = true
      this.root.className = ''
      this.field.replaceChildren()
    }, 620)
  }

  private hitFlash(xPct: number, yPct: number, big: boolean): void {
    this.flash.style.setProperty('--fx', `${xPct.toFixed(1)}%`)
    this.flash.style.setProperty('--fy', `${yPct.toFixed(1)}%`)
    this.flash.classList.remove('hit')
    void this.flash.offsetWidth
    this.flash.classList.add('hit')
    this.field.classList.remove('jolt', 'jolt-big')
    void this.field.offsetWidth
    this.field.classList.add(big ? 'jolt-big' : 'jolt')
  }

  private resizeFx(): void {
    const dpr = Math.min(devicePixelRatio || 1, 2)
    this.fxCanvas.width = Math.max(1, Math.round(innerWidth * dpr))
    this.fxCanvas.height = Math.max(1, Math.round(innerHeight * dpr))
    this.ctx2d?.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  private spawnBurst(x: number, y: number, pearl: boolean, big: boolean): void {
    if (!this.ctx2d) return
    this.rings.push({ x, y, r: 8, maxR: big ? 175 : 85, age: 0, life: big ? 0.5 : 0.32, pearl, big })
    const count = big ? 28 : 10
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2
      const spd = (big ? 115 : 62) + Math.random() * (big ? 260 : 130)
      this.sparks.push({
        x: x + (Math.random() - 0.5) * 32,
        y: y + (Math.random() - 0.5) * 14,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - (big ? 65 : 28),
        size: (big ? 2.3 : 1.4) + Math.random() * (big ? 3.8 : 2.1),
        life: 0.46 + Math.random() * 0.7,
        age: 0,
        pearl,
      })
    }
    if (!this.fxRaf) {
      this.fxLast = performance.now()
      this.fxRaf = requestAnimationFrame(this.drawFx)
    }
  }

  private readonly drawFx = (now: number): void => {
    const ctx = this.ctx2d
    if (!ctx) return
    // the first picture may carry an earlier time than the call that asked for it
    const dt = Math.min(0.05, Math.max(0, (now - this.fxLast) / 1000))
    this.fxLast = now
    ctx.clearRect(0, 0, innerWidth, innerHeight)

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const rg = this.rings[i]!
      rg.age += dt
      if (rg.age >= rg.life) {
        this.rings.splice(i, 1)
        continue
      }
      const u = rg.age / rg.life
      const rad = rg.r + (rg.maxR - rg.r) * (1 - (1 - u) ** 3)
      ctx.globalAlpha = (1 - u) * (rg.big ? 0.65 : 0.38)
      ctx.strokeStyle = rg.pearl ? '#ffe8cf' : '#ff8c38'
      ctx.lineWidth = (rg.big ? 4.0 : 2.0) * (1 - u) + 0.5
      ctx.beginPath()
      ctx.arc(rg.x, rg.y, rad, 0, Math.PI * 2)
      ctx.stroke()
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const p = this.sparks[i]!
      p.age += dt
      if (p.age >= p.life) {
        this.sparks.splice(i, 1)
        continue
      }
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vx *= Math.exp(-dt * 1.5)
      p.vy -= 26 * dt
      const u = 1 - p.age / p.life
      ctx.globalAlpha = Math.min(1, p.age * 10) * u * u
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 2.4)
      if (p.pearl) {
        g.addColorStop(0, '#ffffff')
        g.addColorStop(0.45, '#ffe0b8')
        g.addColorStop(1, 'rgba(220,140,80,0)')
      } else {
        g.addColorStop(0, '#fff7d6')
        g.addColorStop(0.4, '#ff7d26')
        g.addColorStop(1, 'rgba(200,30,5,0)')
      }
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.size * 2.4, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    if (this.rings.length || this.sparks.length) this.fxRaf = requestAnimationFrame(this.drawFx)
    else this.fxRaf = 0
  }
}
