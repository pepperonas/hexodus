import { CELLS, EMPTY, NEXT, OFF, other, type Color } from './board.ts'

/**
 * A move is one small integer (it travels over the wire, indexes the history table and is trivially comparable):
 *   from + 64 * (dir + 6 * kind)
 * kind 0: in line. `from` is the rear marble, the whole own column in front of it (1–3) moves along `dir`.
 * kind 1–6: sideways. kind − 1 = axis * 2 + (count − 2); the line starts at `from` and runs along `axis` (0–2).
 */
export type Move = number
export const MOVE_SPACE = 64 * 6 * 7
export const encode = (from: number, dir: number, kind = 0): Move => from + 64 * (dir + 6 * kind)
export const fromOf = (m: Move): number => m & 63
export const dirOf = (m: Move): number => ((m / 64) | 0) % 6
export const kindOf = (m: Move): number => (m / 384) | 0

/** Own marbles in front of (and with) `from` along `dir`: 0 if the column is not movable, else 1–3. */
function inlineColumn(b: Uint8Array, me: Color, from: number, dir: number): number {
  let own = 1
  let c = NEXT[from * 6 + dir]!
  while (c !== OFF && b[c] === me) {
    if (++own > 3) return 0
    c = NEXT[c * 6 + dir]!
  }
  if (c === OFF) return 0
  if (b[c] === EMPTY) return own
  const foe = other(me)
  let opp = 0
  while (c !== OFF && b[c] === foe) {
    if (++opp >= own) return 0
    c = NEXT[c * 6 + dir]!
  }
  return c === OFF || b[c] === EMPTY ? own : 0
}

function sideways(b: Uint8Array, me: Color, from: number, dir: number, kind: number): boolean {
  const axis = (kind - 1) >> 1
  const count = ((kind - 1) & 1) + 2
  if (dir % 3 === axis) return false
  let c = from
  for (let i = 0; i < count; i++) {
    if (c === OFF || b[c] !== me) return false
    const to = NEXT[c * 6 + dir]!
    if (to === OFF || b[to] !== EMPTY) return false
    c = NEXT[c * 6 + axis]!
  }
  return true
}

/** Writes every legal move of `me` into `out` and returns how many there are. */
export function generate(b: Uint8Array, me: Color, out: Int32Array | number[]): number {
  let n = 0
  for (let from = 0; from < CELLS; from++) {
    if (b[from] !== me) continue
    for (let d = 0; d < 6; d++) if (inlineColumn(b, me, from, d)) out[n++] = from + 64 * d
    for (let axis = 0; axis < 3; axis++) {
      const second = NEXT[from * 6 + axis]!
      if (second === OFF || b[second] !== me) continue
      const third = NEXT[second * 6 + axis]!
      const three = third !== OFF && b[third] === me
      for (let d = 0; d < 6; d++) {
        if (d % 3 === axis) continue
        const a = NEXT[from * 6 + d]!
        const e = NEXT[second * 6 + d]!
        if (a === OFF || e === OFF || b[a] !== EMPTY || b[e] !== EMPTY) continue
        out[n++] = from + 64 * (d + 6 * (1 + axis * 2))
        if (!three) continue
        const f = NEXT[third * 6 + d]!
        if (f !== OFF && b[f] === EMPTY) out[n++] = from + 64 * (d + 6 * (2 + axis * 2))
      }
    }
  }
  return n
}

export function legalMoves(b: Uint8Array, me: Color): Move[] {
  const out: number[] = []
  generate(b, me, out)
  return out
}

/** Whether an arbitrary number (from the network) is a legal move here. */
export function isLegal(b: Uint8Array, me: Color, m: unknown): m is Move {
  if (typeof m !== 'number' || !Number.isInteger(m) || m < 0 || m >= MOVE_SPACE) return false
  const from = fromOf(m)
  if (from >= CELLS || b[from] !== me) return false
  const kind = kindOf(m)
  return kind === 0 ? inlineColumn(b, me, from, dirOf(m)) > 0 : sideways(b, me, from, dirOf(m), kind)
}

/** What a legal move does, marble by marble (for the picture and the hints). `to` = OFF: pushed over the rim. */
export interface Effect {
  own: { from: number; to: number }[]
  pushed: { from: number; to: number }[]
  dir: number
  inline: boolean
  captured: boolean
}

export function effectOf(b: Uint8Array, m: Move): Effect {
  const dir = dirOf(m)
  const kind = kindOf(m)
  const me = b[fromOf(m)] as Color
  const own: Effect['own'] = []
  const pushed: Effect['pushed'] = []
  let c = fromOf(m)
  if (kind === 0) {
    while (c !== OFF && b[c] === me) {
      own.push({ from: c, to: NEXT[c * 6 + dir]! })
      c = NEXT[c * 6 + dir]!
    }
    while (c !== OFF && b[c] !== EMPTY) {
      pushed.push({ from: c, to: NEXT[c * 6 + dir]! })
      c = NEXT[c * 6 + dir]!
    }
  } else {
    const axis = (kind - 1) >> 1
    const count = ((kind - 1) & 1) + 2
    for (let i = 0; i < count; i++) {
      own.push({ from: c, to: NEXT[c * 6 + dir]! })
      c = NEXT[c * 6 + axis]!
    }
  }
  return { own, pushed, dir, inline: kind === 0, captured: pushed.some((p) => p.to === OFF) }
}

/** Plays a legal move on the board in place; true if a marble went over the rim. */
export function play(b: Uint8Array, m: Move): boolean {
  const e = effectOf(b, m)
  const me = b[fromOf(m)] as Color
  for (const s of e.own) b[s.from] = EMPTY
  for (const s of e.pushed) b[s.from] = EMPTY
  for (const s of e.own) b[s.to] = me
  for (const s of e.pushed) if (s.to !== OFF) b[s.to] = other(me)
  return e.captured
}
