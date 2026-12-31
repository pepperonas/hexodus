import { describe, expect, it } from 'vitest'
import { chooseMove, PLANS, Searcher, WIN } from '../shared/ai/index.ts'
import { applyMove, BLACK, cellAt, CELLS, effectOf, isLegal, legalMoves, newGame, WHITE, type Game } from '../shared/game/index.ts'

const rng = (s: number) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32)
const pos = (b: [number, number][], w: [number, number][], over: Partial<Game> = {}): Game => {
  const board = new Uint8Array(CELLS + 1)
  for (const c of b) board[cellAt(...c)] = BLACK
  for (const c of w) board[cellAt(...c)] = WHITE
  return { ...newGame(), board, seen: [], ...over }
}

describe('search', () => {
  it('takes back every move exactly', () => {
    const s = new Searcher()
    const r = rng(3)
    for (let k = 0; k < 6; k++) {
      let g = newGame(k % 2 ? 'classic' : 'daisy')
      for (let i = 0; i < 150 && !g.result; i++) {
        expect(s.selfCheck(g)).toBe(true)
        const all = legalMoves(g.board, g.turn)
        const caps = all.filter((m) => effectOf(g.board, m).pushed.length)
        const from = caps.length && r() < 0.7 ? caps : all
        g = applyMove(g, from[Math.floor(r() * from.length)]!)!
      }
    }
  })
  it('takes the winning marble at once', () => {
    const g = pos([[1, 0], [2, 0], [-2, 0], [-2, 1]], [[3, 0], [4, 0], [4, -1], [0, 3]], { lost: [0, 0, 5] })
    // 2:2 does not push; with a third marble it does
    g.board[cellAt(0, 0)] = BLACK
    const r = new Searcher().search(g, { depth: 4, ms: Infinity })
    expect(r.score).toBe(WIN)
    expect(applyMove(g, r.move)!.result?.winner).toBe(BLACK)
  })
  it('saves a marble that would fall next', () => {
    const g = pos([[4, 0], [0, 2], [0, 3], [-1, 3]], [[2, 0], [3, 0], [-3, 0], [-3, 1]])
    const after = applyMove(g, new Searcher().search(g, { depth: 3, ms: Infinity }).move)!
    expect(legalMoves(after.board, after.turn).some((m) => effectOf(after.board, m).captured)).toBe(false)
  })
  it('keeps its time limit and always answers', () => {
    const t = performance.now()
    const g = newGame()
    const r = new Searcher().search(g, { depth: 30, ms: 200 })
    expect(performance.now() - t).toBeLessThan(500)
    expect(isLegal(g.board, g.turn, r.move)).toBe(true)
    expect(r.depth).toBeGreaterThanOrEqual(3)
  })
  it('every level plays legal moves', () => {
    const r = rng(9)
    for (const l of [1, 2, 3] as const) {
      const s = new Searcher()
      let g = newGame()
      for (let i = 0; i < 12; i++) g = applyMove(g, chooseMove(s, g, PLANS[l], r))!
      expect(g.moves.length).toBe(12)
    }
  })
})
