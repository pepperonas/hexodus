import type { Game } from '../game/game.ts'
import type { Move } from '../game/moves.ts'
import { Searcher, type SearchLimits } from './search.ts'

export type Level = 1 | 2 | 3 | 4 | 5
export const LEVELS: readonly Level[] = [1, 2, 3, 4, 5]

export type Plan =
  /** Looks `depth` plies ahead, then picks with a random error of about `noise` points (a marble is worth 1000). */
  | { kind: 'noisy'; depth: number; noise: number; blunder: number }
  | ({ kind: 'best' } & SearchLimits)

export const PLANS: Record<Level, Plan> = {
  1: { kind: 'noisy', depth: 1, noise: 160, blunder: 0.3 },
  2: { kind: 'noisy', depth: 2, noise: 70, blunder: 0.08 },
  3: { kind: 'noisy', depth: 3, noise: 18, blunder: 0 },
  4: { kind: 'best', depth: 4, ms: 1000 },
  5: { kind: 'best', depth: 30, ms: 2500 },
}
/** The autopilot. It also thinks while the other side does (client/src/ai-worker.ts), which fills its table. */
export const MASTER: SearchLimits = { depth: 30, ms: 4000 }
/** Plies at the start in which the strong levels vary their play a little, so that no two games are alike. */
const VARIED = 4

export function chooseMove(s: Searcher, g: Game, plan: Plan, random: () => number): Move {
  if (plan.kind === 'best') {
    if (g.moves.length >= VARIED) return s.search(g, plan).move
    return pick(s.scoreAll(g, 3), 12, 0, random)
  }
  return pick(s.scoreAll(g, plan.depth), plan.noise, plan.blunder, random)
}

function pick(all: { move: Move; score: number }[], noise: number, blunder: number, random: () => number): Move {
  // a slip: any move at all
  if (random() < blunder) return all[Math.floor(random() * all.length)]!.move
  let best = all[0]!.move
  let top = -Infinity
  for (const x of all) {
    const s = x.score + noise * (random() + random() + random() - 1.5) * 2
    if (s > top) {
      top = s
      best = x.move
    }
  }
  return best
}
