import type { Game } from '../../shared/game/index.ts'
import type { AiReply, AiRequest, Asked } from './ai-worker.ts'

/** One worker with one memory. Asking again, or `cancel`, drops an answer that is still under way. */
export class Ai {
  private worker: Worker | null = null
  private id = 0
  private done: ((m: number) => void) | null = null
  /** The worker could not be loaded or broke. */
  static failed: () => void = () => {}

  private post(m: AiRequest): void {
    if (!this.worker) {
      this.worker = new Worker(new URL('./ai-worker.ts', import.meta.url), { type: 'module' })
      this.worker.onmessage = (e: MessageEvent<AiReply>) => {
        if (e.data.id !== this.id) return
        const d = this.done
        this.done = null
        d?.(e.data.move)
      }
      this.worker.onerror = () => {
        this.dispose()
        Ai.failed()
      }
    }
    this.worker.postMessage(m)
  }
  /** Resolves with the move, never before `atLeast` ms; never at all if cancelled. */
  move(g: Game, level: Asked, atLeast: number, ms?: number): Promise<number> {
    const id = ++this.id
    const t = performance.now()
    return new Promise((ok) => {
      this.done = (m) => setTimeout(() => id === this.id && ok(m), Math.max(0, atLeast - (performance.now() - t)))
      this.post(ms !== undefined ? { t: 'move', id, layout: g.layout, moves: [...g.moves], level, ms } : { t: 'move', id, layout: g.layout, moves: [...g.moves], level })
    })
  }
  ponder(g: Game): void {
    this.post({ t: 'ponder', layout: g.layout, moves: [...g.moves] })
  }
  dispose(): void {
    this.id++
    this.done = null
    this.worker?.terminate()
    this.worker = null
  }
  cancel(): void {
    this.id++
    this.done = null
    if (this.worker) this.post({ t: 'idle' })
  }
}
