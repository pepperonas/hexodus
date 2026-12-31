import { t } from '../i18n.ts'
import { h } from './dom.ts'

/** The lot: true in half of all cases. */
export const lot = (): boolean => crypto.getRandomValues(new Uint8Array(1))[0]! < 128

/** Pauses between the jumps of the light, in ms: quick at first, then it can hardly decide. */
const JUMPS = [60, 60, 70, 80, 100, 130, 170, 230, 310]
const STAY = 1500

/** Shows how the lot falls: a light jumps between the two names and stops at the one who begins. Decided is it before. */
export class Draw {
  private timers: ReturnType<typeof setTimeout>[] = []
  constructor(
    private readonly el: HTMLElement,
    private readonly o: { reduced(): boolean; tick(): void; done(text: string): void },
  ) {}
  show(names: readonly [string, string], first: 0 | 1, text: string): void {
    this.stop()
    const sides = names.map((n) => h('span', { class: 'side' }, h('i', { class: 'stone' }), h('b', {}, n)))
    const line = h('p', {}, t('drawing'))
    this.el.replaceChildren(h('div', { class: 'pair' }, ...sides), line)
    this.el.className = ''
    this.el.hidden = false
    document.body.classList.add('drawing')
    const light = (i: number) => sides.forEach((s, k) => s.classList.toggle('on', k === i))
    const jumps = this.o.reduced() ? [] : JUMPS
    let at = 0
    jumps.forEach((ms, k) => {
      this.timers.push(setTimeout(() => {
        // the last jump ends on the one who begins
        light((first + jumps.length - 1 - k) % 2)
        this.o.tick()
      }, at))
      at += ms
    })
    this.timers.push(setTimeout(() => {
      light(first)
      sides.forEach((s, k) => s.firstElementChild!.classList.add(k === first ? 'black' : 'white'))
      line.textContent = text
      this.el.className = 'fell'
      document.body.classList.remove('drawing')
      this.o.done(text)
    }, at), setTimeout(() => (this.el.className = 'fell gone'), at + STAY), setTimeout(() => this.stop(), at + STAY + 400))
  }
  stop(): void {
    for (const x of this.timers.splice(0)) clearTimeout(x)
    document.body.classList.remove('drawing')
    this.el.hidden = true
  }
}
