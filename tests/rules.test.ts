import { describe, expect, it } from 'vitest'
import {
  applyMove, BLACK, cellAt, CELLS, DIRS, effectOf, encode, generate, isLegal, legalMoves, MOVE_SPACE, newGame, OFF, play, Q, R, QUIET_LIMIT, replay, startBoard, WHITE,
  type Color, type Game,
} from '../shared/game/index.ts'

/** A deliberately naive second generator: every set of 1–3 aligned own marbles, every direction, straight from the rule text. Returns resulting boards. */
function naive(b: Uint8Array, me: Color): Set<string> {
  const at = (q: number, r: number) => { const c = cellAt(q, r); return c === OFF ? -1 : b[c]! }
  const out = new Set<string>()
  for (let c = 0; c < CELLS; c++) for (let axis = 0; axis < 3; axis++) for (let len = 1; len <= 3; len++) {
    if (len === 1 && axis > 0) continue
    const line = Array.from({ length: len }, (_, i) => [Q[c]! + DIRS[axis]![0] * i, R[c]! + DIRS[axis]![1] * i] as const)
    if (line.some(([q, r]) => at(q, r) !== me)) continue
    for (let d = 0; d < 6; d++) {
      const [dq, dr] = DIRS[d]!
      const nb = b.slice()
      const inline = len > 1 && d % 3 === axis
      if (!inline) {
        if (line.some(([q, r]) => at(q + dq, r + dr) !== 0)) continue
        for (const [q, r] of line) nb[cellAt(q, r)] = 0
        for (const [q, r] of line) nb[cellAt(q + dq, r + dr)] = me
        out.add(nb.join(''))
        continue
      }
      const front = d === axis ? line[len - 1]! : line[0]!
      const rear = d === axis ? line[0]! : line[len - 1]!
      let m = 0
      while (at(front[0] + dq * (m + 1), front[1] + dr * (m + 1)) === 3 - me) m++
      const behind = at(front[0] + dq * (m + 1), front[1] + dr * (m + 1))
      if (m >= len || behind === me || (m === 0 && behind === -1)) continue
      nb[cellAt(...rear)] = 0
      nb[cellAt(front[0] + dq, front[1] + dr)] = me
      if (m && behind === 0) nb[cellAt(front[0] + dq * (m + 1), front[1] + dr * (m + 1))] = 3 - me
      out.add(nb.join(''))
    }
  }
  return out
}

const board = (o: { b?: [number, number][]; w?: [number, number][] }) => {
  const b = new Uint8Array(CELLS + 1)
  for (const c of o.b ?? []) b[cellAt(...c)] = BLACK
  for (const c of o.w ?? []) b[cellAt(...c)] = WHITE
  return b
}
const rng = (s: number) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32)
const E = 0 // direction (+1, 0)

describe('board', () => {
  it('has 61 cells and 14 marbles a side in both layouts', () => {
    for (const l of ['daisy', 'classic'] as const) {
      const b = startBoard(l)
      expect([b.filter((x) => x === 1).length, b.filter((x) => x === 2).length]).toEqual([14, 14])
    }
    expect(CELLS).toBe(61)
  })
  it('has the known 44 opening moves in the classic layout', () => expect(legalMoves(startBoard('classic'), BLACK).length).toBe(44))
})

describe('move generator', () => {
  it('agrees with the naive one over random games, without duplicates, and isLegal accepts exactly these', () => {
    const rand = rng(7)
    let positions = 0
    for (let k = 0; k < 24; k++) {
      let g: Game = newGame(k % 2 ? 'classic' : 'daisy')
      for (let i = 0; i < 120 && !g.result; i++) {
        const moves = legalMoves(g.board, g.turn)
        const mine = moves.map((m) => { const b = g.board.slice(); play(b, m); return b.join('') })
        expect(new Set(moves).size).toBe(moves.length)
        expect(new Set(mine).size).toBe(mine.length)
        expect(new Set(mine)).toEqual(naive(g.board, g.turn))
        if (i % 20 === 0) {
          const set = new Set(moves)
          for (let m = 0; m < MOVE_SPACE; m++) expect(isLegal(g.board, g.turn, m)).toBe(set.has(m))
        }
        positions++
        // prefer pushes, so that games reach the rim and captures
        const caps = moves.filter((m) => effectOf(g.board, m).pushed.length)
        const pool = caps.length && rand() < 0.6 ? caps : moves
        g = applyMove(g, pool[Math.floor(rand() * pool.length)]!)!
      }
    }
    expect(positions).toBeGreaterThan(1500)
  })
})

describe('pushing', () => {
  const push = (own: number, foe: number, behind: 'empty' | 'own' | 'rim' = 'empty') => {
    const end = behind === 'rim' ? 4 : 2
    const w = Array.from({ length: foe }, (_, i) => [end - i, 0] as [number, number])
    const b = Array.from({ length: own }, (_, i) => [end - foe - i, 0] as [number, number])
    if (behind === 'own') b.push([end + 1, 0])
    return { pos: board({ b, w }), m: encode(cellAt(end - foe - own + 1, 0), E) }
  }
  it('needs a majority: 2:1, 3:1, 3:2 and nothing else', () => {
    const ok = [[2, 1], [3, 1], [3, 2]]
    for (let o = 1; o <= 4; o++) for (let f = 1; f <= 3; f++) {
      const { pos, m } = push(o, f)
      expect(isLegal(pos, BLACK, m), `${o}:${f}`).toBe(ok.some(([a, b]) => a === o && b === f))
    }
  })
  it('is blocked by an own marble behind, and takes the marble at the rim', () => {
    expect(isLegal(push(3, 1, 'own').pos, BLACK, push(3, 1, 'own').m)).toBe(false)
    const { pos, m } = push(3, 2, 'rim')
    expect(effectOf(pos, m).captured).toBe(true)
    expect(play(pos, m)).toBe(true)
    expect(pos.filter((x) => x === WHITE).length).toBe(1)
    expect(pos.filter((x) => x === BLACK).length).toBe(3)
  })
  it('never pushes sideways and never sends an own marble over the rim', () => {
    const pos = board({ b: [[0, 0], [1, 0]], w: [[0, 1]] })
    expect(isLegal(pos, BLACK, encode(cellAt(0, 0), 5, 1))).toBe(false)
    expect(isLegal(board({ b: [[4, 0], [3, 0]] }), BLACK, encode(cellAt(3, 0), E))).toBe(false)
  })
})

describe('game', () => {
  it('ends when the sixth marble falls', () => {
    const b = board({ b: [[2, 0], [3, 0]], w: [[4, 0], [0, 0]] })
    const g: Game = { ...newGame(), board: b, lost: [0, 0, 5] }
    const e = applyMove(g, encode(cellAt(2, 0), E))!
    expect(e.result).toEqual({ winner: BLACK, reason: 'goal' })
    expect(applyMove(e, legalMoves(e.board, e.turn)[0])).toBeNull()
  })
  it('is a draw at the third repetition and after a long quiet stretch', () => {
    const b = board({ b: [[0, 0]], w: [[0, 4]] })
    let g: Game = { ...newGame(), board: b, seen: [] }
    const cyc = [encode(cellAt(0, 0), 0), encode(cellAt(0, 4), 3), encode(cellAt(1, 0), 3), encode(cellAt(-1, 4), 0)]
    let plies = 0
    while (!g.result) g = applyMove(g, cyc[plies++ % 4])!
    expect(g.result.reason).toBe('repetition')
    expect(plies).toBeLessThanOrEqual(12)
    const q = applyMove({ ...newGame(), quiet: QUIET_LIMIT - 1 }, legalMoves(newGame().board, BLACK)[0])!
    expect(q.result).toEqual({ winner: null, reason: 'quiet' })
  })
  it('replays its own moves and refuses junk', () => {
    let g = newGame()
    for (let i = 0; i < 10; i++) g = applyMove(g, legalMoves(g.board, g.turn)[i]!)!
    expect(replay('daisy', g.moves)!.board).toEqual(g.board)
    expect(replay('daisy', [-1])).toBeNull()
    for (const junk of ['1', null, 1.5, NaN, 1e9, {}, -3]) expect(applyMove(newGame(), junk)).toBeNull()
  })
  it('generate fills a typed array the same way', () => {
    const a = new Int32Array(256)
    const n = generate(startBoard('daisy'), WHITE, a)
    expect([...a.subarray(0, n)]).toEqual(legalMoves(startBoard('daisy'), WHITE))
  })
})
