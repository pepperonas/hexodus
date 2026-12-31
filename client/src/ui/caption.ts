import type { SpeechEvent } from '../audio.ts'

const ACCENT_RE =
  /(glut|lava|abgrund|feuer|feuersee|hexodus|onyx|perle|perlen|zischen|tiefe|basalt|asche|verderben|schmelze|flammen|tragisch|gnadenlos|vergessen|erbarmen|dunkel|herrscht|triumphiert|brett|finsternis|untergang)/i

const GLUE = new Set([
  'in', 'die', 'der', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer',
  'im', 'am', 'an', 'auf', 'für', 'zu', 'mit', 'von', 'und', 'oder', 'nicht', 'so', 'wie',
  'bei', 'über', 'gegen', 'du', 'dich', 'dir', 'ist', 'war', 'hat', 'wird', 'nur', 'noch',
  'mehr', 'bis', 'als', 'hier', 'da', 'es', 'sie', 'er', 'ihn', 'ihm', 'ihr', 'sich', 'man',
])

const SLOTS = [
  { x: 27, y: 24, tilt: -6.5 },
  { x: 73, y: 26, tilt: 5.8 },
  { x: 25, y: 74, tilt: 4.5 },
  { x: 75, y: 72, tilt: -5.5 },
  { x: 50, y: 20, tilt: -2.2 },
  { x: 23, y: 49, tilt: -6.8 },
  { x: 77, y: 48, tilt: 6.2 },
  { x: 50, y: 79, tilt: 2.8 },
  { x: 35, y: 36, tilt: -4.0 },
  { x: 65, y: 63, tilt: 4.0 },
] as const

interface Beat {
  word: string
  at: number
  accent: boolean
  isLast: boolean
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
  if (words.length <= 4) return words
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
  return Math.max(1.2, sylls * 0.95 + clean.length * 0.08)
}

function pauseAfter(w: string): number {
  if (w.endsWith('…')) return 2.4
  if (/[.!?]$/.test(w)) return 2.1
  if (/[,;:]$/.test(w)) return 1.1
  return 0
}

function pickPositions(count: number, narrow: boolean): { x: number; y: number; tilt: number }[] {
  const minX = narrow ? 30 : 20
  const maxX = narrow ? 70 : 80
  const clampX = (v: number) => Math.max(minX, Math.min(maxX, v))
  if (count === 1) return [{ x: 50, y: 50, tilt: 0 }]
  if (count === 2) {
    return [
      { x: clampX(33), y: 32, tilt: -5.5 },
      { x: clampX(62), y: 60, tilt: 4.0 },
    ]
  }
  if (count === 3) {
    return [
      { x: clampX(28), y: 26, tilt: -6.5 },
      { x: clampX(72), y: 33, tilt: 5.5 },
      { x: 50, y: 60, tilt: -2.0 },
    ]
  }
  if (count === 4) {
    return [
      { x: clampX(27), y: 24, tilt: -6.5 },
      { x: clampX(73), y: 29, tilt: 5.5 },
      { x: clampX(29), y: 74, tilt: 4.5 },
      { x: 52, y: 52, tilt: -2.2 },
    ]
  }
  const pool = [...SLOTS]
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
      x: clampX(s.x + (Math.random() - 0.5) * 6),
      y: Math.max(20, Math.min(80, s.y + (Math.random() - 0.5) * 6)),
      tilt: s.tilt + (Math.random() - 0.5) * 2.4,
    })
  }
  out.push({ x: 50, y: 52, tilt: (Math.random() - 0.5) * 3.6 })
  return out
}

const STYLES = ['cap-sanctuary', 'cap-runes', 'cap-chronik', 'cap-inschrift'] as const
type CapStyle = (typeof STYLES)[number]

/**
 * Expressive BAM! BAM! BAM! kinetic typography synchronized to the diabolical voice lines,
 * rotating without immediate repeats across all four banger styles:
 * - Diablo Sanctuary (Cinzel Decorative) · Runen der Tiefe (Uncial Antiqua)
 * - Schwarze Chronik (Pirata One) · Geschmolzene Inschrift (Cormorant Garamond Italic)
 * Onyx (male) renders in molten crimson-gold; Pearl (female) in luminous ivory-amber.
 * Canvas particles and rAF loop run only while a caption is active (0% idle CPU).
 */
export class Caption {
  private readonly flash: HTMLDivElement
  private readonly fxCanvas: HTMLCanvasElement
  private readonly ctx2d: CanvasRenderingContext2D | null
  private readonly field: HTMLDivElement
  private readonly sparks: Spark[] = []
  private readonly rings: Ring[] = []
  private styleBag: CapStyle[] = []
  private lastStyle: CapStyle | null = null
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

  private nextStyle(): CapStyle {
    if (!this.styleBag.length) {
      this.styleBag = [...STYLES]
      for (let i = this.styleBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1))
        const tmp = this.styleBag[i]!
        this.styleBag[i] = this.styleBag[j]!
        this.styleBag[j] = tmp
      }
      if (this.lastStyle && this.styleBag[this.styleBag.length - 1] === this.lastStyle) {
        const tmp = this.styleBag[0]!
        this.styleBag[0] = this.styleBag[this.styleBag.length - 1]!
        this.styleBag[this.styleBag.length - 1] = tmp
      }
    }
    const picked = this.styleBag.pop()!
    this.lastStyle = picked
    return picked
  }

  show(ev: SpeechEvent): void {
    const gen = ++this.gen
    clearTimeout(this.hideTimer)
    cancelAnimationFrame(this.raf)

    const pearl = ev.gender === 'f'
    const isReduced = this.reduced()
    const style = this.nextStyle()
    this.root.hidden = false
    this.root.className = `${pearl ? 'cap-f' : 'cap-m'} ${style}${isReduced ? ' cap-still' : ''}`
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
    const beats = buildBeats(ev.text)
    const lead = 0.34
    const tail = 1.42
    const speechSpan = Math.max(1.0, ev.duration - lead - tail)
    const weights = beats.map((w) => wordWeight(w) + pauseAfter(w))
    const sum = weights.reduce((a, b) => a + b, 0)
    const positions = pickPositions(beats.length, narrow)

    let cursor = ev.delay + lead
    const sched: Beat[] = beats.map((word, i) => {
      const at = cursor
      cursor += (weights[i]! / sum) * speechSpan
      const isLast = i === beats.length - 1
      const accent = ACCENT_RE.test(word) || isLast
      const pos = positions[i]!
      return { word, at, accent, isLast, x: pos.x, y: pos.y, tilt: pos.tilt }
    })

    const spans: HTMLSpanElement[] = sched.map((s, idx) => {
      const slot = document.createElement('span')
      slot.className = 'cap-slot'
      slot.style.setProperty('--x', `${s.x.toFixed(1)}%`)
      slot.style.setProperty('--y', `${s.y.toFixed(1)}%`)
      slot.style.setProperty('--tilt', `${s.tilt.toFixed(1)}deg`)
      slot.style.setProperty('--z', String(s.isLast ? 30 : idx + 2))
      const sp = document.createElement('span')
      sp.className = `cap-w${s.accent ? ' accent' : ''}`
      sp.textContent = s.word
      sp.style.setProperty('--rot', `${((idx % 2 ? 1 : -1) * (4 + (idx % 3) * 3)).toFixed(1)}deg`)
      slot.appendChild(sp)
      this.field.appendChild(slot)
      return sp
    })

    const t0 = performance.now()
    let revealed = 0
    const exitAt = Math.max(sched[sched.length - 1]!.at + 1.35, ev.delay + ev.duration - 0.5)

    const tick = () => {
      if (gen !== this.gen) return
      const elapsed = (performance.now() - t0) / 1000
      while (revealed < sched.length && elapsed >= sched[revealed]!.at) {
        const idx = revealed++
        const sp = spans[idx]!
        const s = sched[idx]!
        for (let j = 0; j < idx; j++) {
          spans[j]!.classList.remove('now')
          spans[j]!.classList.add('older')
        }
        sp.classList.add('in', 'now')

        const r = sp.getBoundingClientRect()
        const cx = r.left + r.width / 2
        const cy = r.top + r.height / 2
        const big = s.accent || s.isLast
        this.spawnBurst(cx, cy, pearl, big)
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
    this.rings.push({ x, y, r: 8, maxR: big ? 185 : 100, age: 0, life: big ? 0.52 : 0.36, pearl, big })
    const count = big ? 32 : 14
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2
      const spd = (big ? 120 : 70) + Math.random() * (big ? 280 : 155)
      this.sparks.push({
        x: x + (Math.random() - 0.5) * 42,
        y: y + (Math.random() - 0.5) * 18,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - (big ? 70 : 32),
        size: (big ? 2.4 : 1.6) + Math.random() * (big ? 4.0 : 2.4),
        life: 0.52 + Math.random() * 0.78,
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
      ctx.globalAlpha = (1 - u) * (rg.big ? 0.68 : 0.44)
      ctx.strokeStyle = rg.pearl ? '#ffe8cf' : '#ff8c38'
      ctx.lineWidth = (rg.big ? 4.2 : 2.2) * (1 - u) + 0.5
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
