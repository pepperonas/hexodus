/**
 * The ground under the game, as plain numbers: noise, where the rock stands, its columns. No Three.js here: a worker
 * computes it while the page is still loading its code (ground-worker.ts), and it comes out the same every time.
 */
import { LAVA_Y } from './coords.ts'

/** The simulated lake reaches this far from the centre in x and z; beyond it is mirrored. */
export const LAKE = 36
/** Texels along one side of the noise and of the map of the shore. */
export const NOISE = 256
export const SHORE = 256

/** Random numbers that can be handed over: whoever goes on with `state` gets the same ones. */
export class Rng {
  constructor(public state: number) {}
  readonly next = (): number => (this.state = (Math.imul(this.state, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff
}
/** Three's vector, as far as it is needed here. */
class Vec {
  constructor(public x: number, public y: number, public z: number) {}
  clone(): Vec {
    return new Vec(this.x, this.y, this.z)
  }
  length(): number {
    return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z)
  }
  normalize(): this {
    const k = 1 / (this.length() || 1)
    this.x *= k
    this.y *= k
    this.z *= k
    return this
  }
  addScaledVector(v: Vec, k: number): this {
    this.x += v.x * k
    this.y += v.y * k
    this.z += v.z * k
    return this
  }
  negate(): this {
    this.x = -this.x
    this.y = -this.y
    this.z = -this.z
    return this
  }
}
const smoothstep = (x: number, a: number, b: number): number => {
  if (x <= a) return 0
  if (x >= b) return 1
  const t = (x - a) / (b - a)
  return t * t * (3 - 2 * t)
}

export interface Columns {
  pos: Float32Array<ArrayBuffer>
  nor: Int8Array<ArrayBuffer>
  tan: Int8Array<ArrayBuffer>
  uv: Float32Array<ArrayBuffer>
  tone: Uint8Array<ArrayBuffer>
}

/** A tiling 256² noise: four independent fractal value noises, one per channel. */
export function makeNoise(): Uint8Array<ArrayBuffer> {
  const N = NOISE
  const data = new Uint8Array(N * N * 4)
  let s = 1234567
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)
  const at0 = new Int32Array(N)
  const at1 = new Int32Array(N)
  const ease = new Float64Array(N)
  for (let ch = 0; ch < 4; ch++) {
    const acc = new Float32Array(N * N)
    let amp = 1
    for (let cells = 4; cells <= 128; cells *= 2) {
      const g = new Float32Array(cells * cells)
      for (let i = 0; i < g.length; i++) g[i] = rnd()
      // the same weights for rows and columns
      for (let i = 0; i < N; i++) {
        const f = (i / N) * cells
        const i0 = Math.floor(f)
        const u = f - i0
        at0[i] = i0
        at1[i] = (i0 + 1) % cells
        ease[i] = u * u * u * (u * (u * 6 - 15) + 10)
      }
      for (let y = 0, o = 0; y < N; y++) {
        const r0 = at0[y]! * cells
        const r1 = at1[y]! * cells
        const sv = ease[y]!
        for (let x = 0; x < N; x++, o++) {
          const a = at0[x]!
          const b = at1[x]!
          const su = ease[x]!
          const top = g[r0 + a]! + (g[r0 + b]! - g[r0 + a]!) * su
          const bot = g[r1 + a]! + (g[r1 + b]! - g[r1 + a]!) * su
          acc[o]! += (top + (bot - top) * sv) * amp
        }
      }
      amp *= 0.5
    }
    let lo = Infinity
    let hi = -Infinity
    for (const v of acc) {
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
    for (let i = 0; i < N * N; i++) data[i * 4 + ch] = ((acc[i]! - lo) / (hi - lo)) * 255
  }
  return data
}

type P = { x: number; z: number }
const STEP = 2.05
export const N = 38
const W = 2 * N + 1
export const at = (q: number, k: number) => (q + N) * W + (k + N)

/** Where the columns stand: a disturbed honeycomb with bays and islands, low at the lake, a crater wall far out. */
export class Ground {
  readonly px = new Float32Array(W * W)
  readonly pz = new Float32Array(W * W)
  /** Height of the top, NaN where the lake is open. */
  readonly top = new Float32Array(W * W).fill(NaN)

  constructor(readonly rng: Rng) {
    const r = rng.next
    for (let q = -N; q <= N; q++) for (let k = -N; k <= N; k++) {
      const i = at(q, k)
      this.px[i] = (q + k / 2) * STEP + (r() - 0.5) * 1.2
      this.pz[i] = k * STEP * 0.866 + (r() - 0.5) * 1.2
    }
    for (let q = -N + 2; q <= N - 2; q++) for (let k = -N + 2; k <= N - 2; k++) {
      const i = at(q, k)
      const x = this.px[i]!
      const z = this.pz[i]!
      const d = Math.hypot(x, z)
      if (d < 12.5 || d > 54) continue
      const wall = smoothstep(d, 24, 46)
      const clump = Math.sin(x * 0.21 + 1.3) * Math.cos(z * 0.19 - 0.6) + Math.sin(x * 0.07 - z * 0.09) * 0.8 + Math.sin(x * 0.47 + z * 0.31) * 0.28
      const here = 0.02 + wall * 1.1 + clump * 0.55 + (r() - 0.5) * 0.34
      if (here < 0.12) continue
      // neighbours stand at nearly the same height and break off in steps
      const raw = 0.5 + Math.max(0, clump) * 3.6 + wall * (9.5 + clump * 4.5) + Math.sin(x * 0.6) * Math.cos(z * 0.55) * 1.1
      const broken = r() < 0.1 ? 0.8 + r() * 1.6 : 0
      this.top[i] = LAVA_Y + Math.max(0.3, Math.round(raw / 0.85) * 0.85 + (r() - 0.5) * 0.8 - (here < 0.3 ? 0.9 : 0) - broken)
    }
  }
  has(q: number, k: number): boolean {
    return Math.abs(q) <= N && Math.abs(k) <= N && !Number.isNaN(this.top[at(q, k)]!)
  }
  /** Nearest lattice point to a place. */
  private nearest(x: number, z: number): { q: number; k: number; i: number } {
    const k0 = Math.round(z / (STEP * 0.866))
    const q0 = Math.round(x / STEP - k0 / 2)
    let bd = Infinity
    let bq = q0
    let bk = k0
    let bi = 0
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const q = q0 + a
      const k = k0 + b
      if (Math.abs(q) > N || Math.abs(k) > N) continue
      const i = at(q, k)
      const dx = this.px[i]! - x
      const dz = this.pz[i]! - z
      const d = dx * dx + dz * dz
      if (d < bd) [bd, bq, bk, bi] = [d, q, k, i]
    }
    return { q: bq, k: bk, i: bi }
  }
  /** Height of whatever lies below a point: a column's top, or the lake. */
  floor(x: number, z: number): number {
    const t = this.top[this.nearest(x, z).i]!
    return Number.isNaN(t) ? LAVA_Y : t
  }
  /** Open lake with some room around? */
  open(x: number, z: number, room = 1.6): boolean {
    for (let i = 0; i < 6; i++) if (this.floor(x + Math.cos(i * 1.047) * room, z + Math.sin(i * 1.047) * room) > LAVA_Y) return false
    return this.floor(x, z) === LAVA_Y
  }
  /** Distance from the rock over the lake, 0–4 units, as a texture. */
  map(size = SHORE): Uint8Array<ArrayBuffer> {
    const data = new Uint8Array(size * size)
    const { px, pz, top } = this
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const x = ((i + 0.5) / size - 0.5) * 2 * LAKE
      const z = ((j + 0.5) / size - 0.5) * 2 * LAKE
      const n = this.nearest(x, z)
      let best = Infinity
      const qa = Math.max(-N, n.q - 3)
      const qb = Math.min(N, n.q + 3)
      const ka = Math.max(-N, n.k - 3)
      const kb = Math.min(N, n.k + 3)
      for (let q = qa; q <= qb; q++) for (let k = ka, c = at(q, ka); k <= kb; k++, c++) {
        const h = top[c]!
        if (h !== h) continue // open lake
        const dx = px[c]! - x
        const dz = pz[c]! - z
        const dd = dx * dx + dz * dz
        if (dd < best) best = dd
      }
      data[j * size + i] = Math.max(0, Math.min(1, (Math.sqrt(best) - 1.02) / 4)) * 255
    }
    return data
  }

  /** Every column is one cell of the Voronoi diagram over the lattice, stacked from blocks with worn, chipped rims. */
  columns(): Columns {
    const r = this.rng.next
    // straight into the buffers the graphics card gets: some 240,000 corners, and the player waits
    let room = 262144
    let n = 0
    let pos = new Float32Array(room * 3)
    let nor = new Int8Array(room * 3)
    let tan = new Int8Array(room * 3)
    let uv = new Float32Array(room * 2)
    let tone = new Uint8Array(room * 3)
    const grow = <T extends Float32Array | Int8Array | Uint8Array>(a: T): T => {
      const b = new (a.constructor as new (n: number) => T)(a.length * 2)
      b.set(a)
      return b
    }
    const V = Vec
    let lit = 0
    const put = (p: Vec, m: Vec, t: Vec, u: number, v: number, shade: number, rim: number) => {
      if (n === room) {
        room *= 2
        pos = grow(pos)
        nor = grow(nor)
        tan = grow(tan)
        uv = grow(uv)
        tone = grow(tone)
      }
      const i = n * 3
      pos[i] = p.x
      pos[i + 1] = p.y
      pos[i + 2] = p.z
      nor[i] = m.x * 127
      nor[i + 1] = m.y * 127
      nor[i + 2] = m.z * 127
      tan[i] = t.x * 127
      tan[i + 1] = t.y * 127
      tan[i + 2] = t.z * 127
      tone[i] = Math.min(255, shade * 160)
      tone[i + 1] = rim * 255
      tone[i + 2] = lit * 255
      uv[n * 2] = u
      uv[n * 2 + 1] = v
      n++
    }
    for (let q = -N + 2; q <= N - 2; q++) for (let k = -N + 2; k <= N - 2; k++) {
      if (!this.has(q, k)) continue
      const i0 = at(q, k)
      const c: P = { x: this.px[i0]!, z: this.pz[i0]! }
      const y = this.top[i0]!
      const far = Math.hypot(c.x, c.z) > 33
      let poly: (P & { to: number })[] = [[-3, -3], [3, -3], [3, 3], [-3, 3]].map(([x, z]) => ({ x: c.x + x!, z: c.z + z!, to: -1 }))
      let open = 0
      let all = 0
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
        const hex = Math.max(Math.abs(a), Math.abs(b), Math.abs(a + b))
        if (!hex || hex > 3) continue
        const w = 1 / (hex * hex)
        all += w
        if (!this.has(q + a, k + b)) open += w
        if (hex > 2) continue
        const o = at(q + a, k + b)
        const nx = this.px[o]! - c.x
        const nz = this.pz[o]! - c.z
        const lim = (this.px[o]! ** 2 + this.pz[o]! ** 2 - c.x * c.x - c.z * c.z) / 2
        const cut: typeof poly = []
        poly.forEach((p, i) => {
          const e = poly[(i + 1) % poly.length]!
          const s0 = p.x * nx + p.z * nz - lim
          const s1 = e.x * nx + e.z * nz - lim
          const x = { x: p.x + ((e.x - p.x) * s0) / (s0 - s1), z: p.z + ((e.z - p.z) * s0) / (s0 - s1) }
          // `to`: which neighbour lies beyond the edge that starts here
          if (s0 <= 0) cut.push(s1 > 0 ? p : p)
          if (s0 <= 0 && s1 > 0) cut.push({ ...x, to: o })
          else if (s0 > 0 && s1 <= 0) cut.push({ ...x, to: p.to })
        })
        poly = cut
      }
      lit = Math.min(1, 0.05 + (open / all) * 1.9)
      // worn outline: every edge gets points in between, set back a little at random
      const rim: (P & { to: number })[] = []
      poly.forEach((p, i) => {
        const e = poly[(i + 1) % poly.length]!
        const len = Math.hypot(e.x - p.x, e.z - p.z)
        if (len < 0.1) return
        const parts = far ? 1 : Math.max(1, Math.round(len / 0.42))
        for (let m = 0; m < parts; m++) {
          const f = m / parts
          const back = (m === 0 ? 0.045 : 0) + r() * 0.05
          const x = p.x + (e.x - p.x) * f
          const z = p.z + (e.z - p.z) * f
          rim.push({ x: x + (c.x - x) * back, z: z + (c.z - z) * back, to: p.to })
        }
      })
      if (rim.length < 3) continue
      const shade = 0.62 + r() * 0.62
      const tx = (r() - 0.5) * 0.2
      const tz = (r() - 0.5) * 0.2
      const dome = (r() - 0.35) * 0.16
      const lay = (p: P, s: number, dy: number) => {
        const x = c.x + (p.x - c.x) * s
        const z = c.z + (p.z - c.z) * s
        return new V(x, y + dy + (x - c.x) * tx + (z - c.z) * tz, z)
      }
      const chip = rim.map(() => (r() < 0.16 ? 0.5 + r() * 0.9 : r() * 0.45))
      const middle = new V(c.x, y + dome, c.z)
      const inner = rim.map((p, i) => lay(p, 0.88 - chip[i]! * 0.13, 0))
      const outer = rim.map((p, i) => lay(p, 0.985, -0.06 - chip[i]! * 0.3))
      const turn = r() * 6.28
      const [cs, sn, off] = [Math.cos(turn), Math.sin(turn), r() * 9]
      const tTop = new V(cs, 0, sn)
      const top = (p: Vec, nn: Vec, s: number, rr: number) => put(p, nn, tTop, (cs * p.x + sn * p.z) * 0.2 + off, (sn * p.x - cs * p.z) * 0.2 + off, s, rr)
      const up = new V(-tx, 1, -tz).normalize()
      const M = rim.length
      // the joints of this column: blocks of one to two and a half units
      const joints = [0]
      while (joints.at(-1)! < y - LAVA_Y + 1) joints.push(joints.at(-1)! + (far ? 6 : 0.9 + r() * 1.7))
      const width = joints.map((_, i) => (i ? 0.955 + r() * 0.04 : 0.985))
      let run = off
      for (let i = 0; i < M; i++) {
        const j = (i + 1) % M
        const [a, b, ia, ib] = [outer[i]!, outer[j]!, inner[i]!, inner[j]!]
        const t = new V(b.x - a.x, 0, b.z - a.z)
        const len = t.length()
        t.normalize()
        const side = new V(t.z, 0, -t.x)
        const bev = up.clone().addScaledVector(side, 0.9).normalize()
        const soft = up.clone().addScaledVector(side, 0.16).normalize()
        for (const [p, nn, rr] of [[middle, up, 1], [ib, soft, 1], [ia, soft, 1]] as const) top(p, nn, shade, rr)
        for (const [p, nn, rr] of [[ia, soft, 1], [ib, soft, 1], [b, bev, 0.85], [ia, soft, 1], [b, bev, 0.85], [a, bev, 0.85]] as const) top(p, nn, shade * 1.12, rr)
        // the wall, only as far down as it can be seen: to the neighbour's top or into the lake
        const nTop = rim[i]!.to >= 0 ? this.top[rim[i]!.to]! : NaN
        const low = Number.isNaN(nTop) ? LAVA_Y - 0.9 : nTop - 0.5
        const back = t.clone().negate()
        for (let s = 0; s + 1 < joints.length; s++) {
          const ya = s === 0 ? null : y - joints[s]!
          if ((ya ?? y) < low) break
          const yb = y - joints[s + 1]!
          const at0 = (p: P, w: number, yy: number) => new V(c.x + (p.x - c.x) * w, yy, c.z + (p.z - c.z) * w)
          const g = 0.05
          const a0 = ya === null ? a : at0(rim[i]!, width[s]!, ya - g)
          const b0 = ya === null ? b : at0(rim[j]!, width[s]!, ya - g)
          const a1 = at0(rim[i]!, width[s + 1]! + 0.012, yb)
          const b1 = at0(rim[j]!, width[s + 1]! + 0.012, yb)
          const dark = Number.isNaN(nTop) ? 0.7 : 0.45
          const quad = (p0: Vec, p1: Vec, p2: Vec, p3: Vec, nn: Vec, r0: number, r1: number) => {
            const w = (p: Vec, u: number, rr: number) => put(p, nn, back, -u * 0.2, p.y * 0.2 + off, shade, rr)
            w(p0, run, r0); w(p1, run + len, r0); w(p2, run + len, r1)
            w(p0, run, r0); w(p2, run + len, r1); w(p3, run, r1)
          }
          quad(a0, b0, b1, a1, side, s === 0 ? 0.8 : dark, dark * 0.6)
          // the joint: a shadowed groove
          if (!far && yb > low) quad(a1, b1, at0(rim[j]!, width[s + 1]!, yb - g), at0(rim[i]!, width[s + 1]!, yb - g), new V(side.x, -0.5, side.z).normalize(), 0.12, 0.12)
        }
        run += len
      }
    }
    return { pos: pos.slice(0, n * 3), nor: nor.slice(0, n * 3), tan: tan.slice(0, n * 3), uv: uv.slice(0, n * 2), tone: tone.slice(0, n * 3) }
  }
}

export const SEED = 4711
/** Where the random numbers stand after the columns: those who come later need not wait for them (tested). */
export const AFTER_COLUMNS = 2139061194
export interface GroundData {
  noise: Uint8Array<ArrayBuffer>
  shore: Uint8Array<ArrayBuffer>
  columns: Columns
}
export function makeGround(): GroundData {
  const noise = makeNoise()
  const g = new Ground(new Rng(SEED))
  return { noise, shore: g.map(), columns: g.columns() }
}
