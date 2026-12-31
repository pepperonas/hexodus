import { BLACK, CELLS, cellAt, newGame, WHITE, type Effect, type Game } from '../../shared/game/index.ts'
import type { Key } from './i18n.ts'

type P = [number, number]
export interface Lesson {
  title: Key
  text: Key
  game: Game
  ok(e: Effect): boolean
}
function position(black: P[], white: P[]): Game {
  const board = new Uint8Array(CELLS + 1)
  for (const [q, r] of black) board[cellAt(q, r)] = BLACK
  for (const [q, r] of white) board[cellAt(q, r)] = WHITE
  return { ...newGame(), board, seen: [] }
}
export const lessons = (): Lesson[] => [
  { title: 'g1t', text: 'g1', game: position([[-2, 2], [-1, 2], [0, 2], [1, 2], [-1, 3], [0, 3]], [[1, -3], [2, -3], [1, -2]]), ok: (e) => e.inline },
  { title: 'g2t', text: 'g2', game: position([[-2, 1], [-1, 1], [0, 1], [-2, 3]], [[1, -3], [2, -3], [2, -2]]), ok: (e) => !e.inline },
  { title: 'g3t', text: 'g3', game: position([[-2, 1], [-1, 1], [0, 1], [-1, 2]], [[1, 1], [0, -2], [1, -2]]), ok: (e) => e.pushed.length > 0 },
  { title: 'g4t', text: 'g4', game: position([[1, 0], [2, 0], [3, 0], [0, 1]], [[4, 0], [-1, -2], [0, -2]]), ok: (e) => e.captured },
]
