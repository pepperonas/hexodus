import * as THREE from 'three'
import { edgeAt, LAVA_Y } from './coords.ts'
import { COLD, shared } from './glsl.ts'
import { LAKE, LAKE_UV } from './lava.ts'

type P = { x: number; z: number }
const STEP = 2.05
const N = 38
const W = 2 * N + 1
const at = (q: number, k: number) => (q + N) * W + (k + N)

/** Where the columns stand: a disturbed honeycomb with bays and islands, low at the lake, a crater wall far out. */
export class Shore {
  readonly px = new Float32Array(W * W)
  readonly pz = new Float32Array(W * W)
  /** Height of the top, NaN where the lake is open. */
  readonly top = new Float32Array(W * W).fill(NaN)

  constructor(readonly r: () => number) {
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
      const wall = THREE.MathUtils.smoothstep(d, 24, 46)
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
  private nearest(x: number, z: number): { q: number; k: number; d: number; i: number } {
    const k0 = Math.round(z / (STEP * 0.866))
    const q0 = Math.round(x / STEP - k0 / 2)
    let best = { q: q0, k: k0, d: Infinity, i: 0 }
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const q = q0 + a
      const k = k0 + b
      if (Math.abs(q) > N || Math.abs(k) > N) continue
      const i = at(q, k)
      const d = Math.hypot(this.px[i]! - x, this.pz[i]! - z)
      if (d < best.d) best = { q, k, d, i }
    }
    return best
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
  map(size = 256): THREE.DataTexture {
    const data = new Uint8Array(size * size)
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const x = ((i + 0.5) / size - 0.5) * 2 * LAKE
      const z = ((j + 0.5) / size - 0.5) * 2 * LAKE
      const n = this.nearest(x, z)
      let d = 5
      for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
        if (!this.has(n.q + a, n.k + b)) continue
        const c = at(n.q + a, n.k + b)
        d = Math.min(d, Math.hypot(this.px[c]! - x, this.pz[c]! - z) - 1.02)
      }
      data[j * size + i] = Math.max(0, Math.min(1, d / 4)) * 255
    }
    const t = new THREE.DataTexture(data, size, size, THREE.RedFormat)
    t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping
    t.minFilter = t.magFilter = THREE.LinearFilter
    t.unpackAlignment = 1
    t.needsUpdate = true
    return t
  }

  /** Every column is one cell of the Voronoi diagram over the lattice, stacked from blocks with worn, chipped rims. */
  columns(): THREE.BufferGeometry {
    const { r } = this
    const pos: number[] = []
    const nor: number[] = []
    const tan: number[] = []
    const uv: number[] = []
    const tone: number[] = []
    const V = THREE.Vector3
    let lit = 0
    const put = (p: THREE.Vector3, n: THREE.Vector3, t: THREE.Vector3, u: number, v: number, shade: number, rim: number) => {
      pos.push(p.x, p.y, p.z)
      nor.push(n.x * 127, n.y * 127, n.z * 127)
      tan.push(t.x * 127, t.y * 127, t.z * 127)
      uv.push(u, v)
      tone.push(Math.min(255, shade * 160), rim * 255, lit * 255)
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
      const top = (p: THREE.Vector3, nn: THREE.Vector3, s: number, rr: number) => put(p, nn, tTop, (cs * p.x + sn * p.z) * 0.2 + off, (sn * p.x - cs * p.z) * 0.2 + off, s, rr)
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
          const quad = (p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3, nn: THREE.Vector3, r0: number, r1: number) => {
            const w = (p: THREE.Vector3, u: number, rr: number) => put(p, nn, back, -u * 0.2, p.y * 0.2 + off, shade, rr)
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
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Int8BufferAttribute(nor, 3, true))
    g.setAttribute('along', new THREE.Int8BufferAttribute(tan, 3, true))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('tone', new THREE.Uint8BufferAttribute(tone, 3, true))
    return g
  }

  /** The rock the board was cut from: a bundle of columns hanging under it, longest in the middle, broken at the ends. */
  underside(m: THREE.Material): THREE.InstancedMesh {
    const { r } = this
    const g = new THREE.CylinderGeometry(0.62, 0.5, 1, 6, 3).toNonIndexed()
    const p = g.attributes.position!
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
      const w = 1 + 0.07 * Math.sin(y * 11 + Math.atan2(z, x) * 3)
      p.setXYZ(i, x * w, y < -0.4 ? y + x * 0.12 - z * 0.07 : y, z * w)
    }
    g.computeVertexNormals()
    const list: THREE.Matrix4[] = []
    for (let q = -5; q <= 5; q++) for (let k = -5; k <= 5; k++) {
      const x = (q + k / 2) * 0.98 + (r() - 0.5) * 0.24
      const z = k * 0.85 + (r() - 0.5) * 0.24
      const th = Math.atan2(z, x)
      const d = Math.hypot(x, z) / (edgeAt(th) - 0.42)
      if (d > 1) continue
      const len = 0.5 + 6.2 * (1 - d) ** 1.25 * (0.72 + r() * 0.5) + r() * 0.9
      const s = 0.94 + r() * 0.16
      list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, -0.5 - len / 2, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 6 + (r() - 0.5) * 0.4, 0)), new THREE.Vector3(s, len, s)))
    }
    const mesh = new THREE.InstancedMesh(g, m, list.length)
    list.forEach((t, i) => mesh.setMatrixAt(i, t))
    mesh.frustumCulled = false
    return mesh
  }

  /** Fallen blocks at the shore and rubble on the tops. */
  boulders(m: THREE.Material): THREE.InstancedMesh {
    const { r } = this
    const g = new THREE.IcosahedronGeometry(1, 3)
    const p = g.attributes.position!
    // cut a ball with random planes: angular like broken basalt, not round
    const cuts = Array.from({ length: 11 }, () => ({ n: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), d: 0.52 + r() * 0.3 }))
    const v = new THREE.Vector3()
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
      for (const c of cuts) {
        const over = v.dot(c.n) - c.d
        if (over > 0) v.addScaledVector(c.n, -over)
      }
      const f = 1 + 0.045 * Math.sin(v.x * 9 + v.y * 5) * Math.cos(v.z * 8 - v.y * 4)
      p.setXYZ(i, v.x * f, v.y * f, v.z * f)
    }
    g.computeVertexNormals()
    const list: THREE.Matrix4[] = []
    const q = new THREE.Quaternion()
    const add = (x: number, y: number, z: number, s: number) => {
      q.setFromEuler(new THREE.Euler(r() * 6.28, r() * 6.28, r() * 6.28))
      list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s * (0.8 + r() * 0.6), s * (0.6 + r() * 0.5), s * (0.8 + r() * 0.6))))
    }
    for (let a = -N + 3; a <= N - 3; a++) for (let b = -N + 3; b <= N - 3; b++) {
      const i = at(a, b)
      const x = this.px[i]!
      const z = this.pz[i]!
      if (Math.hypot(x, z) > 34) continue
      if (this.has(a, b)) {
        const n = r() < 0.2 ? 1 + Math.floor(r() * 3) : 0
        for (let m2 = 0; m2 < n; m2++) {
          const s = 0.07 + r() ** 2 * 0.3
          add(x + (r() - 0.5) * 1.1, this.top[i]! + s * 0.3, z + (r() - 0.5) * 1.1, s)
        }
        continue
      }
      const beside = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]].filter(([u, w]) => this.has(a + u!, b + w!)).length
      if (!beside || r() > 0.34 + beside * 0.12) continue
      const n = 1 + Math.floor(r() * 3)
      for (let m2 = 0; m2 < n; m2++) {
        const s = 0.16 + r() ** 1.6 * 0.72
        add(x + (r() - 0.5) * 1.5, LAVA_Y + s * (0.05 + r() * 0.3), z + (r() - 0.5) * 1.5, s)
      }
    }
    const mesh = new THREE.InstancedMesh(g, m, list.length)
    list.forEach((t, i) => mesh.setMatrixAt(i, t))
    mesh.frustumCulled = false
    return mesh
  }
}

/** Photographed basalt, lit from below by the very lake that is simulated: `sim` tells how hot it is in front of a wall. */
export function basalt(kind: 'column' | 'boulder' | 'hanging', uBasalt: { value: THREE.Texture | null }, uSim: { value: THREE.Texture | null }): THREE.MeshStandardMaterial {
  const col = kind === 'column'
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0 })
  m.customProgramCacheKey = () => `basalt-${kind}`
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, { uBasalt, uSim })
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${col ? 'attribute vec3 along; attribute vec3 tone; varying vec3 vT, vTone; varying vec2 vUvw;' : ''} varying vec3 vW, vNw;`)
      .replace('#include <begin_vertex>', col ? '#include <begin_vertex>\nvW = position; vNw = normal; vT = along; vTone = tone; vUvw = uv;' : '#include <begin_vertex>\nvW = (instanceMatrix * vec4(position, 1.0)).xyz; vNw = normalize(mat3(instanceMatrix) * (normal / vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz))));')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime, uFire; uniform sampler2D uNoise, uBasalt, uSim; varying vec3 vW, vNw; ${col ? 'varying vec3 vT, vTone; varying vec2 vUvw;' : ''} vec3 gN; float gRim, gLit;\n${COLD}\n${LAKE_UV}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec3 N0 = normalize(vNw);
        ${col ? `
        vec4 ph = texture2D(uBasalt, vUvw);
        vec3 T0 = normalize(vT - N0 * dot(vT, N0)), B0 = cross(N0, T0);
        float shade = vTone.x * 1.59; gRim = vTone.y; gLit = vTone.z;` : `
        vec3 ww = pow(abs(N0), vec3(4.0)); ww /= ww.x + ww.y + ww.z;
        vec2 uvb = ww.y > max(ww.x, ww.z) ? vW.xz : ww.x > ww.z ? vW.zy : vW.xy;
        vec4 ph = texture2D(uBasalt, uvb * 0.33);
        vec3 T0 = normalize(ww.y > max(ww.x, ww.z) ? vec3(1.0, 0.0, 0.0) - N0 * N0.x : cross(vec3(0.0, 1.0, 0.0), N0)), B0 = cross(N0, T0);
        float shade = 0.95; gRim = 0.5 + 0.5 * smoothstep(-0.6, 0.5, N0.y); gLit = ${kind === 'hanging' ? '0.9' : '0.75'};`}
        vec4 big = texture2D(uNoise, vW.xz * 0.05 + vW.y * 0.03);
        float ash = smoothstep(0.35, 0.95, N0.y) * smoothstep(0.38, 0.72, big.g + (ph.b - 0.3) * 0.3);
        diffuseColor.rgb = vec3(0.075, 0.068, 0.064) * shade * (0.45 + min(ph.b, 0.42) * 2.3) * (0.65 + big.r * 0.7);
        // rust where the rock has weathered, ash where it lies flat
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.5, 0.92, 0.66), smoothstep(0.52, 0.8, big.b) * 0.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.125, 0.118, 0.114) * (0.6 + ph.b), ash * 0.6);`)
      .replace('#include <normal_fragment_begin>', /* glsl */ `#include <normal_fragment_begin>
        {
          vec2 tn = (ph.rg - 0.5) * 2.0;
          gN = normalize(N0 + T0 * tn.x * 1.3 + B0 * tn.y * 1.3);
          normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);
          nonPerturbedNormal = normal;
        }`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        float hgt = max(0.0, vW.y - (${LAVA_Y.toFixed(1)}));
        vec2 front = vW.xz + N0.xz * (1.5 + hgt * 0.3);
        float hot = textureLod(uSim, lakeUv(front), 3.6).r * 0.75 + textureLod(uSim, lakeUv(front), 5.2).r * 0.55;
        float facing = clamp(0.44 - gN.y * 0.62, 0.0, 1.0);
        float fire = mix(0.25, 1.0, min(uFire, 1.0)) * gLit * (0.12 + hot * 2.4);
        totalEmissiveRadiance += diffuseColor.rgb * tint(vec3(10.5, 2.35, 0.46)) * exp(-hgt * ${kind === 'hanging' ? '0.16' : '0.25'}) * facing * fire;
        // the foot stands in the melt and glows
        totalEmissiveRadiance += tint(vec3(0.34, 0.036, 0.004)) * exp(-hgt * 3.4) * fire;`)
      .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
        float deep = mix(0.1, 1.0, gRim);
        reflectedLight.indirectDiffuse *= deep; reflectedLight.indirectSpecular *= deep * 0.6; reflectedLight.directDiffuse *= mix(0.35, 1.0, gRim);`)
  }
  return m
}
