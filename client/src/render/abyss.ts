import * as THREE from 'three'
import { LAVA_Y } from './coords.ts'
import { Drops, Smoke } from './fx.ts'
import { COLD, photoTexture, shared } from './glsl.ts'
import type { GroundData } from './ground.ts'
import { LavaSim, lavaSurface } from './lava.ts'
import { basalt, Shore } from './rocks.ts'

export interface Abyss {
  group: THREE.Group
  /** A marble hits the lava. */
  splash(x: number, z: number): void
  /** It lies in the melt and is being swallowed (`k` 1 → 0); `gulp`: gone. */
  simmer(x: number, z: number, k: number): void
  gulp(x: number, z: number): void
  /** Height of the lake or the rock under a point. */
  floor(x: number, z: number): number
  /** Told when the lake throws something up nearby (for the sound): strength 0–1, side −1–1. */
  onBlurp: ((k: number, x: number) => void) | null
  /** A shower of sparks from a point. */
  burst(at: THREE.Vector3, n: number, speed: number, up?: number): void
  update(dt: number, renderer: THREE.WebGLRenderer): void
  setDensity(k: number): void
  /** The photographs of the rock are there. */
  ready: Promise<unknown>
  photos: { value: THREE.Texture | null }[]
  sim: LavaSim
  /** The ground has been computed. */
  fill(d: GroundData): void
}

export async function makeAbyss(photos: { crust: Promise<Blob>; basalt: Promise<Blob> }, pause: () => Promise<void>): Promise<Abyss> {
  const group = new THREE.Group()
  const uCrust = { value: null as THREE.Texture | null }
  const uBasalt = { value: null as THREE.Texture | null }
  const ready = Promise.all([photoTexture(photos.crust, uCrust), photoTexture(photos.basalt, uBasalt)])

  const shore = new Shore()
  const { r, shoreMap } = shore
  const sim = new LavaSim(shoreMap)
  const lava = lavaSurface(sim, shoreMap, uCrust)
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

  await pause()
  const cols = new THREE.Mesh(shore.columnGeometry, basalt('column', uBasalt, sim.map))
  cols.renderOrder = 1
  const blocks = shore.boulders(basalt('boulder', uBasalt, sim.map))
  blocks.renderOrder = 1
  const drops = new Drops(sim, shore)
  const smoke = new Smoke(shore)
  smoke.mesh.renderOrder = 4
  const under = shore.underside(basalt('hanging', uBasalt, sim.map))
  group.add(under, cols, blocks, drops.mesh, smoke.mesh)

  await pause()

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
  // things that happen a little later
  const events = new Set<{ t: number; fn: () => void }>()
  const later = (t: number, fn: () => void) => void events.add({ t, fn })
  const crown = (x: number, z: number) => {
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + Math.random() * 0.3
      const out = 2.2 + Math.random() * 2
      drops.throw(x + Math.cos(a) * 0.55, LAVA_Y + 0.15, z + Math.sin(a) * 0.55, Math.cos(a) * out, 3.6 + Math.random() * 3.4, Math.sin(a) * out, 0.05 + Math.random() ** 2.4 * 0.17, 0.85 + Math.random() * 0.25)
    }
  }
  // the lake never rests: bubbles swell and burst, now and then a small fountain plays for a while
  let nextBubble = 0.5
  let nextFountain = 3
  const place = (near: number, far: number): { x: number; z: number } | null => {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2
      const d = near + Math.random() * (far - near)
      if (shore.open(Math.cos(a) * d, Math.sin(a) * d, 0.8)) return { x: Math.cos(a) * d, z: Math.sin(a) * d }
    }
    return null
  }
  const live = (dt: number) => {
    if (shared.uFire.value < 0.5) return
    if ((nextBubble -= dt) < 0) {
      nextBubble = 0.35 + Math.random() * 0.8
      const p = place(5, 24)
      if (p) {
        const size = 0.35 + Math.random() * 0.5
        for (let i = 0; i < 7; i++) later(i * 0.09, () => sim.hit(p.x, p.z, 0.85, size, 0.35 + i * 0.1))
        later(0.72, () => {
          sim.hit(p.x, p.z, -4.2 * size, size, 1.05)
          drops.fountain(p.x, p.z, 2 + Math.floor(Math.random() * 4), 2.6 + size * 2, 0.1 * (0.6 + size))
          out.onBlurp?.(size * 0.5, p.x / 14)
        })
      }
    }
    if ((nextFountain -= dt) < 0) {
      nextFountain = 5 + Math.random() * 7
      const p = place(8, 22)
      if (p) {
        const k = 0.6 + Math.random() * 0.6
        const n = 9 + Math.floor(Math.random() * 12)
        for (let i = 0; i < n; i++) later(i * 0.13, () => {
          const f = Math.sin(((i + 0.5) / n) * Math.PI)
          sim.hit(p.x, p.z, 1.9 * k, 0.8, 1.15)
          drops.fountain(p.x, p.z, 2 + Math.round(3 * f), (4 + 4 * f) * k, 0.17 * k, 0.26)
          if (i % 3 === 0) smoke.puff(p.x, LAVA_Y + 0.8, p.z, 1 + Math.random(), 5, 0.3)
          if (i % 2 === 0) out.onBlurp?.(0.5 * k * f + 0.2, p.x / 14)
        })
      }
    }
  }
  const out: Abyss = {
    group,
    burst,
    onBlurp: null,
    floor: (x, z) => shore.floor(x, z),
    splash(x, z) {
      // the crust gives way, a crown of melt goes up, and the hole rebounds in a jet
      sim.hit(x, z, -9.5, 0.85, 1.25)
      sim.hit(x, z, 2.6, 1.9, 0.0)
      crown(x, z)
      later(0.34, () => {
        sim.hit(x, z, 7.5, 0.5, 1.25)
        drops.fountain(x, z, 9, 6.6, 0.17, 0.14)
      })
      later(0.9, () => sim.hit(x, z, -2.5, 0.9, 1.1))
      for (let i = 0; i < 6; i++) later(0.08 + i * 0.22, () => smoke.puff(x + (Math.random() - 0.5) * 1.2, LAVA_Y + 0.5 + i * 0.2, z + (Math.random() - 0.5) * 1.2, 0.8 + Math.random() * 0.7, 3.5 + Math.random() * 2.5, 0.42))
      burst(new THREE.Vector3(x, LAVA_Y + 0.2, z), 110, 8, 1.5)
    },
    simmer(x, z, k) {
      sim.hit(x, z, (Math.random() - 0.5) * 1.6 * k, 0.75, 0.75 + 0.35 * k)
      if (Math.random() < 0.05 * k) drops.fountain(x, z, 1, 2.6, 0.08, 0.5)
    },
    gulp(x, z) {
      sim.hit(x, z, -4.5, 0.6, 1.1)
      later(0.22, () => {
        sim.hit(x, z, 5, 0.45, 1.15)
        drops.fountain(x, z, 6, 4, 0.12, 0.3)
        smoke.puff(x, LAVA_Y + 0.4, z, 0.8, 4, 0.4)
      })
    },
    update(dt, renderer) {
      sim.update(renderer, dt)
      for (const e of [...events]) if ((e.t -= dt) <= 0) {
        events.delete(e)
        e.fn()
      }
      drops.update(dt)
      smoke.update(dt)
      live(dt)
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
    photos: [uCrust, uBasalt],
    sim,
    fill(d) {
      const noise = shared.uNoise.value as THREE.DataTexture
      noise.image.data = d.noise
      noise.needsUpdate = true
      shore.fill(d)
    },
    setDensity(k) {
      eg.setDrawRange(0, Math.round(N * k))
      smoke.amount = k
      sim.resize(k >= 1 ? 512 : k > 0.5 ? 384 : 256)
    },
  }
  return out
}
