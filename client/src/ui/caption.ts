import type { SpeechEnvelope, SpeechEvent } from '../audio.ts'

const ACCENT_RE =
  /(glut|lava|abgrund|feuer|feuersee|hexodus|onyx|perle|perlen|zischen|tiefe|basalt|asche|verderben|schmelze|flammen|tragisch|gnadenlos|vergessen|erbarmen|dunkel|herrscht|triumphiert|brett|finsternis|untergang|geschmolzen|heiß|beendet|schwerkraft|weg|abyss|ember|embers|fire|pearl|pearls|hiss|depths|deep|ash|ashes|ruin|doom|melt|melted|molten|flame|flames|tragic|mercy|merciless|forgotten|dark|darkness|rules|reigns|triumphs|board|shadow|shadows|gravity|gone|rim|edge|heat|smoke|sparks|burn|burned|eternity|throne|crumbles|swallows|swallowed|cold|hot|final|verdict|victory|prevails|endures)/i

const GLUE = new Set([
  'in', 'die', 'der', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer',
  'im', 'am', 'an', 'auf', 'für', 'zu', 'mit', 'von', 'und', 'oder', 'nicht', 'so', 'wie',
  'bei', 'über', 'gegen', 'du', 'dich', 'dir', 'ist', 'war', 'hat', 'wird', 'nur', 'noch',
  'mehr', 'bis', 'als', 'hier', 'da', 'es', 'sie', 'er', 'ihn', 'ihm', 'ihr', 'sich', 'man',
  'the', 'a', 'an', 'of', 'to', 'for', 'by', 'with', 'from', 'on', 'at', 'into', 'onto',
  'over', 'off', 'out', 'up', 'and', 'or', 'but', 'not', 'no', 'as', 'if', 'is', 'are',
  'was', 'were', 'be', 'has', 'have', 'will', 'just', 'still', 'only', 'too', 'one', 'all',
  'that', 'this', 'it', 'its', 'you', 'your', 'me', 'my', 'we', 'us', 'our', 'he', 'she',
  'they', 'who', 'what', 'how', 'here', 'there', 'now', 'then',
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

/** Razor-sharp forged-steel velocity spark streak. */
interface Streak {
  x: number
  y: number
  vx: number
  vy: number
  width: number
  tail: number
  life: number
  age: number
  pearl: boolean
  twinkle: number
}

/** Tumbling angular obsidian/basalt rock shard with glowing fractured rim. */
interface Shard {
  x: number
  y: number
  vx: number
  vy: number
  rot: number
  vrot: number
  pts: readonly (readonly [number, number])[]
  life: number
  age: number
  pearl: boolean
}

/** Jagged lava fracture line radiating briefly from heavy impacts. */
interface Crack {
  segs: readonly (readonly [number, number])[]
  age: number
  life: number
  width: number
  pearl: boolean
}

/** 3D-tumbling glowing ember ash flake rising in thermal updraft. */
interface Ash {
  x: number
  y: number
  vx: number
  vy: number
  sway: number
  freq: number
  phase: number
  flip: number
  vflip: number
  rot: number
  sz: number
  life: number
  age: number
  pearl: boolean
  emberness: number
}

/** Sharp horizontal anamorphic forge flare on climax / accent strikes. */
interface Flare {
  x: number
  y: number
  w: number
  h: number
  age: number
  life: number
  pearl: boolean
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
 * Letter-by-letter forged runes (Runen-Schmiede) in Pirata One synchronized to the real
 * voice loudness envelope and speech pauses, paired with Amboss-Inferno FX:
 * - Forged-steel velocity streaks on every rune strike
 * - Tumbling obsidian/basalt shards, jagged lava cracks, and horizontal forge flare on accent/climax hits
 * - 3D-tumbling ember ash flakes drifting upward in the afterglow
 * Canvas particles and rAF loop run only while a caption or particle is active (0% idle CPU).
 */
export class Caption {
  private readonly flash: HTMLDivElement
  private readonly fxCanvas: HTMLCanvasElement
  private readonly ctx2d: CanvasRenderingContext2D | null
  private readonly field: HTMLDivElement
  private readonly streaks: Streak[] = []
  private readonly shards: Shard[] = []
  private readonly cracks: Crack[] = []
  private readonly ashes: Ash[] = []
  private readonly flares: Flare[] = []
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
    this.root.replaceChildren(this.flash, this.field, this.fxCanvas)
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

    // Auto-scale oversized multi-word beats and clamp every slot inside safe viewport margins
    const fieldRect = this.field.getBoundingClientRect()
    const padX = Math.max(14, fieldRect.width * 0.035)
    const padY = Math.max(16, fieldRect.height * 0.045)
    const availW = Math.max(120, fieldRect.width - padX * 2)
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i]!
      let r = slot.getBoundingClientRect()
      const trueW = Math.max(r.width, slot.scrollWidth)
      if (trueW > availW) {
        slot.style.setProperty('--fit', (availW / trueW).toFixed(3))
        r = slot.getBoundingClientRect()
      }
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
              this.spawnAnvilInferno(cr.left + cr.width / 2, cr.top + cr.height / 2, pearl, big && ci === chars.length - 1)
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

  /** Amboss-Inferno combo: forged-steel streaks + basalt shards & cracks on big hits + rising ember ash. */
  private spawnAnvilInferno(x: number, y: number, pearl: boolean, big: boolean): void {
    if (!this.ctx2d) return

    // 1. Razor-sharp forged-steel velocity streaks
    const streakCount = big ? 24 : 9
    for (let i = 0; i < streakCount; i++) {
      const a = Math.random() * Math.PI * 2
      const spd = (big ? 230 : 135) + Math.random() * (big ? 480 : 250)
      this.streaks.push({
        x: x + (Math.random() - 0.5) * 16,
        y: y + (Math.random() - 0.5) * 12,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - (big ? 125 : 70),
        width: (big ? 1.5 : 1.0) + Math.random() * 1.3,
        tail: 0.044 + Math.random() * 0.038,
        life: 0.34 + Math.random() * 0.46,
        age: 0,
        pearl,
        twinkle: Math.random() * 12,
      })
    }

    // 2. Heavy impacts: horizontal anamorphic forge flare + tumbling obsidian shards + jagged lava cracks
    if (big) {
      this.flares.push({ x, y, w: 250, h: 9.5, age: 0, life: 0.28, pearl })

      const shardCount = 10
      for (let i = 0; i < shardCount; i++) {
        const a = Math.random() * Math.PI * 2
        const spd = 115 + Math.random() * 255
        const verts = 4 + (Math.random() < 0.45 ? 1 : 0)
        const sz = 4.2 + Math.random() * 5.8
        const pts: [number, number][] = []
        for (let k = 0; k < verts; k++) {
          const va = (k / verts) * Math.PI * 2 + (Math.random() - 0.5) * 0.5
          const vr = sz * (0.55 + Math.random() * 0.65)
          pts.push([Math.cos(va) * vr, Math.sin(va) * vr])
        }
        this.shards.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd - 105,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 14,
          pts,
          life: 0.52 + Math.random() * 0.56,
          age: 0,
          pearl,
        })
      }

      const crackBranches = 5
      for (let b = 0; b < crackBranches; b++) {
        const a = (b / crackBranches) * Math.PI * 2 + (Math.random() - 0.5) * 0.6
        const len = 85 + Math.random() * 60
        const segs: [number, number][] = [[x, y]]
        const steps = 4
        for (let s = 1; s <= steps; s++) {
          const t = s / steps
          const jitter = (Math.random() - 0.5) * 20
          segs.push([x + Math.cos(a) * len * t - Math.sin(a) * jitter, y + Math.sin(a) * len * t + Math.cos(a) * jitter])
        }
        this.cracks.push({ segs, age: 0, life: 0.34, width: 2.3, pearl })
      }
    }

    // 3. Organic 3D-tumbling ember ash flakes drifting upward in thermal turbulence
    const ashCount = big ? 11 : 3
    for (let i = 0; i < ashCount; i++) {
      this.ashes.push({
        x: x + (Math.random() - 0.5) * (big ? 60 : 26),
        y: y + (Math.random() - 0.5) * 20,
        vx: (Math.random() - 0.5) * 52,
        vy: -(38 + Math.random() * (big ? 105 : 62)),
        sway: 16 + Math.random() * 32,
        freq: 2.2 + Math.random() * 3.4,
        phase: Math.random() * Math.PI * 2,
        flip: Math.random() * Math.PI * 2,
        vflip: (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 7),
        rot: Math.random() * Math.PI * 2,
        sz: (big ? 4.2 : 2.8) + Math.random() * 4.8,
        life: 0.85 + Math.random() * 1.05,
        age: 0,
        pearl,
        emberness: 0.55 + Math.random() * 0.45,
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

    // Additive forge layer: horizontal flares, forged-steel streaks, volcanic cracks
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'

    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i]!
      f.age += dt
      if (f.age >= f.life) {
        this.flares.splice(i, 1)
        continue
      }
      const u = f.age / f.life
      const w = f.w * (0.45 + 0.85 * Math.sin(u * Math.PI * 0.65))
      const h = Math.max(0.8, f.h * (1 - u))
      const alpha = (1 - u) * (1 - u)
      const g = ctx.createLinearGradient(f.x - w, f.y, f.x + w, f.y)
      if (f.pearl) {
        g.addColorStop(0, 'rgba(255,235,210,0)')
        g.addColorStop(0.45, `rgba(255,244,230,${alpha * 0.7})`)
        g.addColorStop(0.5, `rgba(255,255,255,${alpha})`)
        g.addColorStop(0.55, `rgba(255,244,230,${alpha * 0.7})`)
        g.addColorStop(1, 'rgba(255,235,210,0)')
      } else {
        g.addColorStop(0, 'rgba(255,90,15,0)')
        g.addColorStop(0.42, `rgba(255,140,42,${alpha * 0.75})`)
        g.addColorStop(0.5, `rgba(255,250,224,${alpha})`)
        g.addColorStop(0.58, `rgba(255,140,42,${alpha * 0.75})`)
        g.addColorStop(1, 'rgba(255,90,15,0)')
      }
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.ellipse(f.x, f.y, w, h, 0, 0, Math.PI * 2)
      ctx.fill()
    }

    ctx.lineCap = 'round'
    for (let i = this.streaks.length - 1; i >= 0; i--) {
      const p = this.streaks[i]!
      p.age += dt
      if (p.age >= p.life) {
        this.streaks.splice(i, 1)
        continue
      }
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.vx *= Math.exp(-dt * 2.1)
      p.vy = p.vy * Math.exp(-dt * 1.4) + 520 * dt
      const u = 1 - p.age / p.life
      const flick = 0.72 + 0.28 * Math.sin(p.age * 42 + p.twinkle)
      const tx = p.x - p.vx * p.tail
      const ty = p.y - p.vy * p.tail
      const g = ctx.createLinearGradient(tx, ty, p.x, p.y)
      if (p.pearl) {
        g.addColorStop(0, 'rgba(220,145,85,0)')
        g.addColorStop(0.55, `rgba(255,222,185,${u * 0.75 * flick})`)
        g.addColorStop(1, `rgba(255,255,255,${u * flick})`)
      } else {
        g.addColorStop(0, 'rgba(180,25,4,0)')
        g.addColorStop(0.5, `rgba(255,105,22,${u * 0.85 * flick})`)
        g.addColorStop(1, `rgba(255,248,210,${u * flick})`)
      }
      ctx.strokeStyle = g
      ctx.lineWidth = p.width * (0.45 + 0.65 * u)
      ctx.beginPath()
      ctx.moveTo(tx, ty)
      ctx.lineTo(p.x, p.y)
      ctx.stroke()
    }

    ctx.lineJoin = 'miter'
    for (let i = this.cracks.length - 1; i >= 0; i--) {
      const b = this.cracks[i]!
      b.age += dt
      if (b.age >= b.life) {
        this.cracks.splice(i, 1)
        continue
      }
      const u = 1 - b.age / b.life
      ctx.beginPath()
      for (let k = 0; k < b.segs.length; k++) {
        const [sx, sy] = b.segs[k]!
        if (k === 0) ctx.moveTo(sx, sy)
        else ctx.lineTo(sx, sy)
      }
      ctx.strokeStyle = b.pearl ? `rgba(255,215,170,${u * 0.55})` : `rgba(255,82,16,${u * 0.65})`
      ctx.lineWidth = b.width * 3.0 * u
      ctx.stroke()
      ctx.strokeStyle = b.pearl ? `rgba(255,255,255,${u})` : `rgba(255,246,214,${u})`
      ctx.lineWidth = Math.max(0.7, b.width * u)
      ctx.stroke()
    }
    ctx.restore()

    // Physical layer: tumbling obsidian/basalt shards & glowing ember ash flakes
    for (let i = this.shards.length - 1; i >= 0; i--) {
      const s = this.shards[i]!
      s.age += dt
      if (s.age >= s.life) {
        this.shards.splice(i, 1)
        continue
      }
      s.x += s.vx * dt
      s.y += s.vy * dt
      s.vx *= Math.exp(-dt * 1.1)
      s.vy += 460 * dt
      s.rot += s.vrot * dt
      const u = 1 - s.age / s.life
      ctx.save()
      ctx.translate(s.x, s.y)
      ctx.rotate(s.rot)
      ctx.globalAlpha = Math.min(1, u * 1.5)
      ctx.beginPath()
      for (let k = 0; k < s.pts.length; k++) {
        const [px, py] = s.pts[k]!
        if (k === 0) ctx.moveTo(px, py)
        else ctx.lineTo(px, py)
      }
      ctx.closePath()
      ctx.fillStyle = s.pearl ? '#2b201b' : '#160d0b'
      ctx.fill()
      ctx.strokeStyle = s.pearl
        ? `rgba(255,232,202,${0.35 + 0.65 * u})`
        : `rgba(255,${Math.round(90 + 115 * u)},${Math.round(18 + 60 * u)},${0.4 + 0.6 * u})`
      ctx.lineWidth = 1.4
      ctx.stroke()
      ctx.restore()
    }

    for (let i = this.ashes.length - 1; i >= 0; i--) {
      const a = this.ashes[i]!
      a.age += dt
      if (a.age >= a.life) {
        this.ashes.splice(i, 1)
        continue
      }
      const swayV = Math.cos(a.age * a.freq + a.phase) * a.sway
      a.x += (a.vx + swayV) * dt
      a.y += a.vy * dt
      a.vx *= Math.exp(-dt * 1.8)
      a.flip += a.vflip * dt
      a.rot += dt * 1.6
      const u = 1 - a.age / a.life
      const cosF = Math.cos(a.flip)
      const hot = (0.5 + 0.5 * Math.sin(a.age * 9 + a.phase)) * a.emberness * u
      ctx.save()
      ctx.translate(a.x, a.y)
      ctx.rotate(a.rot)
      ctx.scale(1, Math.max(0.18, Math.abs(cosF)))
      ctx.globalAlpha = Math.min(1, a.age * 6) * u
      ctx.beginPath()
      ctx.moveTo(-a.sz, -a.sz * 0.25)
      ctx.lineTo(a.sz * 0.2, -a.sz * 0.65)
      ctx.lineTo(a.sz, a.sz * 0.15)
      ctx.lineTo(-a.sz * 0.15, a.sz * 0.6)
      ctx.closePath()
      if (a.pearl) {
        ctx.fillStyle = hot > 0.32 ? `rgba(255,240,218,${0.8 + hot * 0.2})` : '#3b2e28'
      } else {
        ctx.fillStyle = hot > 0.28 ? `rgb(255,${Math.round(95 + hot * 135)},${Math.round(20 + hot * 80)})` : '#26140f'
      }
      ctx.fill()
      ctx.restore()
    }

    if (this.streaks.length || this.shards.length || this.cracks.length || this.ashes.length || this.flares.length) {
      this.fxRaf = requestAnimationFrame(this.drawFx)
    } else {
      this.fxRaf = 0
    }
  }
}
