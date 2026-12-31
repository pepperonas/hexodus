import * as THREE from 'three'
import { LAVA_Y } from './coords.ts'
import { COLD, HEAT, photoTexture, plateTexture, shared } from './glsl.ts'
import basaltUrl from './tex/basalt.webp'
import crustUrl from './tex/crust.webp'

export interface Abyss {
  group: THREE.Group
  /** A marble hits the lava. */
  splash(x: number, z: number): void
  /** A shower of sparks from a point. */
  burst(at: THREE.Vector3, n: number, speed: number, up?: number): void
  update(dt: number): void
  setDensity(k: number): void
  /** The photographs of the rock are there. */
  ready: Promise<unknown>
}

const rng = (s: number) => () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)

export function makeAbyss(): Abyss {
  const group = new THREE.Group()
  const rings = [new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0)]
  let nextRing = 0

  const uCrust = { value: null as THREE.Texture | null }
  const uBasalt = { value: null as THREE.Texture | null }
  const ready = Promise.all([photoTexture(crustUrl, uCrust), photoTexture(basaltUrl, uBasalt)])

  // a lava lake: plates of cooled crust, photographed rock on them, the melt open only in the rifts between
  const lava = new THREE.Mesh(
    new THREE.CircleGeometry(95, 64).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { ...shared, uRing: { value: rings }, uPlates: { value: plateTexture() }, uCrust },
      vertexShader: `varying vec3 vP; varying float vD; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `uniform float uTime, uFire; uniform sampler2D uNoise, uPlates, uCrust; uniform vec4 uRing[3]; varying vec3 vP; varying float vD;
        ${HEAT}
        ${COLD}
        const float TILE = 40.0;
        void main() {
          vec2 p = vP.xz + uTime * vec2(0.035, 0.02);
          vec4 lo = texture2D(uNoise, p * 0.017);
          vec4 hi = texture2D(uNoise, p * 0.11);
          vec2 q = p + (lo.rg - 0.5) * 5.0 + (hi.rg - 0.5) * 1.7;
          vec4 pl = texture2D(uPlates, q / TILE);
          float d = pl.r * ${(40 / 12).toFixed(3)};
          // two photographs over each other, turned and scaled, so that no pattern repeats
          vec4 r1 = texture2D(uCrust, p * 0.085);
          vec4 r2 = texture2D(uCrust, mat2(0.8, 0.6, -0.6, 0.8) * p * 0.24);
          float rock = r1.b * 0.62 + r2.b * 0.38;
          vec2 tn = (r1.rg - 0.5) * 1.5 + (r2.rg - 0.5) * 1.1;
          // where the lake is restless the rifts are wide, elsewhere they have closed to hairlines
          float live = smoothstep(0.42, 0.74, lo.b);
          float wide = 0.05 + live * live * 0.6;
          float rag = d + (rock - 0.5) * 0.75 * smoothstep(0.0, 0.5, d + 0.18);
          float melt = 1.0 - smoothstep(wide * 0.35, wide + 0.09, rag);
          float fine = smoothstep(0.42, 0.2, r1.b) * exp(-d * (1.7 - live)) * (0.25 + live);
          // the melt itself: a thin dark skin that tears and closes
          vec4 fl = texture2D(uNoise, p * 0.07 + (hi.ba - 0.5) * 0.12 + uTime * vec2(0.006, -0.004));
          float skin = smoothstep(0.3, 0.75, fl.r * 0.6 + texture2D(uNoise, p * 0.31 - uTime * 0.009).g * 0.4);
          // floes of fresh skin drift on it, darkest in their middle, torn along the photograph's cracks
          float floe = smoothstep(0.34, 0.6, r2.b * 0.55 + fl.g * 0.45) * smoothstep(0.02, 0.3, wide - rag + 0.12);
          float h = melt * (0.5 + 0.46 * skin) * (1.0 - 0.6 * floe) * (0.78 + 0.22 * live) + fine * 0.42;
          float burst = 0.0;
          for (int i = 0; i < 3; i++) {
            float age = uTime - uRing[i].z;
            float dd = length(vP.xz - uRing[i].xy);
            burst += step(0.0, age) * uRing[i].w * (exp(-pow((dd - age * 6.0) * 0.8, 2.0) - age * 1.1) + exp(-dd * 0.8 - age * 1.6) * 1.6);
          }
          float fire = mix(0.3, 1.0, min(uFire, 1.0));
          h = (h + burst * (0.35 + melt * 0.6 + smoothstep(0.55, 0.25, rock) * 0.5)) * fire + melt * 0.1 * max(0.0, uFire - 1.0);
          // the crust: grey stone, lit from above by the pale smoke and from the side by the rifts
          vec3 n = normalize(vec3(tn.x, 0.62, -tn.y));
          float e = 0.35;
          vec2 g = vec2(texture2D(uPlates, (q + vec2(e, 0.0)) / TILE).r, texture2D(uPlates, (q + vec2(0.0, e)) / TILE).r) - pl.r;
          vec3 toRift = normalize(vec3(-g.x * 6.0, 0.35, -g.y * 6.0));
          vec3 albedo = vec3(0.105, 0.098, 0.095) * (0.45 + pl.g * 0.5 + (hi.b - 0.5) * 0.5) * smoothstep(0.12, 0.62, rock + 0.12);
          float moon = max(0.0, dot(n, normalize(vec3(-0.55, 0.62, -0.5))));
          vec3 light = vec3(0.62, 0.62, 0.74) * moon * moon + vec3(0.09, 0.082, 0.09);
          light += tint(vec3(2.6, 0.62, 0.12)) * fire * max(0.0, dot(n, toRift)) * exp(-d * 1.25) * (0.35 + 1.5 * live);
          vec3 c = albedo * light * (1.0 - melt);
          // rock just beside the melt is still dull red
          c += tint(vec3(0.30, 0.028, 0.004)) * exp(-rag * 5.0) * (0.25 + live) * fire * (1.0 - melt) * (0.4 + rock);
          c += tint(heat(h)) * 0.95;
          float fog = 1.0 - exp(-pow(vD * 0.0165, 2.0));
          float smoke = texture2D(uNoise, vP.xz * 0.012 + uTime * vec2(0.004, 0.002)).a;
          c = mix(c, tint(vec3(0.032, 0.0125, 0.0075)) * (0.55 + smoke * 0.9), clamp(fog + smoothstep(0.5, 0.95, smoke) * 0.22, 0.0, 1.0));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  )
  lava.position.y = LAVA_Y
  lava.renderOrder = 2
  group.add(lava)

  // sky: smoke lit from below
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(110, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: shared,
      vertexShader: `varying vec3 vP; void main() { vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `uniform float uTime, uFire; uniform sampler2D uNoise; varying vec3 vP;
        ${COLD}
        void main() {
          float a = atan(vP.z, vP.x) / 6.2831853;
          float n = texture2D(uNoise, vec2(a * 2.0, vP.y * 0.7 - uTime * 0.0035)).r * 0.6 + texture2D(uNoise, vec2(a * 5.0 + 0.3, vP.y * 1.9 - uTime * 0.006)).g * 0.4;
          float low = exp(-max(0.0, vP.y + 0.12) * 5.0);
          vec3 c = vec3(0.0045, 0.0035, 0.0055) + vec3(0.085, 0.018, 0.006) * low * (0.18 + n * n * 1.5) * mix(0.45, 1.0, min(uFire, 1.0));
          c += vec3(0.010, 0.012, 0.022) * smoothstep(0.45, 0.9, n) * smoothstep(0.0, 0.6, vP.y);
          gl_FragColor = vec4(tint(c) * 0.5 + c * 0.5, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  )
  // nearest first: what the board and the columns hide is then never computed
  sky.renderOrder = 3
  group.add(sky)

  // basalt columns as they really stand: cells of a disturbed honeycomb, packed without gaps, broken off at steps
  const r = rng(4711)
  const cols = new THREE.Mesh(columns(r), columnStone(uBasalt))
  cols.renderOrder = 1
  group.add(cols)

  // rising embers, moved entirely on the graphics card
  const N = 900
  const seeds = new Float32Array(N * 4)
  for (let i = 0; i < N * 4; i++) seeds[i] = r()
  const eg = new THREE.BufferGeometry()
  eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3))
  eg.setAttribute('seed', new THREE.BufferAttribute(seeds, 4))
  eg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 200)
  const spark = `precision highp float; varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, d); gl_FragColor = vec4(mix(vec3(2.4, 0.5, 0.06), vec3(3.2, 2.0, 0.8), a * a) * a * vA, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`
  const em = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { ...shared, uPx: { value: 900 } },
    vertexShader: /* glsl */ `attribute vec4 seed; uniform float uTime, uFire, uPx; varying float vA;
      void main() {
        float life = fract(seed.w + uTime * (0.018 + seed.y * 0.035));
        float rad = 4.5 + seed.x * 24.0;
        float a = seed.z * 6.2831853 + life * (seed.x - 0.5) * 2.0;
        vec3 p = vec3(cos(a) * rad, ${LAVA_Y.toFixed(1)} + life * (17.0 + seed.y * 14.0), sin(a) * rad);
        p.x += sin(uTime * 0.7 + seed.w * 40.0) * 0.6 * life; p.z += cos(uTime * 0.6 + seed.z * 40.0) * 0.6 * life;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(uPx * (0.016 + seed.y * 0.035) / -mv.z, 1.0, 14.0);
        vA = smoothstep(0.0, 0.08, life) * smoothstep(1.0, 0.45, life) * (0.55 + 0.45 * sin(uTime * (3.0 + seed.x * 7.0) + seed.w * 30.0)) * min(uFire, 1.6) * smoothstep(2.5, 6.0, -mv.z);
      }`,
    fragmentShader: spark,
  })
  const embers = new THREE.Points(eg, em)
  group.add(embers)

  // sparks thrown by the game
  const B = 420
  const bp = new Float32Array(B * 3).fill(-999)
  const ba = new Float32Array(B)
  const vel = new Float32Array(B * 3)
  const life = new Float32Array(B)
  const bg = new THREE.BufferGeometry()
  bg.setAttribute('position', new THREE.BufferAttribute(bp, 3).setUsage(THREE.DynamicDrawUsage))
  bg.setAttribute('alpha', new THREE.BufferAttribute(ba, 1).setUsage(THREE.DynamicDrawUsage))
  bg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 200)
  const bm = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uPx: em.uniforms.uPx! },
    vertexShader: `attribute float alpha; uniform float uPx; varying float vA; void main() { vA = alpha * 1.6; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(uPx * 0.05 * (0.4 + alpha) / -mv.z, 1.0, 18.0); }`,
    fragmentShader: spark,
  })
  const sparks = new THREE.Points(bg, bm)
  sparks.visible = false
  group.add(sparks)
  let nextSpark = 0

  const burst: Abyss['burst'] = (at, n, speed, up = 1) => {
    sparks.visible = true
    for (let i = 0; i < n; i++) {
      const j = nextSpark
      nextSpark = (nextSpark + 1) % B
      const a = Math.random() * Math.PI * 2
      const v = speed * (0.35 + Math.random())
      bp.set([at.x, at.y, at.z], j * 3)
      vel.set([Math.cos(a) * v * 0.6, v * up * (0.5 + Math.random()), Math.sin(a) * v * 0.6], j * 3)
      life[j] = 0.7 + Math.random() * 1.3
    }
  }
  return {
    group,
    burst,
    splash(x, z) {
      rings[nextRing]!.set(x, z, shared.uTime.value, 1.5)
      nextRing = (nextRing + 1) % 3
      burst(new THREE.Vector3(x, LAVA_Y + 0.2, z), 90, 9, 1.5)
    },
    update(dt) {
      if (!sparks.visible) return
      let any = false
      for (let i = 0; i < B; i++) {
        if (life[i]! <= 0) continue
        life[i]! -= dt
        if (life[i]! <= 0) {
          ba[i] = 0
          bp[i * 3 + 1] = -999
          continue
        }
        any = true
        vel[i * 3 + 1]! -= 7 * dt
        for (let k = 0; k < 3; k++) {
          vel[i * 3 + k]! *= 1 - 0.6 * dt
          bp[i * 3 + k]! += vel[i * 3 + k]! * dt
        }
        ba[i] = Math.min(1, life[i]!)
      }
      bg.attributes.position!.needsUpdate = true
      bg.attributes.alpha!.needsUpdate = true
      sparks.visible = any
    },
    ready,
    setDensity(k) {
      eg.setDrawRange(0, Math.round(N * k))
    },
  }
}

/** Every column is one cell of a Voronoi diagram over a jittered triangular lattice: four to seven sides, no two alike. */
function columns(r: () => number): THREE.BufferGeometry {
  const step = 2.05
  const jit = new Map<string, { x: number; z: number }>()
  const at = (q: number, k: number) => {
    const key = `${q},${k}`
    let p = jit.get(key)
    if (!p) jit.set(key, (p = { x: (q + k / 2) * step + (r() - 0.5) * 0.95, z: k * step * 0.866 + (r() - 0.5) * 0.95 }))
    return p
  }
  const pos: number[] = []
  const nor: number[] = []
  const tan: number[] = []
  const uv: number[] = []
  const tone: number[] = []
  const V = THREE.Vector3
  let lit = 0
  const face = (pts: THREE.Vector3[], ns: THREE.Vector3[], t: THREE.Vector3, uvs: [number, number][], shade: number, rim: number[]) => {
    for (let i = 1; i < pts.length - 1; i++) for (const j of [0, i, i + 1]) {
      pos.push(...pts[j]!.toArray())
      nor.push(...ns[j]!.toArray())
      tan.push(t.x, t.y, t.z)
      uv.push(...uvs[j]!)
      tone.push(shade, rim[j]!, lit)
    }
  }
  // first where columns stand and how high, then their shapes: the light of the lake reaches only those near it
  const tops = new Map<string, number>()
  for (let q = -36; q <= 36; q++) for (let k = -36; k <= 36; k++) {
    const c = at(q, k)
    const d = Math.hypot(c.x, c.z)
    if (d < 13 || d > 54) continue
    const wall = THREE.MathUtils.smoothstep(d, 24, 46)
    const clump = Math.sin(c.x * 0.21 + 1.3) * Math.cos(c.z * 0.19 - 0.6) + Math.sin(c.x * 0.07 - c.z * 0.09) * 0.8
    const here = 0.02 + wall * 1.1 + clump * 0.55 + (r() - 0.5) * 0.3
    if (here < 0.12) continue
    // neighbours stand at nearly the same height and break off in steps
    const raw = 0.5 + Math.max(0, clump) * 3.4 + wall * (9.5 + clump * 4.5) + Math.sin(c.x * 0.6) * Math.cos(c.z * 0.55) * 0.9
    tops.set(`${q},${k}`, LAVA_Y + Math.max(0.35, Math.round(raw / 0.85) * 0.85 + (r() - 0.5) * 0.7 - (here < 0.3 ? 0.9 : 0)))
  }
  for (const [key, y] of tops) {
    const [q, k] = key.split(',').map(Number) as [number, number]
    const c = at(q, k)
    let open = 0
    let all = 0
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
      const far = Math.max(Math.abs(a), Math.abs(b), Math.abs(a + b))
      if (!far || far > 3) continue
      const o = at(q + a, k + b)
      const w = 1 / (far * far)
      all += w
      if (!tops.has(`${q + a},${k + b}`) && Math.hypot(o.x, o.z) < 54) open += w
    }
    lit = Math.min(1, 0.05 + (open / all) * 2.1)
    let poly: { x: number; z: number }[] = [[-2, -2], [2, -2], [2, 2], [-2, 2]].map(([x, z]) => ({ x: c.x + x!, z: c.z + z! }))
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      if (!a && !b) continue
      const o = at(q + a, k + b)
      const nx = o.x - c.x
      const nz = o.z - c.z
      const lim = (o.x * o.x + o.z * o.z - c.x * c.x - c.z * c.z) / 2
      const cut: typeof poly = []
      poly.forEach((p, i) => {
        const w = poly[(i + 1) % poly.length]!
        const s0 = p.x * nx + p.z * nz - lim
        const s1 = w.x * nx + w.z * nz - lim
        if (s0 <= 0) cut.push(p)
        if (s0 * s1 < 0) cut.push({ x: p.x + ((w.x - p.x) * s0) / (s0 - s1), z: p.z + ((w.z - p.z) * s0) / (s0 - s1) })
      })
      poly = cut
    }
    // tiny edges would only make slivers
    poly = poly.filter((p, i) => Math.hypot(p.x - poly[(i + 1) % poly.length]!.x, p.z - poly[(i + 1) % poly.length]!.z) > 0.12)
    if (poly.length < 3) continue
    const shade = 0.6 + r() * 0.65
    const tx = (r() - 0.5) * 0.16
    const tz = (r() - 0.5) * 0.16
    const top = (p: { x: number; z: number }, k2: number, dy: number) => {
      const x = c.x + (p.x - c.x) * k2
      const z = c.z + (p.z - c.z) * k2
      return new V(x, y + dy + (x - c.x) * tx + (z - c.z) * tz, z)
    }
    const chip = poly.map(() => r())
    const inner = poly.map((p, i) => top(p, 0.86 - chip[i]! * 0.1, 0))
    const outer = poly.map((p, i) => top(p, 0.985, -0.09 - chip[i]! * 0.13))
    const foot = poly.map((p) => new V(c.x + (p.x - c.x) * 0.985, LAVA_Y - 0.6, c.z + (p.z - c.z) * 0.985))
    const n = new V(-tx, 1, -tz).normalize()
    const turn = r() * 6.28
    const cs = Math.cos(turn)
    const sn = Math.sin(turn)
    const off = r() * 9
    const flatUv = (v: THREE.Vector3): [number, number] => [(cs * v.x + sn * v.z) * 0.2 + off, (sn * v.x - cs * v.z) * 0.2 + off]
    const tTop = new V(cs, 0, sn)
    const N = poly.length
    // seen from above the corners run clockwise in x/z, so they are taken backwards
    const rev = <T>(a: T[]) => [...a].reverse()
    face(rev(inner), inner.map(() => n), tTop, rev(inner).map(flatUv), shade, inner.map(() => 1))
    let run = off
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N
      const a = outer[i]!
      const b = outer[j]!
      const t = new V(b.x - a.x, 0, b.z - a.z)
      const len = t.length()
      t.normalize()
      const side = new V(t.z, 0, -t.x)
      const bev = n.clone().add(side).normalize()
      face([inner[i]!, inner[j]!, b, a], [n, n, bev, bev], tTop, [inner[i]!, inner[j]!, b, a].map(flatUv), shade * 1.15, [1, 1, 0.8, 0.8])
      const tu = t.clone().negate()
      const w = (v: THREE.Vector3, u: number): [number, number] => [-u * 0.2, v.y * 0.2 + off]
      face([a, b, foot[j]!, foot[i]!], [side, side, side, side], tu, [w(a, run), w(b, run + len), w(foot[j]!, run + len), w(foot[i]!, run)], shade, [1, 1, 0, 0].map((v, m) => (m < 2 ? 0.75 : v)))
      run += len
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('along', new THREE.Float32BufferAttribute(tan, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('tone', new THREE.Float32BufferAttribute(tone, 3))
  return g
}

function columnStone(uBasalt: { value: THREE.Texture | null }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0 })
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, { uBasalt })
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 along; attribute vec3 tone; varying vec3 vW, vNw, vT; varying vec3 vTone; varying vec2 vUvw;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vNw = normal; vT = along; vTone = tone; vUvw = uv;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime, uFire; uniform sampler2D uNoise, uBasalt; varying vec3 vW, vNw, vT; varying vec3 vTone; varying vec2 vUvw; vec3 gN;\n${COLD}`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec4 ph = texture2D(uBasalt, vUvw);
        vec4 big = texture2D(uNoise, vW.xz * 0.05 + vW.y * 0.03);
        float ash = smoothstep(0.35, 0.95, vNw.y) * smoothstep(0.35, 0.75, big.g);
        diffuseColor.rgb = vec3(0.075, 0.068, 0.064) * vTone.x * (0.45 + min(ph.b, 0.42) * 2.3) * (0.65 + big.r * 0.7);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.112, 0.108) * (0.6 + ph.b), ash * 0.55);`)
      .replace('#include <normal_fragment_begin>', /* glsl */ `#include <normal_fragment_begin>
        {
          vec3 N0 = normalize(vNw), T0 = normalize(vT - N0 * dot(vT, N0)), B0 = cross(N0, T0);
          vec2 tn = (ph.rg - 0.5) * 2.0;
          gN = normalize(N0 + T0 * tn.x * 1.25 + B0 * tn.y * 1.25);
          normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);
          nonPerturbedNormal = normal;
        }`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        // the lake lights the rock from below: strongest low down and on what faces it
        float hgt = vW.y - (${LAVA_Y.toFixed(1)});
        float live = 0.45 + 0.9 * smoothstep(0.3, 0.75, texture2D(uNoise, vW.xz * 0.017 + uTime * vec2(0.0006, 0.0003)).b);
        float flick = 0.88 + 0.24 * texture2D(uNoise, vW.xz * 0.02 + uTime * 0.012).g;
        float facing = clamp(0.42 - gN.y * 0.62, 0.0, 1.0);
        float fire = mix(0.35, 1.0, min(uFire, 1.0)) * live * flick * vTone.z;
        totalEmissiveRadiance += diffuseColor.rgb * tint(vec3(9.0, 2.1, 0.42)) * exp(-hgt * 0.27) * facing * fire;
        totalEmissiveRadiance += tint(vec3(0.16, 0.02, 0.003)) * exp(-hgt * 2.2) * fire;`)
      .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
        float deep = mix(0.12, 1.0, vTone.y);
        reflectedLight.indirectDiffuse *= deep; reflectedLight.indirectSpecular *= deep * 0.6;`)
  }
  return m
}
