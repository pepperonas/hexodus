import { chooseMove, MASTER, PLANS, Searcher, type Level } from '../../shared/ai/index.ts'
import { applyMove, replay, type Game, type Layout } from '../../shared/game/index.ts'

/** `hint`: the autopilot's eye, but quicker: somebody is waiting for the answer. */
export type Asked = Level | 'master' | 'hint'
const HINT = { depth: 30, ms: 1500 }
export type AiRequest =
  | { t: 'move'; id: number; layout: Layout; moves: number[]; level: Asked; ms?: number }
  /** Think about the position while the other side is to move; the results stay in the table. */
  | { t: 'ponder'; layout: Layout; moves: number[] }
  | { t: 'idle' }
export type AiReply = { id: number; move: number }

const searchers = new Map<string, Searcher>()
/** Autopilot and computer opponent keep separate tables: neither profits from the other's thinking. */
const searcher = (key: string) => {
  let s = searchers.get(key)
  if (!s) searchers.set(key, (s = new Searcher()))
  return s
}
/** At most this long per position: a phone's battery is not a chess clock. */
const PONDER_MS = 24_000
let epoch = 0

self.onmessage = (e: MessageEvent<AiRequest>) => {
  const m = e.data
  const mine = ++epoch
  if (m.t === 'idle') return
  const g = replay(m.layout, m.moves)
  if (!g || g.result) return
  if (m.t === 'move') {
    let move: number
    if (m.level === 'master' || m.level === 'hint') {
      const base = m.level === 'hint' ? HINT : MASTER
      const limit = m.ms !== undefined ? { depth: base.depth, ms: Math.min(base.ms, m.ms) } : base
      move = searcher('master').search(g, limit).move
    } else {
      const plan = PLANS[m.level]
      const capped = plan.kind === 'best' && m.ms !== undefined ? { ...plan, ms: Math.min(plan.ms, m.ms) } : plan
      move = chooseMove(searcher('bot'), g, capped, Math.random)
    }
    postMessage({ id: m.id, move } satisfies AiReply)
    return
  }
  ponder(g, mine)
}

/** In slices, so that the request that ends it waits no longer than one of them. */
function ponder(g: Game, mine: number): void {
  const s = searcher('master')
  let spent = 0
  let ms = 250
  let likely: Game | null = null
  const slice = () => {
    if (mine !== epoch || spent >= PONDER_MS) return
    // first find the likeliest answer, then think about the position after it, as if it had been played
    if (!likely) likely = applyMove(g, s.search(g, { depth: 5, ms: 700 }).move)
    if (!likely || likely.result) return
    const r = s.search(likely, { depth: 30, ms })
    spent += ms
    if (Math.abs(r.score) > 900_000) return
    ms = Math.min(1500, ms * 1.6)
    setTimeout(slice, 0)
  }
  setTimeout(slice, 0)
}
