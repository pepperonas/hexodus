import { describe, expect, it, vi } from 'vitest'
import { applyMove, BLACK, cellAt, CELLS, legalMoves, newGame, replay, WHITE } from '../shared/game/index.ts'
import { dragLine, optionAt, options, tap } from '../client/src/select.ts'
import { lessons } from '../client/src/guide.ts'
import { humanDelay, onLongPress, onTaps, TACTICS_HOLD_MS } from '../client/src/cheat.ts'
import { tacticChapters } from '../client/src/tactics.ts'
import { at } from '../client/src/tour.ts'
import { DEMO } from '../client/src/demo.ts'
import { keepGame, savedGame } from '../client/src/store.ts'
import { X, Z } from '../client/src/render/coords.ts'

const c = (q: number, r: number) => cellAt(q, r)
describe('selection', () => {
  const b = new Uint8Array(CELLS + 1)
  for (const q of [-2, -1, 0, 1]) b[c(q, 0)] = BLACK
  b[c(0, 1)] = BLACK
  it('taps build a line, shorten it and start anew', () => {
    let s = tap([], c(-1, 0), b, BLACK)
    s = tap(s, c(0, 0), b, BLACK)
    expect(new Set(s)).toEqual(new Set([c(-1, 0), c(0, 0)]))
    s = tap(s, c(1, 0), b, BLACK)
    expect(s).toHaveLength(3)
    expect(tap(s, c(-2, 0), b, BLACK)).toEqual([c(-2, 0)])
    expect(tap([c(-1, 0), c(0, 0)], c(0, 1), b, BLACK)).toEqual([c(0, 1)])
    expect(tap([c(-2, 0)], c(0, 0), b, BLACK)).toHaveLength(3)
    expect(tap([c(0, 0)], c(0, 0), b, BLACK)).toEqual([])
  })
  it('a swipe takes at most three and stops at a gap', () => {
    expect(dragLine(b, BLACK, c(-2, 0), c(1, 0))).toHaveLength(3)
    expect(dragLine(b, BLACK, c(0, 1), c(0, 3))).toHaveLength(1)
  })
  it('every legal move can be reached by choosing marbles and tapping one cell', () => {
    let g = newGame()
    let s = 11
    for (let i = 0; i < 60 && !g.result; i++) {
      const all = legalMoves(g.board, g.turn)
      const reach = new Set<number>()
      const own = [...g.board.keys()].filter((k) => g.board[k] === g.turn)
      for (const a of own) for (const e of own) {
        const sel = dragLine(g.board, g.turn, a, e)
        const opts = options(g.board, g.turn, sel)
        for (const o of opts) {
          expect(all).toContain(o.move)
          for (const cell of o.cells) for (const [dx, dz] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]] as const) {
            const hit = optionAt(opts, sel, cell, X[cell]! + dx, Z[cell]! + dz)
            if (hit) reach.add(hit.move)
          }
        }
      }
      expect([...all].filter((m) => !reach.has(m))).toEqual([])
      s = (s * 48271) % 2147483647
      g = applyMove(g, all[s % all.length]!)!
    }
  })
})
describe('guide', () => {
  it('every lesson can be solved', () => {
    for (const l of lessons()) {
      expect(l.game.board.some((v) => v === WHITE)).toBe(true)
      const own = [...l.game.board.keys()].filter((k) => l.game.board[k] === BLACK)
      const all = own.flatMap((a) => own.flatMap((e) => options(l.game.board, BLACK, dragLine(l.game.board, BLACK, a, e))))
      expect(all.some((o) => l.ok(o.effect))).toBe(true)
      expect(all.some((o) => !l.ok(o.effect))).toBe(true)
    }
  })
})
describe('autopilot', () => {
  it('takes 1.7 to 7 seconds, like a person', () => {
    const d = Array.from({ length: 3000 }, () => humanDelay(Math.random, Math.random() < 0.2))
    expect(Math.min(...d)).toBeGreaterThanOrEqual(1700)
    expect(Math.max(...d)).toBeLessThanOrEqual(7000)
    expect(new Set(d.map((x) => Math.round(x / 500))).size).toBeGreaterThan(6)
  })
})

describe('recorded game behind the menu', () => {
  it('is a legal game with a winner', () => {
    expect(replay('daisy', DEMO)?.result?.reason).toBe('goal')
  })
})
describe('unfinished game', () => {
  const box = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => box.get(k) ?? null, setItem: (k: string, v: string) => box.set(k, v), removeItem: (k: string) => box.delete(k) })
  it('comes back as it was left, and nonsense is ignored', () => {
    keepGame({ level: 3, me: 2, layout: 'classic', moves: [1, 2] })
    expect(savedGame()).toEqual({ level: 3, me: 2, layout: 'classic', moves: [1, 2] })
    keepGame({ duo: ['Ada', ''], layout: 'daisy', moves: [7] })
    expect(savedGame()).toEqual({ duo: ['Ada', ''], layout: 'daisy', moves: [7] })
    for (const bad of ['{"duo":["a"],"layout":"daisy","moves":[1]}', '{', '{}', '{"level":9,"me":1,"layout":"daisy","moves":[1]}', '{"level":1,"me":1,"layout":"daisy","moves":[]}']) {
      box.set('hexodus-game', bad)
      expect(savedGame()).toBeNull()
    }
    keepGame(null)
    expect(savedGame()).toBeNull()
  })
})
describe('quick taps', () => {
  const setup = () => {
    const on: Record<string, (e: unknown) => void> = {}
    let fired = 0
    onTaps({ addEventListener: (k: string, f: never) => (on[k] = f) } as unknown as HTMLElement, () => fired++)
    return { tap: (t: number, long = 50) => (on.pointerdown!({ button: 0, timeStamp: t }), on.pointerup!({ button: 0, timeStamp: t + long })), get fired() { return fired } }
  }
  it('three in a row fire once, slow ones and a long press do not', () => {
    const a = setup()
    for (let i = 0; i < 5; i++) a.tap(i * 200)
    expect(a.fired).toBe(1)
    a.tap(5 * 200)
    expect(a.fired).toBe(2)
    const b = setup()
    for (let i = 0; i < 6; i++) b.tap(i * 900)
    expect(b.fired).toBe(0)
    const c = setup()
    for (let i = 0; i < 2; i++) c.tap(i * 200)
    c.tap(400, 1600)
    c.tap(2100)
    expect(c.fired).toBe(0)
  })
})
describe('long press', () => {
  it('fires after 3 s and suppresses the following click, while shorter presses do not', () => {
    vi.useFakeTimers()
    try {
      const on: Record<string, (e: unknown) => void> = {}
      let fired = 0
      onLongPress({ addEventListener: (k: string, f: never) => (on[k] = f) } as unknown as HTMLElement, () => fired++, TACTICS_HOLD_MS)
      // short press: does not fire, click passes through
      on.pointerdown!({ button: 0, clientX: 10, clientY: 10 })
      vi.advanceTimersByTime(TACTICS_HOLD_MS - 100)
      on.pointerup!({})
      expect(fired).toBe(0)
      let stopped = false
      on.click!({ preventDefault: () => (stopped = true), stopImmediatePropagation: () => (stopped = true) })
      expect(stopped).toBe(false)
      // full 3 s hold: fires once and suppresses the subsequent click
      on.pointerdown!({ button: 0, clientX: 10, clientY: 10 })
      vi.advanceTimersByTime(TACTICS_HOLD_MS)
      expect(fired).toBe(1)
      on.pointerup!({})
      on.click!({ preventDefault: () => (stopped = true), stopImmediatePropagation: () => (stopped = true) })
      expect(stopped).toBe(true)
      // next normal click passes through again
      stopped = false
      on.click!({ preventDefault: () => (stopped = true), stopImmediatePropagation: () => (stopped = true) })
      expect(stopped).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})
describe('secret tactics chapters', () => {
  it('every scripted move is legal and every rejected push is illegal', async () => {
    const list = (s: string) => (s ? s.split(' ').map(at) : [])
    for (const ch of tacticChapters) {
      let board = new Uint8Array(CELLS + 1)
      let movesPlayed = 0
      const fake = {
        pose() {},
        put(black: string, white = '') {
          board = new Uint8Array(CELLS + 1)
          for (const x of list(black)) board[x] = BLACK
          for (const x of list(white)) board[x] = WHITE
        },
        show(b: Uint8Array) { board = b.slice() },
        note() {},
        mark() {},
        marks() {},
        wave() {},
        tag() {},
        untag() {},
        choose(cells: string) {
          for (const x of list(cells)) expect(board[x]).not.toBe(0)
        },
        async wait() {},
        async fall() {},
        async play(cells: string, dir: number) {
          const sel = list(cells)
          const me = board[sel[0]!] as 1 | 2
          expect(me).toBeGreaterThan(0)
          const o = options(board, me, sel).find((x) => x.dir === dir)
          expect(o, `${ch.title}: illegal move ${cells} dir=${dir}`).toBeTruthy()
          const all = [...o!.effect.own.map((s) => ({ ...s, v: me })), ...o!.effect.pushed.map((s) => ({ ...s, v: board[s.from]! }))]
          for (const s of all) board[s.from] = 0
          for (const s of all) if (s.to < CELLS) board[s.to] = s.v
          movesPlayed++
        },
        async nope(cells: string, dir: number) {
          const sel = list(cells)
          const me = board[sel[0]!] as 1 | 2
          expect(me).toBeGreaterThan(0)
          const o = options(board, me, sel).find((x) => x.dir === dir)
          expect(o, `${ch.title}: expected illegal move ${cells} dir=${dir}`).toBeUndefined()
        },
      }
      await ch.run(fake as never)
      expect(movesPlayed >= 0).toBe(true)
    }
  })
})
