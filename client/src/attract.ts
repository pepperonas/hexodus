import { applyMove, effectOf, replay, type Game } from '../../shared/game/index.ts'
import { DEMO } from './demo.ts'
import type { Stage } from './render/stage.ts'

/** The board behind the menu plays by itself, starting in full swing. */
const FROM = 22
export class Attract {
  private run = 0
  constructor(private readonly stage: Stage) {}

  start(): void {
    const id = ++this.run
    void this.loop(id)
  }
  stop(): void {
    this.run++
  }
  private async loop(id: number): Promise<void> {
    const wait = async (ms: number) => {
      await new Promise((ok) => setTimeout(ok, ms))
      return id === this.run
    }
    for (;;) {
      let g: Game = replay('daisy', DEMO.slice(0, FROM))!
      this.stage.setBoard(g.board)
      this.stage.setMarks([])
      this.stage.setGhosts([])
      if (this.stage.reduced) return
      if (!(await wait(1800))) return
      for (const m of DEMO.slice(FROM)) {
        while (document.hidden) if (!(await wait(1000))) return
        const e = effectOf(g.board, m)
        g = applyMove(g, m)!
        await this.stage.move(e)
        if (!(await wait(e.captured ? 2600 : 900 + Math.random() * 900))) return
      }
      if (!(await wait(4000))) return
    }
  }
}
