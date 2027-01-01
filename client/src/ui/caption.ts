import type { SpeechEvent } from '../audio.ts'

const ACCENT_RE =
  /(glut|lava|abgrund|feuer|feuersee|hexodus|onyx|perle|perlen|zischen|tiefe|basalt|asche|verderben|schmelze|flammen|tragisch|gnadenlos|vergessen|erbarmen|dunkel|herrscht|triumphiert|brett|finsternis|untergang)/i

const GLUE = new Set([
  'in', 'die', 'der', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer',
  'im', 'am', 'an', 'auf', 'für', 'zu', 'mit', 'von', 'und', 'oder', 'nicht', 'so', 'wie',
  'bei', 'über', 'gegen', 'du', 'dich', 'dir', 'ist', 'war', 'hat', 'wird', 'nur', 'noch',
  'mehr', 'bis', 'als', 'hier', 'da', 'es', 'sie', 'er', 'ihn', 'ihm', 'ihr', 'sich', 'man',
])

/** Flank positions around the central falling marble so the dive & splash stay unobstructed; climax lands dead center. */
const FLANK_SLOTS = [
  { x: 24, y: 22, tilt: -5.5 },
  { x: 76, y: 23, tilt: 5.0 },
  { x: 23, y: 76, tilt: 4.0 },
  { x: 77, y: 75, tilt: -4.8 },
  { x: 50, y: 18, tilt: -1.8 },
  { x: 21, y: 48, tilt: -5.8 },
  { x: 79, y: 49, tilt: 5.4 },
  { x: 50, y: 81, tilt: 2.2 },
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
  const minX = narrow ? 32 : 20
  const maxX = narrow ? 68 : 80
  const clampX = (v: number) => Math.max(minX, Math.min(maxX, v))
  if (count === 1) return [{ x: 50, y: 50, tilt: 0 }]
  if (count === 2) {
    return [
      { x: clampX(30), y: 27, tilt: -4.8 },
      { x: 50, y: 60, tilt: 2.2 },
    ]
  }
  if (count === 3) {
    return [
      { x: clampX(26), y: 24, tilt: -5.5 },
      { x: clampX(74), y: 29, tilt: 4.8 },
      { x: 50, y: 62, tilt: -1.6 },
    ]
  }
  if (count === 4) {
    return [
      { x: clampX(25), y: 22, tilt: -5.5 },
      { x: clampX(75), y: 26, tilt: 4.8 },
      { x: clampX(27), y: 76, tilt: 3.8 },
      { x: 50, y: 55, tilt: -1.8 },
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
  out.push({ x: 50, y: 56, tilt: (Math.random() - 0.5) * 3.0 })
  return out
}

const STYLES = ['cap-sanctuary', 'cap-runes', 'cap-chronik', 'cap-inschrift'] as const
type CapStyle = (typeof STYLES)[number]

/** Maximum simultaneously visible beats before older ones burn away cleanly (keeps long quotes uncluttered). */
const MAX_VISIBLE = 4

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
    const lead = 0.32
    const tail = 1.38
    const speechSpan = Math.max(0.95, ev.duration - lead - tail)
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

    const slots: HTMLSpanElement[] = []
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
      sp.style.setProperty('--rot', `${((idx % 2 ? 1 : -1) * (3.5 + (idx % 3) * 2.5)).toFixed(1)}deg`)
      slot.appendChild(sp)
      this.field.appendChild(slot)
      slots.push(slot)
      return sp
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
    const exitAt = Math.max(sched[sched.length - 1]!.at + 1.15, ev.delay + ev.duration - 0.65)

    const tick = () => {
      if (gen !== this.gen) return
      const elapsed = (performance.now() - t0) / 1000
      while (revealed < sched.length && elapsed >= sched[revealed]!.at) {
        const idx = revealed++
        const sp = spans[idx]!
        const s = sched[idx]!
        for (let j = 0; j < idx; j++) {
          spans[j]!.classList.remove('now')
          if (idx - j >= MAX_VISIBLE) slots[j]!.classList.add('vanish')
          else spans[j]!.classList.add('older')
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
    this.rings.push({ x, y, r: 8, maxR: big ? 175 : 95, age: 0, life: big ? 0.5 : 0.34, pearl, big })
    const count = big ? 28 : 12
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2
      const spd = (big ? 115 : 68) + Math.random() * (big ? 260 : 145)
      this.sparks.push({
        x: x + (Math.random() - 0.5) * 40,
        y: y + (Math.random() - 0.5) * 16,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - (big ? 65 : 30),
        size: (big ? 2.3 : 1.5) + Math.random() * (big ? 3.8 : 2.3),
        life: 0.5 + Math.random() * 0.72,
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
      ctx.globalAlpha = (1 - u) * (rg.big ? 0.65 : 0.4)
      ctx.strokeStyle = rg.pearl ? '#ffe8cf' : '#ff8c38'
      ctx.lineWidth = (rg.big ? 4.0 : 2.1) * (1 - u) + 0.5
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
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 2.4, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1

    if (this.rings.length || this.sparks.length) this.fxRaf = requestAnimationFrame(this.drawFx)
    else this.fxRaf = 0
  }
}
