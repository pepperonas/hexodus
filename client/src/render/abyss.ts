import { lakeReflection } from './marbles.ts'
import * as THREE from 'three'
import { LAVA_Y } from './coords.ts'
import { Drops, Rush, Smoke, Volumetrics } from './fx.ts'
import { COLD, photoTexture, shared } from './glsl.ts'
import { Crown, JET, Slabs } from './impact.ts'
import type { GroundData } from './ground.ts'
import { LavaSim, lavaSurface } from './lava.ts'
import { basalt, Shore } from './rocks.ts'

export interface Abyss {
  group: THREE.Group
  /** A marble hits the lava, heading for (vx, vz). */
  splash(x: number, z: number, vx: number, vz: number): void
  /** Splinters break off the plate's edge at a point; (ox, oz) leads outwards. */
  crumbs(x: number, y: number, z: number, ox: number, oz: number): void
  /** Something is about to happen here: the lake's mesh is finest in its middle, so its middle comes. */
  attend(x: number, z: number): void
  /** It lies in the melt and is being swallowed (`k` 1 → 0); `gulp`: gone. */
  simmer(x: number, z: number, k: number): void
  gulp(x: number, z: number): void
  /** The lake answers: a fountain up to the height of the board. */
  erupt(x: number, z: number): void
  /** How fast the eye falls (streaks of glowing motes show it). */
  rush: { value: number }
  /** Height of the lake or the rock under a point. */
  floor(x: number, z: number): number
  /** Told when the lake throws something up nearby (for the sound): strength 0–1, side −1–1. */
  onBlurp: ((k: number, x: number) => void) | null
  /** A shower of sparks from a point. */
  burst(at: THREE.Vector3, n: number, speed: number, up?: number): void
  /** A tiny wisp of basalt dust & heat puff on a heavy Sumito push on the plate. */
  dust(x: number, y: number, z: number, strength?: number): void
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
  const volumetrics = new Volumetrics()
  smoke.mesh.renderOrder = 4
  const under = shore.underside(basalt('hanging', uBasalt, sim.map))
  const crownMesh = new Crown()
  const slabs = new Slabs(sim, (x, z) => shore.floor(x, z))
  const rush = new Rush()
  rush.mesh.renderOrder = 5
  crownMesh.group.children.forEach((m) => (m.renderOrder = 1))
  slabs.mesh.renderOrder = 1
  group.add(rush.mesh, crownMesh.group, slabs.mesh, under, cols, blocks, drops.mesh, smoke.mesh, volumetrics.group)

  await pause()

  // rising embers, moved entirely on the graphics card
  const N = 900
  const seeds = new Float32Array(N * 4)
  for (let i = 0; i < N * 4; i++) seeds[i] = r()
  const eg = new THREE.BufferGeometry()
  eg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3))
  eg.setAttribute('seed', new THREE.BufferAttribute(seeds, 4))
  eg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 200)
  // sharp forged diamond/ember spark kernel (zero soft polka-dot blobs)
  const spark = `precision highp float; varying float vA; void main() {
    vec2 q = (gl_PointCoord - 0.5) * 2.0;
    float star = max(abs(q.x) * 1.45 + abs(q.y) * 0.72, length(q));
    float a = smoothstep(1.0, 0.0, star);
    float core = smoothstep(0.45, 0.0, length(q));
    gl_FragColor = vec4(mix(vec3(2.4, 0.48, 0.05), vec3(3.6, 2.2, 0.95), core) * a * vA, 1.0);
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
    vertexShader: `attribute float alpha; uniform float uPx; varying float vA; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vA = alpha * 1.45 * smoothstep(2.5, 5.5, -mv.z); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(uPx * 0.05 * (0.4 + alpha) / -mv.z, 1.0, 18.0); }`,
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
  /** Drops torn off the lip of the sheet: they start where it is and fly on as it was moving. */
  const lip = (x: number, z: number, t: number, n: number, big: number) => {
    const r = 0.46 + 0.95 * Math.sqrt(t)
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      const k = 0.75 + Math.random() * 0.55
      const h = Math.max(0.1, (3.5 * t - 4.9 * t * t) * k)
      const out = (0.48 / Math.sqrt(t + 0.02)) * (0.55 + Math.random() * 0.4)
      drops.throw(x + Math.cos(a) * (r + h * 0.4), LAVA_Y + h, z + Math.sin(a) * (r + h * 0.4), Math.cos(a) * out, (3.5 - 9.8 * t) * k + Math.random() * 1.2, Math.sin(a) * out, big * (0.3 + Math.random() ** 2.2), 0.9 + Math.random() * 0.2)
    }
  }
  // the lake never rests: bubbles swell and burst, now and then a small fountain plays for a while
  let nextBubble = 0.5
  let nextSimmer = 0
  /** While a marble falls, the lake throws up nothing of its own: the stage is the marble's. */
  let hush = 0
  let rushWarm = 4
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
    if (hush > 0) return void (hush -= dt)
    if ((nextBubble -= dt) < 0) {
      nextBubble = 0.35 + Math.random() * 0.8
      const p = place(5, 24)
      if (p) {
        const size = 0.35 + Math.random() * 0.5
        for (let i = 0; i < 7; i++) later(i * 0.09, () => sim.hit(p.x, p.z, 0.85, size, 0.35 + i * 0.1))
        later(0.72, () => {
          if (hush > 0) return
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
          if (hush > 0) return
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
    dust(x, y, z, strength = 1) {
      smoke.puff(x, y, z, 0.34 + 0.14 * strength, 1.35, 0.16 * strength)
    },
    onBlurp: null,
    rush: rush.speed,
    floor: (x, z) => shore.floor(x, z),
    crumbs: (x, y, z, ox, oz) => slabs.crumbs(x, y, z, ox, oz),
    attend(x, z) {
      hush = 5
      lava.position.x = x
      lava.position.z = z
    },
    splash(x, z, vx, vz) {
      // the crust bursts, a hole opens under the ball, melt goes up around it …
      sim.hit(x, z, -10, 0.72, 1.05, 0.07)
      sim.hit(x, z, 3.4, 2.0, 0.0, 0.1)
      shared.uShock.value.set(x, z, 0, 1)
      crownMesh.start(x, z, vx, vz)
      slabs.shatter(x, z, vx, vz)
      // the first, fastest spray leaves flat, at the instant of contact
      for (let i = 0; i < 34; i++) {
        const a = Math.random() * Math.PI * 2
        const v = 4.2 + Math.random() * 5.6
        drops.throw(x + Math.cos(a) * 0.4, LAVA_Y + 0.05, z + Math.sin(a) * 0.4, Math.cos(a) * v * 0.74, v * 0.68, Math.sin(a) * v * 0.74, 0.02 + Math.random() ** 2 * 0.048, 1.28)
      }
      sim.hit(x + vx * 0.12, z + vz * 0.12, -16, 0.68, 0.95, 0.34)
      for (let i = 1; i <= 8; i++) later(i * 0.042, () => {
        lip(x, z, i * 0.042, 6, 0.035 + i * 0.009)
      })
      // … then the walls fall together and squeeze a jet out of the middle; its tip comes off
      later(JET - 0.06, () => sim.hit(x, z, 5.8, 0.65, 0.95, 0.3))
      later(JET, () => {
        drops.fountain(x, z, 10, 5.2, 0.09, 0.24)
        burst(new THREE.Vector3(x, LAVA_Y + 0.3, z), 65, 7.5, 1.6)
        out.onBlurp?.(1, x / 14)
      })
      later(JET + 0.52, () => {
        const h = 5.4 * 0.52 - 4.9 * 0.52 * 0.52
        drops.throw(x + vx * h * 0.16, LAVA_Y + h - 0.1, z + vz * h * 0.16, vx * 0.12, 1.1, vz * 0.12, 0.14, 1.0)
        drops.throw(x + vx * h * 0.13, LAVA_Y + h * 0.75, z + vz * h * 0.13, vx * 0.06, 0.3, vz * 0.06, 0.08, 1.1)
      })
      // slow, heavy rings
      for (let i = 0; i < 4; i++) later(0.12 + i * 0.28, () => sim.hit(x, z, i % 2 ? 2.1 : -2.1, 2.3 + i * 0.55, 0, 0.32))
      for (let i = 0; i < 9; i++) later(0.24 + i * 0.2, () => smoke.puff(x + (Math.random() - 0.5) * 1.9, LAVA_Y + 0.4 + i * 0.25, z + (Math.random() - 0.5) * 1.9, 0.75 + Math.random() * 0.75, 3.4 + Math.random() * 2.8, 0.36))
      // not all in one picture: a hundred sparks on one spot are a flash
      for (let i = 0; i < 5; i++) later(0.008 + i * 0.014, () => burst(new THREE.Vector3(x, LAVA_Y + 0.2, z), 26, 9.5, 2.1))
    },
    simmer(x, z, k) {
      const now = shared.uTime.value
      if (now < nextSimmer && now > nextSimmer - 1) return
      nextSimmer = now + 0.16
      sim.hit(x + (Math.random() - 0.5) * 0.5, z + (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 1.4 * k, 0.75, 0.6 + 0.3 * k, 0.4)
      if (Math.random() < 0.4 * k) drops.fountain(x, z, 1, 2.6, 0.08, 0.5)
    },
    gulp(x, z) {
      sim.hit(x, z, -4.5, 0.6, 1.1)
      later(0.22, () => {
        sim.hit(x, z, 5, 0.45, 1.15)
        drops.fountain(x, z, 6, 4, 0.12, 0.3)
        smoke.puff(x, LAVA_Y + 0.4, z, 0.8, 4, 0.4)
      })
    },
    erupt(x, z) {
      // it swells, bursts right in view, and falls back smoothly before the camera clears the rim
      sim.hit(x, z, 5, 1.1, 0.95, 0.5)
      const N = 20
      for (let i = 0; i < N; i++) later(0.08 + i * 0.042, () => {
        const f = Math.sin(((i + 1) / (N + 1)) * Math.PI) ** 0.6
        const n = 5
        for (let j = 0; j < n; j++) {
          const a = Math.random() * Math.PI * 2
          const out2 = Math.random() ** 1.5 * 1.5
          const s = 0.07 + 0.22 * Math.random() ** 2.2
          drops.throw(x + Math.cos(a) * 0.3, LAVA_Y + 0.1, z + Math.sin(a) * 0.3, Math.cos(a) * out2, 14.4 * f * (0.62 + 0.38 * Math.random() ** 0.7), Math.sin(a) * out2, s, 1.05 + Math.random() * 0.12)
        }
        if (i % 4 === 0) {
          sim.hit(x, z, i % 8 ? -2.4 : 2.4, 0.9, 1, 0.4)
          smoke.puff(x, LAVA_Y + 1 + i * 0.2, z, 1.2 + Math.random(), 5, 0.35)
          out.onBlurp?.(f, x / 14)
        }
      })
      later(0.12, () => burst(new THREE.Vector3(x, LAVA_Y + 0.4, z), 90, 8.5, 1.9))
    },
    update(dt, renderer) {
      const sh = shared.uShock.value
      if (sh.w > 0 && (sh.z += dt) > 7) sh.w = 0
      rush.mesh.visible = Math.abs(rush.speed.value) > 3 || rushWarm-- > 0
      sim.update(renderer, dt)
      lakeReflection.value = sim.map.value
      for (const e of [...events]) if ((e.t -= dt) <= 0) {
        events.delete(e)
        e.fn()
      }
      drops.update(dt)
      crownMesh.update(dt)
      slabs.update(dt)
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
      volumetrics.setStrength(k < 0.45 ? 0 : k < 0.8 ? 0.65 : 1)
      sim.resize(k >= 1 ? 512 : k > 0.5 ? 384 : 256)
    },
  }
  return out
}
