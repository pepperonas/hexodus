import { CELLS, DIRS, effectOf, encode, isLegal, OFF, Q, R, next, type Color, type Effect, type Move } from '../../shared/game/index.ts'
import { VX, VZ, X, Z } from './render/coords.ts'

export interface Option {
  move: Move
  dir: number
  effect: Effect
  /** Cells that stand for this move when tapped. */
  cells: number[]
}

/** Direction from a to b if they lie on one line, with the number of steps. */
export function lineTo(a: number, b: number): { dir: number; n: number } | null {
  const dq = Q[b]! - Q[a]!
  const dr = R[b]! - R[a]!
  const n = Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr))
  if (!n) return null
  const dir = DIRS.findIndex(([q, r]) => q * n === dq && r * n === dr)
  return dir < 0 ? null : { dir, n }
}

/** Own marbles from `a` towards `b`, at most three; as far as the line is unbroken. */
export function dragLine(b: Uint8Array, me: Color, from: number, to: number): number[] {
  const l = lineTo(from, to)
  const out = [from]
  if (!l) return out
  let c = from
  for (let i = 0; i < Math.min(2, l.n); i++) {
    c = next(c, l.dir)
    if (c === OFF || b[c] !== me) break
    out.push(c)
  }
  return out
}

/** The selection after tapping an own marble: extends a line, shortens it, or starts anew. */
export function tap(sel: readonly number[], cell: number, b: Uint8Array, me: Color): number[] {
  if (sel.includes(cell)) return sel.length === 1 ? [] : sel.length === 3 && sel[1] === cell ? [cell] : sel.filter((c) => c !== cell)
  if (!sel.length || sel.length === 3) return [cell]
  // the two ends decide: with the new marble they must span an unbroken line of at most three
  for (const [end, far] of [[sel[0]!, sel.at(-1)!], [sel.at(-1)!, sel[0]!]] as const) {
    const line = dragLine(b, me, far, cell)
    if (line.at(-1) === cell && line.includes(end)) return line
  }
  return [cell]
}

export function options(b: Uint8Array, me: Color, sel: readonly number[]): Option[] {
  const out: Option[] = []
  if (!sel.length) return out
  const l = sel.length > 1 ? lineTo(sel[0]!, sel.at(-1)!) : null
  const axis = l ? l.dir % 3 : -1
  // `start`: the end from which the line runs along its axis
  const start = l && l.dir >= 3 ? sel.at(-1)! : sel[0]!
  const end = l && l.dir >= 3 ? sel[0]! : sel.at(-1)!
  for (let dir = 0; dir < 6; dir++) {
    const inline = !l || dir % 3 === axis
    const move = inline ? encode(!l || dir === axis ? start : end, dir) : encode(start, dir, 1 + axis * 2 + sel.length - 2)
    if (!isLegal(b, me, move)) continue
    const effect = effectOf(b, move)
    const front = effect.own.at(-1)!.to
    out.push({ move, dir, effect, cells: inline ? [front, ...effect.pushed.map((p) => p.to).filter((c) => c < CELLS)] : effect.own.map((s) => s.to) })
  }
  return out
}

/** The move meant by a point on the board: the option that owns the cell, or the nearest in angle if several do. */
export function optionAt(opts: readonly Option[], sel: readonly number[], cell: number, x: number, z: number): Option | null {
  const hit = opts.filter((o) => o.cells.includes(cell))
  return nearest(hit, sel, x, z)
}
export function nearest(opts: readonly Option[], sel: readonly number[], x: number, z: number): Option | null {
  let mx = 0
  let mz = 0
  for (const c of sel) {
    mx += X[c]! / sel.length
    mz += Z[c]! / sel.length
  }
  const len = Math.hypot(x - mx, z - mz) || 1
  let best: Option | null = null
  let top = -2
  for (const o of opts) {
    const s = ((x - mx) * VX[o.dir]! + (z - mz) * VZ[o.dir]!) / len
    if (s > top) {
      top = s
      best = o
    }
  }
  return best
}
