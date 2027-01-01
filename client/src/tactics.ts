import { RING, startBoard } from '../../shared/game/index.ts'
import { t, type Key } from './i18n.ts'
import type { Stage } from './render/stage.ts'
import { Script, STOP } from './tour.ts'
import { h } from './ui/dom.ts'

export interface TacticChapter {
  title: Key
  text: Key
  rule: Key
  run(s: Script): Promise<void>
}

const ring = (from: number, to: number): number[] => [...RING.keys()].filter((c) => RING[c]! >= from && RING[c]! <= to)

/** Seven master-level tactical lessons played live on the 3D board. Every move is checked by the rules. */
export const tacticChapters: TacticChapter[] = [
  {
    title: 'tx1t', text: 'tx1', rule: 'tx1r',
    async run(s) {
      s.pose(0.16)
      s.put('E5 E4 E6 D4 D5 F5 F6', 'A1 A2 I8 I9 E9 E1 G9')
      s.note('tx1a', true)
      s.mark(ring(0, 1), 'good')
      s.wave('E5', 1.6)
      s.tag(t('txTagCenter'), 'E5', 'yes', 48)
      await s.wait(2800)
      s.untag()
      s.note('tx1b', false)
      s.mark(ring(4, 4), 'strike')
      s.tag(t('txTagRim'), 'E9', 'no', 40)
      s.tag(t('txTagRim'), 'E1', 'no', 40)
      await s.wait(2600)
      s.untag()
      s.put('E5 E6 E7 D5 D6 F6', 'E8 E9')
      s.tag('3 : 2', 'E6', 'yes', 52)
      s.note('tx1c', true)
      await s.wait(900)
      await s.play('E5 E6 E7', 0, 600)
      s.untag()
      await s.fall()
      await s.wait(1800)
    },
  },
  {
    title: 'tx2t', text: 'tx2', rule: 'tx2r',
    async run(s) {
      s.pose(-0.18)
      s.put('E4 E5 E6 D4 D5 F5 F6', 'E7 E8 E9 G5 H5 I5')
      s.note('tx2a', true)
      s.choose('E4 E5 E6')
      await s.wait(850)
      s.choose('D4 E5 F6')
      await s.wait(850)
      s.choose('D5 E5 F5')
      await s.wait(850)
      s.marks([])
      s.note('tx2b', true)
      s.tag('3 : 3', 'E7', 'plain', 50)
      await s.nope('E7 E8 E9', 3, 'E6')
      s.untag()
      s.note('tx2c', true)
      s.tag('3 : 3', 'H5', 'plain', 50)
      await s.nope('I5 H5 G5', 5, 'F5')
      s.untag()
      await s.wait(900)
    },
  },
  {
    title: 'tx3t', text: 'tx3', rule: 'tx3r',
    async run(s) {
      s.pose(0.22)
      s.put('D4 D5 D6 C4 C5', 'E7 E8 F7 G6')
      s.note('tx3a', true)
      await s.wait(800)
      await s.play('D4 D5 D6', 2, 650)
      await s.wait(900)
      s.note('tx3b', true)
      s.tag('3 : 2', 'E5', 'yes', 52)
      await s.play('E4 E5 E6', 0, 600)
      s.untag()
      await s.wait(900)
      s.note('tx3c', true)
      await s.play('E5 E6 E7', 0, 600)
      await s.fall()
      await s.wait(1800)
    },
  },
  {
    title: 'tx4t', text: 'tx4', rule: 'tx4r',
    async run(s) {
      s.pose(-0.16)
      s.put('C5 D5 E5 D4 E4', 'F5 F3 G4 F7 G7 H8')
      s.note('tx4a', true)
      await s.wait(800)
      await s.play('C5 D5 E5', 2, 600)
      s.tag(t('txTagWedge'), 'F5', 'yes', 48)
      s.note('tx4b', true)
      await s.wait(1100)
      s.untag()
      await s.play('D5 E5 F5', 2, 600)
      s.mark('F3 G4 F7 G7 H8', 'strike')
      s.tag(t('txTagSplit'), 'F3', 'no', 42)
      s.tag(t('txTagSplit'), 'G7', 'no', 42)
      s.note('tx4c', true)
      await s.wait(1400)
      s.untag()
      await s.play('E5 F5 G5', 2, 600)
      await s.wait(1600)
    },
  },
  {
    title: 'tx5t', text: 'tx5', rule: 'tx5r',
    async run(s) {
      s.pose(0.28)
      s.put('C4 D5 E5 E7 F7', 'E8 E9 G8 H9')
      s.note('tx5a', true)
      await s.wait(800)
      await s.play('C4 D5', 1, 650)
      s.mark('E8 E9 G8 H9', 'strike')
      s.tag('①', 'E9', 'no', 44)
      s.tag('②', 'H9', 'no', 44)
      await s.wait(1800)
      s.note('tx5b')
      await s.play('E9', 2, 550)
      s.untag()
      s.mark('G8 H9', 'strike')
      s.tag('②', 'H9', 'no', 44)
      await s.wait(900)
      s.note('tx5c', true)
      await s.play('D5 E6 F7', 1, 600)
      s.untag()
      await s.fall()
      await s.wait(1800)
    },
  },
  {
    title: 'tx6t', text: 'tx6', rule: 'tx6r',
    async run(s) {
      s.pose(-0.24)
      s.put('E1 E2 C3 D3', 'E3 E4 E5')
      s.mark('E1 E2', 'strike')
      s.tag(t('txTagDanger'), 'E1', 'no', 44)
      s.note('tx6a', false)
      await s.wait(1600)
      s.untag()
      s.note('tx6b', true)
      s.tag(t('txTagCounter'), 'D3', 'yes', 48)
      await s.play('C3 D3', 2, 650)
      s.untag()
      s.mark('E1 E2 E3', 'good')
      s.wave('E3', 1.2)
      s.note('tx6c', true)
      await s.wait(800)
      await s.nope('E4 E5', 3, 'E3')
      await s.wait(1200)
    },
  },
  {
    title: 'tx7t', text: 'tx7', rule: 'tx7r',
    async run(s) {
      s.pose(0.1)
      s.show(startBoard('daisy'))
      s.note('tx7a', true)
      await s.wait(900)
      await s.play('A1 B2 C3', 1, 550)
      await s.wait(500)
      await s.play('I9 H8 G7', 4, 550)
      await s.wait(500)
      await s.play('B2 C3 D4', 1, 550)
      s.mark('D4 E5 F6', 'good')
      s.wave('E5', 1.5)
      s.tag(t('txTagUnited'), 'E5', 'yes', 48)
      s.note('tx7b', true)
      await s.wait(2400)
      s.untag()
      s.put('E5 E6 F6 G6 D5 D6 E4 F5', 'H6 I6 A3 B3')
      s.mark('E5 E6 F6 D5 D6 E4 F5', 'good')
      s.note('tx7c', true)
      await s.wait(1100)
      await s.play('E6 F6 G6', 2, 600)
      await s.fall()
      await s.wait(1800)
    },
  },
]

/** Secret tactics masterclass: seven animated 3D chapters on the real volcanic board. */
export class Tactics {
  private i = 0
  private script: Script | null = null
  /** How often a film has run to its end (tests). */
  loops = 0
  constructor(
    private readonly stage: Stage,
    private readonly root: HTMLElement,
    private readonly go: { home(): void; play(): void; tap(): void; layout(): void },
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
    if (this.i + d >= 0 && this.i + d < tacticChapters.length) this.open(this.i + d)
  }

  open(i: number): void {
    this.script?.stop()
    this.i = i
    const c = tacticChapters[i]!
    const last = i === tacticChapters.length - 1
    const button = (k: Key, fn: () => void, cls = 'btn') => h('button', { class: cls, type: 'button', onclick: () => (this.go.tap(), fn()) }, t(k))
    const note = h('p', { class: 'note', 'aria-live': 'polite' })
    const pips = h('div', { class: 'pips', 'aria-hidden': 'true' })
    pips.hidden = true
    const layer = h('div', { class: 'layer', 'aria-hidden': 'true' })
    this.root.replaceChildren(
      layer,
      h('section', { class: 'card tactics' },
        h('div', { class: 'tx-head' },
          h('span', { class: 'tx-badge' }, h('i', { class: 'tx-hex', 'aria-hidden': 'true' }), t('txBadge')),
          h('span', { class: 'tx-count' }, `${i + 1} / ${tacticChapters.length}`),
        ),
        h('ol', { class: 'rail tx-rail' }, ...tacticChapters.map((x, k) => h('li', {}, h('button', { type: 'button', class: k < i ? 'seen' : '', 'aria-current': k === i ? 'step' : undefined, 'aria-label': `${k + 1}. ${t(x.title)}`, onclick: () => (this.go.tap(), this.open(k)) }, h('i', {}, String(k + 1)), h('span', {}, t(x.title)))))),
        h('div', { class: 'lesson' },
          h('h2', {}, t(c.title)),
          h('p', {}, t(c.text)),
          note,
          h('div', { class: 'tx-rule' },
            h('strong', { class: 'tx-rule-head' },
              h('i', { class: 'tx-mini-hex', 'aria-hidden': 'true' }),
              t('txRule'),
              h('i', { class: 'tx-mini-hex', 'aria-hidden': 'true' }),
            ),
            h('span', {}, t(c.rule)),
          ),
        ),
        h('div', { class: 'nav' },
          ...(last
            ? [button('menu', this.go.home), button('playAi', this.go.play, 'btn hot')]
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
