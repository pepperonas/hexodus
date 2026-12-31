import { BLACK, CELLS, cellAt, other, WHITE, type Color } from './board.ts'
import { isLegal, play, type Move } from './moves.ts'

export type Layout = 'daisy' | 'classic'
export const LAYOUTS: readonly Layout[] = ['daisy', 'classic']
/** Marbles to push off for the win. */
export const GOAL = 6
/** Plies (both sides counted) without a marble lost that end in a draw. */
export const QUIET_LIMIT = 200

export type Result = { winner: Color; reason: 'goal' } | { winner: null; reason: 'repetition' | 'quiet' } | null

/** A game is its layout and its moves; everything else follows from them. Treat it as immutable: `applyMove` returns a new one. */
export interface Game {
  readonly layout: Layout
  readonly moves: readonly Move[]
  readonly board: Uint8Array
  readonly turn: Color
  /** Marbles each colour has lost, indexed by colour (index 0 unused). */
  readonly lost: readonly [number, number, number]
  /** Plies since the last marble was lost. */
  readonly quiet: number
  /** Every position since the last loss, oldest first (earlier ones can never come back). */
  readonly seen: readonly string[]
  readonly result: Result
}

/** Rows from the top (I) to the bottom (A), as printed in rule books: b black, w white, . empty. */
const PICTURES: Record<Layout, string> = {
  classic: `wwwww wwwwww ..www.. ........ ......... ........ ..bbb.. bbbbbb bbbbb`,
  daisy: `ww.bb wwwbbb .ww.bb. ........ ......... ........ .bb.ww. bbbwww bb.ww`,
}

export function startBoard(layout: Layout): Uint8Array {
  const b = new Uint8Array(CELLS + 1)
  PICTURES[layout].split(' ').forEach((row, i) => {
    const r = i - 4
    const q0 = Math.max(-4, -4 - r)
    ;[...row].forEach((ch, k) => {
      if (ch !== '.') b[cellAt(q0 + k, r)] = ch === 'b' ? BLACK : WHITE
    })
  })
  return b
}

const keyOf = (b: Uint8Array, turn: Color): string => turn + b.subarray(0, CELLS).join('')

export function newGame(layout: Layout = 'daisy'): Game {
  const board = startBoard(layout)
  return { layout, moves: [], board, turn: BLACK, lost: [0, 0, 0], quiet: 0, seen: [keyOf(board, BLACK)], result: null }
}

/** The game after `m`, or null if the move is illegal or the game is over. */
export function applyMove(g: Game, m: unknown): Game | null {
  if (g.result || !isLegal(g.board, g.turn, m)) return null
  const board = g.board.slice()
  const captured = play(board, m)
  const foe = other(g.turn)
  const lost: [number, number, number] = [...g.lost]
  if (captured) lost[foe]++
  const quiet = captured ? 0 : g.quiet + 1
  const key = keyOf(board, foe)
  const seen = captured ? [key] : [...g.seen, key]
  let result: Result = null
  if (lost[foe] >= GOAL) result = { winner: g.turn, reason: 'goal' }
  else if (seen.filter((k) => k === key).length >= 3) result = { winner: null, reason: 'repetition' }
  else if (quiet >= QUIET_LIMIT) result = { winner: null, reason: 'quiet' }
  return { layout: g.layout, moves: [...g.moves, m], board, turn: foe, lost, quiet, seen, result }
}

/** Rebuilds a game from its moves; null if any of them is illegal. */
export function replay(layout: Layout, moves: readonly unknown[]): Game | null {
  let g: Game | null = newGame(layout)
  for (const m of moves) if (!(g = applyMove(g, m))) return null
  return g
}
