import { BLACK, CELLS, cellAt, OFF, RING, startBoard, WHITE, type Color, type Layout } from '../../shared/game/index.ts'
import { t, type Key } from './i18n.ts'
import type { Mark, Stage } from './render/stage.ts'
import { options } from './select.ts'
import { h } from './ui/dom.ts'

export const STOP = Symbol('stop')
/** "E5" → cell: rows A (near) to I (far), columns 1–9, as in the rule books. */
export const at = (n: string): number => cellAt(Number(n[1]) - 5, 4 - 'ABCDEFGHI'.indexOf(n[0]!))
const list = (s: string): number[] => (s ? s.split(' ').map(at) : [])

/** What a chapter's little film can do. Every step ends the film when the chapter is left. */
export class Script {
  board = new Uint8Array(CELLS + 1)
  private tags: { el: HTMLElement; cell: number; up: number }[] = []
  private hand: HTMLElement | null = null
  private alive = true
  private raf = 0

  constructor(private readonly stage: Stage, private readonly layer: HTMLElement, private readonly noteEl: HTMLElement, readonly pips: HTMLElement) {
    const tick = () => {
      if (!this.alive) return
      this.raf = requestAnimationFrame(tick)
      for (const g of this.tags) {
        const p = stage.screen(g.cell)
        g.el.style.translate = `${p.x.toFixed(1)}px ${(p.y - g.up).toFixed(1)}px`
      }
    }
    tick()
  }
  stop(): void {
    this.alive = false
    cancelAnimationFrame(this.raf)
    this.layer.replaceChildren()
    this.stage.setMarks([])
    this.stage.setGhosts([])
    this.stage.setSelected([])
  }
  async wait(ms: number): Promise<void> {
    await new Promise((ok) => setTimeout(ok, ms))
    if (!this.alive) throw STOP
  }
  /** Sets the board; `quiet`: it simply stands there. */
  put(black: string, white = ''): void {
    this.board.fill(0)
    for (const c of list(black)) this.board[c] = BLACK
    for (const c of list(white)) this.board[c] = WHITE
    this.show(this.board)
  }
  show(b: Uint8Array): void {
    this.board = b.slice()
    this.stage.setBoard(this.board)
    this.marks([])
    this.stage.setGhosts([])
  }
  marks(m: Mark[]): void {
    this.stage.setMarks(m)
  }
  mark(cells: string | number[], kind: Mark['kind']): void {
    this.marks((typeof cells === 'string' ? list(cells) : cells).map((cell) => ({ cell, kind })))
  }
  note(k: Key | null, good?: boolean): void {
    this.noteEl.textContent = k ? t(k) : ''
    this.noteEl.className = `note ${good === undefined ? '' : good ? 'yes' : 'no'}`
    if (k) this.noteEl.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: this.stage.reduced ? 1 : 260, easing: 'ease-out' })
  }
  tag(text: string, cell: string | number, tone: 'plain' | 'yes' | 'no' = 'plain', up = 34): void {
    const el = h('span', { class: `tag ${tone}` }, text)
    this.layer.append(el)
    this.tags.push({ el, cell: typeof cell === 'string' ? at(cell) : cell, up })
  }
  untag(): void {
    for (const g of this.tags.splice(0)) g.el.remove()
  }
  /** The finger glides to a cell and, with `tap`, presses it. */
  async finger(cell: string | null, tap = true, ms = 650): Promise<void> {
    if (!cell) {
      this.hand?.remove()
      this.hand = null
      return
    }
    const p = this.stage.screen(at(cell))
    if (!this.hand) {
      this.hand = h('span', { class: 'finger' })
      this.layer.append(this.hand)
      this.hand.style.translate = `${p.x + 60}px ${p.y + 90}px`
      await this.wait(30)
    }
    this.hand.style.transitionDuration = `${ms}ms`
    this.hand.style.translate = `${p.x}px ${p.y}px`
    await this.wait(ms + 40)
    if (tap) await this.press()
  }
  private async press(): Promise<void> {
    this.hand?.classList.add('press')
    await this.wait(260)
    this.hand?.classList.remove('press')
  }
  hold(on: boolean): void {
    this.hand?.classList.toggle('press', on)
  }
  /** Lifts marbles as if chosen and shows where they may go. */
  choose(cells: string, dir?: number): void {
    const sel = list(cells)
    this.stage.setSelected(sel)
    const o = dir === undefined ? undefined : options(this.board, this.board[sel[0]!] as Color, sel).find((x) => x.dir === dir)
    const m: Mark[] = sel.map((cell) => ({ cell, kind: 'select' }))
    if (o) {
      for (const cell of o.effect.pushed.length ? [o.effect.own.at(-1)!.to] : o.effect.inline ? [o.effect.own.at(-1)!.to] : o.cells) m.push({ cell, kind: o.effect.pushed.length ? 'strike' : 'hover' })
      this.stage.setGhosts(o.effect.own.map((s) => s.to).filter((c) => c < CELLS && !this.board[c]), o.effect.pushed.length > 0)
    }
    this.marks(m)
  }
  /** Chooses, waits, moves. */
  async play(cells: string, dir: number, hush = 700): Promise<void> {
    this.choose(cells)
    await this.wait(hush)
    this.choose(cells, dir)
    await this.wait(hush)
    await this.go(cells, dir)
  }
  async go(cells: string, dir: number): Promise<void> {
    const sel = list(cells)
    const me = this.board[sel[0]!] as Color
    const o = options(this.board, me, sel).find((x) => x.dir === dir)
    if (!o) throw new Error(`the instructions show an illegal move: ${cells} ${dir}`)
    this.marks([])
    this.stage.setGhosts([])
    this.stage.setSelected([])
    const all = [...o.effect.own.map((s) => ({ ...s, v: me })), ...o.effect.pushed.map((s) => ({ ...s, v: this.board[s.from]! }))]
    for (const s of all) this.board[s.from] = 0
    for (const s of all) if (s.to !== OFF) this.board[s.to] = s.v
    await this.stage.move(o.effect)
    await this.wait(0)
  }
  async nope(cells: string, dir: number, cross: string): Promise<void> {
    this.choose(cells)
    await this.wait(650)
    this.stage.setSelected([])
    this.stage.nudge(list(cells), dir)
    await this.wait(380)
    this.tag('✕', cross, 'no', 0)
    this.mark(cross, 'strike')
    await this.wait(1900)
  }
  async deal(layout: Layout): Promise<void> {
    this.show(startBoard(layout))
    this.stage.hide(BLACK)
    this.stage.hide(WHITE)
    this.stage.deal(BLACK)
    await this.wait(1900)
    this.stage.deal(WHITE)
    await this.wait(2000)
  }
  wave(cell: string, k = 1.2): void {
    this.stage.wave(at(cell), k)
  }
  pose(yaw: number, pitch = 0, zoom = 1): void {
    this.stage.rig.pose(yaw, pitch, zoom)
  }
  async fall(): Promise<void> {
    await this.stage.landed()
    await this.wait(0)
  }
}

export interface Chapter {
  title: Key
  text: Key
  pips?: boolean
  run(s: Script): Promise<void>
}

const ring = (from: number, to: number): number[] => [...RING.keys()].filter((c) => RING[c]! >= from && RING[c]! <= to)

export const chapters: Chapter[] = [
  {
    title: 't1t', text: 't1', pips: true,
    async run(s) {
      const full = s.pips.querySelectorAll('.full').length % 6
      s.pips.querySelectorAll('.pip').forEach((p, i) => p.classList.toggle('full', i < full))
      s.pose(0.25)
      s.put('E6 E7 E8 D6 C4 F6', 'E9 F8 G7 D8 H8 G5')
      await s.wait(900)
      await s.play('E7 E8', 0, 550)
      s.note('t1a', true)
      await s.fall()
      s.pips.querySelectorAll('.pip')[full]!.classList.add('full')
      await s.wait(2600)
      s.note(null)
    },
  },
  {
    title: 't2t', text: 't2',
    async run(s) {
      s.pose(0)
      s.put('')
      s.note('t2a')
      s.mark(ring(0, 4), 'good')
      s.wave('E5', 1.6)
      await s.wait(2300)
      for (const layout of ['daisy', 'classic'] as const) {
        s.note(layout === 'daisy' ? 't2b' : 't2c')
        await s.deal(layout)
        s.tag(`14 × ${t('black')}`, layout === 'daisy' ? 'B2' : 'B3', 'plain', 0)
        s.tag(`14 × ${t('white')}`, layout === 'daisy' ? 'H5' : 'H6', 'plain', 0)
        await s.wait(1500)
        s.untag()
        await s.wait(2600)
      }
    },
  },
  {
    title: 't3t', text: 't3',
    async run(s) {
      s.pose(0)
      s.put('D3 C5 C6 F3 F4 F5', 'H6 H7 G8')
      await s.wait(700)
      s.note('t3a')
      await s.play('D3', 1)
      await s.wait(900)
      s.note('t3b')
      await s.play('C5 C6', 0)
      await s.wait(900)
      s.note('t3c')
      await s.play('F3 F4 F5', 0)
      await s.wait(1700)
    },
  },
  {
    title: 't4t', text: 't4',
    async run(s) {
      s.pose(0)
      s.put('C3 C4 C5 E7 E8', 'H6 H7')
      s.note('t4a')
      await s.wait(700)
      await s.play('C3 C4 C5', 1)
      await s.wait(1000)
      s.note('t4b')
      await s.play('E7 E8', 2)
      await s.wait(1800)
    },
  },
  {
    title: 't5t', text: 't5',
    async run(s) {
      s.pose(0, 0, innerWidth < innerHeight ? 1 : 0.88)
      for (const [mine, theirs, n] of [['E3 E4', 'E5', 't5a'], ['E2 E3 E4', 'E5', 't5b'], ['E2 E3 E4', 'E5 E6', 't5c']] as const) {
        s.put(mine, theirs)
        s.note(n)
        const own = mine.split(' ')
        const foe = theirs.split(' ')
        s.tag(String(own.length), own[Math.floor((own.length - 1) / 2)]!, 'yes', 58)
        s.tag(String(foe.length), foe[0]!, 'plain', 58)
        await s.wait(900)
        await s.play(mine, 0, 600)
        s.untag()
        await s.wait(1400)
      }
    },
  },
  {
    title: 't6t', text: 't6',
    async run(s) {
      s.pose(0, 0, innerWidth < innerHeight ? 1 : 0.88)
      for (const [mine, theirs, extra, dir, cross, n] of [
        ['E4', 'E5', '', 0, 'E5', 't6a'],
        ['E3 E4', 'E5 E6', '', 0, 'E5', 't6b'],
        ['E3 E4', 'E5', 'E6', 0, 'E6', 't6c'],
        ['D3 D4', 'E5', '', 1, 'E5', 't6d'],
      ] as const) {
        s.put(`${mine} ${extra}`.trim(), theirs)
        s.note(n, false)
        await s.wait(700)
        await s.nope(mine, dir, cross)
        s.untag()
      }
    },
  },
  {
    title: 't7t', text: 't7',
    async run(s) {
      s.pose(0)
      s.put('C3 D3 D4 D5 F4', 'E7 F7 G6')
      await s.wait(500)
      s.note('t7a')
      await s.finger('F4')
      s.choose('F4', 0)
      await s.wait(350)
      await s.finger('F5')
      await s.go('F4', 0)
      await s.wait(700)
      s.note('t7b')
      await s.finger('D3', false)
      s.hold(true)
      s.choose('D3')
      await s.finger('D4', false, 300)
      s.choose('D3 D4')
      await s.finger('D5', false, 300)
      s.choose('D3 D4 D5')
      await s.wait(250)
      s.hold(false)
      s.choose('D3 D4 D5', 1)
      await s.wait(400)
      await s.finger('E5')
      await s.go('D3 D4 D5', 1)
      await s.wait(700)
      s.note('t7c')
      await s.finger('B5', false)
      s.hold(true)
      void s.finger('B2', false, 1500).catch(() => {})
      s.pose(0.75, -0.12)
      await s.wait(1700)
      s.hold(false)
      await s.finger(null)
      await s.wait(700)
      s.pose(0)
      await s.wait(1300)
    },
  },
  {
    title: 't8t', text: 't8',
    async run(s) {
      s.pose(0)
      s.put('E5 E6 D4 D5 F5 F6 C4', 'I9 H9 A1 B1 G3 F9 E1')
      s.note('t8a', true)
      s.mark(ring(0, 1), 'good')
      s.wave('E5', 1.4)
      await s.wait(3200)
      s.note('t8b', false)
      s.mark(ring(4, 4), 'strike')
      await s.wait(3200)
      s.note('t8c', true)
      s.choose('D4 E5 F6')
      await s.wait(900)
      s.choose('D5 E5 F5')
      await s.wait(900)
      s.choose('E5 E6')
      await s.wait(900)
      s.marks([])
      await s.wait(900)
    },
  },
]

/** The instructions: eight short films on the real board, each with a few lines to read. */
export class Tour {
  private i = 0
  private script: Script | null = null
  /** How often a film has run to its end (tests). */
  loops = 0
  constructor(
    private readonly stage: Stage,
    private readonly root: HTMLElement,
    private readonly go: { home(): void; practise(): void; play(): void; tap(): void; layout(): void },
  ) {
    root.hidden = false
    stage.rig.menu = false
    stage.rig.side(false)
    this.open(0)
  }
  close(): void {
    this.script?.stop()
    this.script = null
    this.root.hidden = true
    this.root.replaceChildren()
  }
  step(d: number): void {
    if (this.i + d >= 0 && this.i + d < chapters.length) this.open(this.i + d)
  }

  open(i: number): void {
    this.script?.stop()
    this.i = i
    const c = chapters[i]!
    const last = i === chapters.length - 1
    const button = (k: Key, fn: () => void, cls = 'btn') => h('button', { class: cls, type: 'button', onclick: () => (this.go.tap(), fn()) }, t(k))
    const note = h('p', { class: 'note', 'aria-live': 'polite' })
    const pips = h('div', { class: 'pips', 'aria-hidden': 'true' }, ...Array.from({ length: 6 }, () => h('i', { class: 'pip' })))
    pips.hidden = !c.pips
    const layer = h('div', { class: 'layer', 'aria-hidden': 'true' })
    this.root.replaceChildren(
      layer,
      h('section', { class: 'card' },
        h('ol', { class: 'rail' }, ...chapters.map((x, k) => h('li', {}, h('button', { type: 'button', class: k < i ? 'seen' : '', 'aria-current': k === i ? 'step' : undefined, 'aria-label': `${k + 1}. ${t(x.title)}`, onclick: () => (this.go.tap(), this.open(k)) }, h('i', {}, String(k + 1)), h('span', {}, t(x.title)))))),
        h('div', { class: 'lesson' },
          h('h2', {}, t(c.title)),
          h('p', {}, t(c.text)),
          pips,
          note,
        ),
        h('div', { class: 'nav' },
          ...(last
            ? [button('gTry', this.go.practise), button('gPlay', this.go.play, 'btn hot')]
            : [button(i ? 'back' : 'menu', i ? () => this.open(i - 1) : this.go.home), button('next', () => this.open(i + 1), 'btn hot')]),
        ),
      ),
    )
    this.go.layout()
    const s = (this.script = new Script(this.stage, layer, note, pips))
    void (async () => {
      try {
        for (;;) {
          await c.run(s)
          this.loops++
        }
      } catch (e) {
        if (e !== STOP) throw e
      }
    })()
  }
}
