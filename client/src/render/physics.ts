/**
 * The fall of a marble as a rigid body: it rolls to the rim, tips over the rounded edge, falls freely, dives into the
 * melt, is carried up once more and sinks. The whole path is worked out at the moment of the push, so that camera and
 * slow motion know what is coming; the stage only plays it back. Units: a marble's radius is 0.44; seconds.
 */
import { APOTHEM, edgeAt, LAVA_Y, MARBLE_R } from './coords.ts'

export const G = 9.8
/** The plate's edge is a quarter round of this radius (board.ts draws it), below it a straight side. */
const ROUND = 0.105
const SIDE = 0.5
const R = MARBLE_R
/** Polished stone on polished stone. */
const FRICTION = 0.32
const DT = 1 / 600
/** Seconds after the blow at which the closing hole has pushed up its jet and starts to lift the marble. */
const RISE = 0.62
/** One state is kept every so many steps. */
const KEEP = 4

export interface Track {
  /** Seconds between two stored states. */
  step: number
  n: number
  /** x, y, z per state. */
  pos: Float32Array
  /** The turn since the start, as x, y, z, w per state. */
  turn: Float32Array
  /** When it begins to tip, loses touch with the plate, strikes the lava, and is gone. */
  tips: number
  leaves: number
  strikes: number
  gone: number
  /** Unit vector out over the edge where it leaves. */
  out: { x: number; z: number }
  speed: number
}

/** How far a point lies outside the hexagon (negative: on it), roughly in units of length. */
const outside = (x: number, z: number): number => Math.hypot(x, z) - edgeAt(Math.atan2(z, x), APOTHEM)
function gradient(x: number, z: number): [number, number, number] {
  const e = 1e-3
  const gx = (outside(x + e, z) - outside(x - e, z)) / (2 * e)
  const gz = (outside(x, z + e) - outside(x, z - e)) / (2 * e)
  const l = Math.hypot(gx, gz) || 1
  return [gx / l, gz / l, l]
}

/** Share of the ball below a surface `depth` above its centre. */
export function submerged(depth: number): number {
  const h = Math.max(0, Math.min(2 * R, depth + R))
  return (h * h * (3 * R - h)) / (4 * R ** 3)
}

export function plunge(x: number, z: number, vx: number, vz: number): Track {
  const p = [x, R, z] as [number, number, number]
  const v = [vx, 0, vz] as [number, number, number]
  // rolling without slipping
  const w = [vz / R, 0, -vx / R] as [number, number, number]
  const q = [0, 0, 0, 1] as [number, number, number, number]
  const pos: number[] = []
  const turn: number[] = []
  const t = { tips: -1, leaves: -1, strikes: -1, gone: -1, speed: 0 }
  let out = { x: 1, z: 0 }
  let i = 0
  for (; i < 12 / DT; i++) {
    const now = i * DT
    if (i % KEEP === 0) {
      pos.push(...p)
      turn.push(...q)
    }
    v[1] -= G * DT
    if (t.strikes < 0) {
      // the plate: a slab whose rim is a quarter round, that is a smaller slab blown up by ROUND
      const [gx, gz, l] = gradient(p[0], p[2])
      const d = outside(p[0], p[2]) / l
      const side = Math.max(0, d)
      const up = Math.max(0, p[1] + ROUND)
      const far = Math.hypot(side, up)
      if (p[1] > -SIDE && far > 0 && far - ROUND < R) {
        const n = [(side * gx) / far, up / far, (side * gz) / far] as const
        if (d > 0 && t.tips < 0) t.tips = now
        const vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2]
        const over = R - (far - ROUND)
        for (let k = 0; k < 3; k++) p[k]! += n[k]! * over
        if (vn < 0) {
          for (let k = 0; k < 3; k++) v[k]! -= n[k]! * vn
          // friction at the point of contact turns the ball until it rolls; it never exceeds what the pressure allows
          const c = [-n[0] * R, -n[1] * R, -n[2] * R] as const
          const s = [v[0] + w[1] * c[2] - w[2] * c[1], v[1] + w[2] * c[0] - w[0] * c[2], v[2] + w[0] * c[1] - w[1] * c[0]] as const
          const slip = Math.hypot(...s)
          if (slip > 1e-9) {
            const j = Math.min((2 / 7) * slip, FRICTION * -vn)
            const f = s.map((a) => (-a / slip) * j) as [number, number, number]
            for (let k = 0; k < 3; k++) v[k]! += f[k]!
            const m = 2.5 / (R * R)
            w[0] += (c[1] * f[2] - c[2] * f[1]) * m
            w[1] += (c[2] * f[0] - c[0] * f[2]) * m
            w[2] += (c[0] * f[1] - c[1] * f[0]) * m
          }
          out = { x: gx, z: gz }
          t.leaves = now
        }
      }
      if (p[1] <= LAVA_Y + R) {
        t.strikes = now
        t.speed = Math.hypot(...v)
        // breaking the crust costs a part of the momentum at once
        for (let k = 0; k < 3; k++) v[k]! *= 0.72
      }
    } else {
      const age = now - t.strikes
      const sub = submerged(LAVA_Y - p[1])
      // melt is hardly heavier than stone and very thick. The hole it tore closes and carries it up; then its heat has
      // gone through, the crust lets go, and it sinks
      const well = age > RISE ? 3 * Math.sin(Math.PI * Math.min(1, (age - RISE) / 0.75)) : 0
      const float = 1.3 - 0.52 * Math.min(1, Math.max(0, (age - 1.8) / 1.1))
      const fast = Math.hypot(...v)
      const drag = sub * (4.6 + 0.3 * fast)
      const damp = 1 / (1 + drag * DT)
      v[0] *= damp
      v[2] *= damp
      v[1] = (v[1] + (G * float * sub + drag * well) * DT) * damp
      const still = Math.exp(-3.2 * sub * DT)
      for (let k = 0; k < 3; k++) w[k]! *= still
      if (age > 2.3 && p[1] < LAVA_Y - R * 1.25) break
    }
    for (let k = 0; k < 3; k++) p[k]! += v[k]! * DT
    // turn: q += ½ ω q
    const h = DT / 2
    const [a, b, c, d] = q
    q[0] += h * (w[0] * d + w[1] * c - w[2] * b)
    q[1] += h * (w[1] * d + w[2] * a - w[0] * c)
    q[2] += h * (w[2] * d + w[0] * b - w[1] * a)
    q[3] += h * (-w[0] * a - w[1] * b - w[2] * c)
    const l = 1 / Math.hypot(...q)
    for (let k = 0; k < 4; k++) q[k]! *= l
  }
  t.gone = i * DT
  return { step: DT * KEEP, n: pos.length / 3, pos: Float32Array.from(pos), turn: Float32Array.from(turn), ...t, out }
}

/** Reads a stored row of numbers at a time in between. */
export function read(t: Track, from: Float32Array, width: number, time: number, to: number[]): void {
  const f = Math.max(0, Math.min(t.n - 1.001, time / t.step))
  const i = Math.floor(f)
  for (let k = 0; k < width; k++) to[k] = from[i * width + k]! * (1 - f + i) + from[(i + 1) * width + k]! * (f - i)
}
