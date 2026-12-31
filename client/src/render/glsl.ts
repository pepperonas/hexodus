import * as THREE from 'three'

let tex: THREE.DataTexture | null = null
/** A tiling 256² noise texture made at start: four independent fractal value noises, one per channel. */
export function noiseTexture(): THREE.DataTexture {
  if (tex) return tex
  const N = 256
  const data = new Uint8Array(N * N * 4)
  let s = 1234567
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)
  for (let ch = 0; ch < 4; ch++) {
    const acc = new Float32Array(N * N)
    let amp = 1
    for (let cells = 4; cells <= 128; cells *= 2) {
      const g = Float32Array.from({ length: cells * cells }, rnd)
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const fx = (x / N) * cells
        const fy = (y / N) * cells
        const x0 = Math.floor(fx)
        const y0 = Math.floor(fy)
        const u = fx - x0
        const v = fy - y0
        const su = u * u * u * (u * (u * 6 - 15) + 10)
        const sv = v * v * v * (v * (v * 6 - 15) + 10)
        const at = (a: number, b: number) => g[(b % cells) * cells + (a % cells)]!
        const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * su
        const bot = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * su
        acc[y * N + x]! += (top + (bot - top) * sv) * amp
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
  tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

/**
 * Plates of crust: a tiling Voronoi pattern of 6 × 6 cells. r: distance to the nearest border (1 = half a cell),
 * g: a random value per plate.
 */
export function plateTexture(): THREE.DataTexture {
  const N = 512
  const C = 6
  let s = 99173
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)
  const px = Float32Array.from({ length: C * C }, () => 0.08 + rnd() * 0.84)
  const py = Float32Array.from({ length: C * C }, () => 0.08 + rnd() * 0.84)
  const id = Float32Array.from({ length: C * C }, rnd)
  const m = (a: number) => ((a % C) + C) % C
  const data = new Uint8Array(N * N * 4)
  const near: { x: number; y: number; k: number }[] = []
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const u = (i / N) * C
    const v = (j / N) * C
    near.length = 0
    let best = 0
    let bd = 99
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) {
      const cx = Math.floor(u) + a
      const cy = Math.floor(v) + b
      const k = m(cy) * C + m(cx)
      const x = cx + px[k]! - u
      const y = cy + py[k]! - v
      if (x * x + y * y < bd) {
        bd = x * x + y * y
        best = near.length
      }
      near.push({ x, y, k })
    }
    const o = near[best]!
    let edge = 1
    for (const n of near) {
      const dx = n.x - o.x
      const dy = n.y - o.y
      const l = Math.hypot(dx, dy)
      if (l > 1e-4) edge = Math.min(edge, ((o.x + n.x) * dx + (o.y + n.y) * dy) / (2 * l))
    }
    data.set([Math.min(255, edge * 2 * 255), id[o.k]! * 255, 0, 255], (j * N + i) * 4)
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

const flat = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
flat.needsUpdate = true
/** Photographed rock (CC0, Poly Haven): r, g the normal, b brightness (basalt) or cracks (crust). Flat grey until loaded. */
export function photoTexture(url: string, target: { value: THREE.Texture | null }): Promise<void> {
  target.value = flat
  return new THREE.TextureLoader().loadAsync(url).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 8
    target.value = t
  }, () => {})
}

/** Glow of hot rock: 0 cold, about 0.5 orange, 1 and more yellow-white. Linear HDR. */
export const HEAT = /* glsl */ `
vec3 heat(float t) {
  t = max(t, 0.0);
  return vec3(2.6, 0.42, 0.045) * t * t + vec3(2.2, 1.15, 0.28) * pow(t, 5.0);
}
`
/** Shared by everything that burns, so that the whole scene breathes together. */
export const shared = {
  uTime: { value: 0 },
  /** 1 = normal; higher after a capture, near 0 when the fire goes out (defeat). */
  uFire: { value: 1 },
  /** 0 = ember orange, 1 = cold blue. */
  uCold: { value: 0 },
  uNoise: { value: null as THREE.Texture | null },
}
export const COLD = /* glsl */ `
uniform float uCold;
vec3 tint(vec3 c) { float l = dot(c, vec3(0.5, 0.4, 0.1)); return mix(c, l * vec3(0.25, 0.55, 1.1), uCold); }
`
