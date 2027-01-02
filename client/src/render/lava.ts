import * as THREE from 'three'
import { LAVA_Y } from './coords.ts'
import { COLD, HEAT, shared } from './glsl.ts'
import { LAKE } from './ground.ts'

const HITS = 16
/** Fixed real-time tick. At 1024² the Courant number is 0.609 at normal speed. */
const STEP = 1 / 60
/** Steps of the past before the first look. */
const WARM = 60

/** The slow current that carries the crust; the simulation and the picture must agree on it. */
const FLOW = /* glsl */ `
vec2 flow(vec2 p) {
  vec4 n = texture2D(uNoise, p * 0.0105 + uTime * vec2(0.0011, 0.0007));
  return (n.rg - 0.5) * 1.5;
}`
export const LAKE_UV = /* glsl */ `vec2 lakeUv(vec2 p) { return p / ${(2 * LAKE).toFixed(1)} + 0.5; }`

/**
 * A lava lake on the graphics card. Per texel: r temperature, g height of the surface, b its speed, a distance to the
 * nearest rift. Rifts wander, tear open and heal; what they release cools while the current carries it; blows from
 * outside (marbles, bubbles, drops) break the crust and send slow, heavy waves.
 */
export class LavaSim {
  readonly map = { value: null as THREE.Texture | null }
  private a: THREE.WebGLRenderTarget
  private b: THREE.WebGLRenderTarget
  private readonly quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private readonly cam = new THREE.Camera()
  private readonly hits = Array.from({ length: HITS }, () => new THREE.Vector4())
  /** Per blow: its heat, and how quickly it warms (per second). */
  private readonly heats = Array.from({ length: HITS }, () => new THREE.Vector2())
  private readonly blows: { x: number; z: number; power: number; radius: number; heat: number; time: number; left: number }[] = []
  /** The lake in its former fineness, to be taken over. */
  private old: THREE.WebGLRenderTarget | null = null
  private warm = false

  constructor(shore: THREE.Texture, size = 512) {
    this.a = LavaSim.target(size)
    this.b = LavaSim.target(size)
    this.map.value = this.a.texture
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
    this.quad = new THREE.Mesh(g, new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { ...shared, uPrev: { value: null }, uShore: { value: shore }, uHit: { value: this.hits }, uHeat: { value: this.heats }, uDt: { value: STEP }, uTexel: { value: 1 / size }, uFirst: { value: 1 }, uCopy: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `precision highp float; precision highp int;
        uniform sampler2D uPrev, uNoise, uShore; uniform vec4 uHit[${HITS}]; uniform vec2 uHeat[${HITS}];
        uniform float uTime, uDt, uTexel, uFirst, uCopy; varying vec2 vUv;
        ${FLOW}
        vec2 hash2(ivec2 c) {
          uvec2 v = uvec2(c + 4096);
          v = v * 1664525u + 1013904223u; v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u;
          v.x += v.y * 1664525u; v.y += v.x * 1664525u; v ^= v >> 16u;
          return vec2(v) / 4294967295.0;
        }
        void main() {
          if (uCopy > 0.5) { gl_FragColor = texture2D(uPrev, vUv); return; }
          vec2 p = (vUv - 0.5) * ${(2 * LAKE).toFixed(1)};
          vec4 s = texture2D(uPrev, vUv);
          float T = texture2D(uPrev, vUv - flow(p) * uDt / ${(2 * LAKE).toFixed(1)}).r;
          // rifts: borders of plates whose centres wander
          vec4 n1 = texture2D(uNoise, p * 0.031);
          vec4 n2 = texture2D(uNoise, p * 0.127 + uTime * 0.0012);
          vec2 q = (p + (n1.rg - 0.5) * 7.0 + (n2.ba - 0.5) * 2.0) / 7.8;
          ivec2 c = ivec2(floor(q));
          vec2 f = fract(q);
          float F1 = 9.0, F2 = 9.0;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 o = hash2(c + ivec2(i, j));
            o = 0.5 + 0.44 * sin(uTime * (0.03 + 0.05 * o.yx) + 6.2831853 * o);
            float d = length(vec2(i, j) + o - f);
            if (d < F1) { F2 = F1; F1 = d; } else if (d < F2) F2 = d;
          }
          float e = F2 - F1;
          // some rifts stand open while others have healed; this changes within a minute
          float act = texture2D(uNoise, p * 0.019 + uTime * vec2(0.0019, -0.0014)).b;
          float live = smoothstep(0.3, 0.68, act);
          float wide = 0.016 + 0.14 * live * live;
          float breath = 0.88 + 0.12 * sin(uTime * 0.7 + act * 40.0);
          float S = (1.0 - smoothstep(wide * 0.3, wide + 0.04, e)) * (0.64 + 0.4 * live) * breath;
          // the lake works at its shore: a broken bright line where the crust rubs against the rock
          float sh = texture2D(uShore, vUv).r * 4.0;
          S = max(S, (1.0 - smoothstep(0.1, 0.42, abs(sh - 0.22))) * smoothstep(0.4, 0.62, n2.g) * 0.72);
          S *= smoothstep(0.0, 0.2, sh);
          T = max(0.0, T - uDt * (0.022 + 0.085 * T));
          if (S > T) T = mix(T, S, 1.0 - exp(-uDt * 1.6));
          if (uFirst > 0.5) { T = S; s = vec4(S, 0.0, 0.0, e); }
          float h = s.g, v = s.b;
          // Dampen short waves using the velocity Laplacian. Changing the wave
          // speed on alternating long/short frames used to pump energy into the grid.
          vec2 ex = vec2(uTexel, 0.0);
          vec2 lap = texture2D(uPrev, vUv + ex).gb + texture2D(uPrev, vUv - ex).gb
                   + texture2D(uPrev, vUv + ex.yx).gb + texture2D(uPrev, vUv - ex.yx).gb - 4.0 * s.gb;
          float cell = ${(2 * LAKE).toFixed(1)} * uTexel;
          float courant2 = min(0.38, 6.6 * uDt * uDt / (cell * cell));
          float viscosity = min(0.045, 0.013 * uDt / (cell * cell));
          v += (lap.x * courant2 / uDt + lap.y * viscosity) * step(uFirst, 0.5);
          v -= h * 1.1 * uDt;
          for (int i = 0; i < ${HITS}; i++) {
            if (uHit[i].w <= 0.0) continue;
            float d = length(p - uHit[i].xy) / uHit[i].w;
            if (d > 3.0) continue;
            float g = exp(-d * d);
            v += uHit[i].z * g;
            // the crust breaks along ragged lines; it takes a moment to glow, a sudden patch of light would flicker
            T += max(0.0, uHeat[i].x * smoothstep(1.6, 0.6, d + (n2.r - 0.5) * 0.9) - T) * (1.0 - exp(-uDt * uHeat[i].y));
          }
          // thick crust swallows waves, open melt carries them
          v *= exp(-uDt * mix(2.4, 0.9, clamp(T * 1.4, 0.0, 1.0)));
          h = clamp(h + v * uDt, -1.8, 1.8);
          gl_FragColor = vec4(min(T, 1.25), h, v, e);
        }`,
    }))
    this.quad.frustumCulled = false
  }

  private static target(size: number): THREE.WebGLRenderTarget {
    const t = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      wrapS: THREE.MirroredRepeatWrapping,
      wrapT: THREE.MirroredRepeatWrapping,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
    })
    return t
  }

  /** A blow on the surface: `power` < 0 pushes it down, `heat` breaks the crust open; all of it within `time` seconds. */
  hit(x: number, z: number, power: number, radius: number, heat: number, time = 0.26): void {
    // when much comes down at once, the small drops are not missed
    if (this.blows.length < (radius < 0.5 ? HITS - 4 : 48)) this.blows.push({ x, z, power, radius, heat, time, left: time })
  }

  /** Changes the fineness; the lake stays as it is. */
  resize(size: number): void {
    if (this.a.width === size) return
    if (this.warm && !this.old) this.old = this.a
    else this.a.dispose()
    this.b.dispose()
    this.a = LavaSim.target(size)
    this.b = LavaSim.target(size)
    this.quad.material.uniforms.uTexel!.value = 1 / size
    this.map.value = this.a.texture
  }

  private aged = 0
  /** Lets some of the time pass that lies before the first look, so that the crust has a history. True when it is done. */
  age(r: THREE.WebGLRenderer, steps: number): boolean {
    const u = this.quad.material.uniforms
    const before = r.getRenderTarget()
    const t = shared.uTime.value
    u.uDt!.value = 0.12
    for (; steps > 0 && this.aged < WARM; steps--, this.aged++) {
      u.uFirst!.value = this.aged === 0 ? 1 : 0
      shared.uTime.value = t - (WARM - this.aged) * 0.12
      this.pass(r, true)
    }
    shared.uTime.value = t
    u.uDt!.value = STEP
    u.uFirst!.value = 0
    r.setRenderTarget(before)
    return (this.warm = this.aged >= WARM)
  }
  private takeOver(r: THREE.WebGLRenderer): void {
    const u = this.quad.material.uniforms
    u.uPrev!.value = this.old!.texture
    u.uCopy!.value = 1
    r.setRenderTarget(this.a)
    r.render(this.quad, this.cam)
    u.uCopy!.value = 0
    this.old!.dispose()
    this.old = null
  }
  /** How much of that is done, 0–1. */
  get share(): number {
    return this.aged / WARM
  }
  /** What must be compiled before the first look, and for which kind of target. */
  get program(): { mesh: THREE.Mesh; target: THREE.WebGLRenderTarget } {
    return { mesh: this.quad, target: this.a }
  }

  private remainder = 0

  update(r: THREE.WebGLRenderer, real: number, speed: number): void {
    const before = r.getRenderTarget()
    if (!this.warm) this.age(r, WARM)
    if (this.old) this.takeOver(r)
    // Integrate in fixed ticks even if display frames alternate between 30 and 60 Hz.
    // Only the deliberate time ramp of a fall scales the physics step.
    this.remainder += real
    const n = Math.floor((this.remainder + 1e-9) / STEP)
    this.remainder -= n * STEP
    const u = this.quad.material.uniforms.uDt!
    u.value = STEP * speed
    for (let i = 0; i < n; i++) this.pass(r, false)
    u.value = STEP
    r.setRenderTarget(before)
  }
  private pass(r: THREE.WebGLRenderer, quiet: boolean): void {
    const dt = this.quad.material.uniforms.uDt!.value as number
    for (let i = 0; i < HITS; i++) {
      const b = quiet ? undefined : this.blows[i]
      if (b) {
        this.hits[i]!.set(b.x, b.z, (b.power * Math.min(b.left, dt)) / b.time, b.radius)
        this.heats[i]!.set(b.heat, 3.2 / b.time)
        b.left -= dt
      } else this.hits[i]!.set(0, 0, 0, 0)
    }
    if (!quiet) for (let i = Math.min(HITS, this.blows.length) - 1; i >= 0; i--) if (this.blows[i]!.left <= 0) this.blows.splice(i, 1)
    this.quad.material.uniforms.uPrev!.value = this.a.texture
    r.setRenderTarget(this.b)
    r.render(this.quad, this.cam)
    ;[this.a, this.b] = [this.b, this.a]
    this.map.value = this.a.texture
  }
}

/** The surface as it is seen: relief from the simulation, photographed rock carried by the current, glow from the heat. */
export function lavaSurface(sim: LavaSim, shore: THREE.Texture, uCrust: { value: THREE.Texture | null }): THREE.Mesh {
  return makeLake(lavaGeometry(), sim, shore, uCrust)
}

// Rings concentrate vertices at the point of entry.
export function lavaGeometry(fine = false): THREE.BufferGeometry {
  const RINGS = fine ? 192 : 110
  const SEG = fine ? 352 : 220
  const pos: number[] = []
  const idx: number[] = []
  for (let i = 0; i <= RINGS; i++) {
    const rad = 95 * (i / RINGS) ** 1.9
    for (let k = 0; k < SEG; k++) {
      const a = ((k + (i % 2) * 0.5) / SEG) * Math.PI * 2
      pos.push(Math.cos(a) * rad, 0, Math.sin(a) * rad)
      if (i === RINGS) continue
      const n = (k + 1) % SEG
      idx.push(i * SEG + k, i * SEG + n, (i + 1) * SEG + k, i * SEG + n, (i + 1) * SEG + n, (i + 1) * SEG + k)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  return g
}

function makeLake(g: THREE.BufferGeometry, sim: LavaSim, shore: THREE.Texture, uCrust: { value: THREE.Texture | null }): THREE.Mesh {
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { ...shared, uSim: sim.map, uShore: { value: shore }, uCrust },
    vertexShader: /* glsl */ `uniform sampler2D uSim; uniform vec3 uFloat; uniform vec4 uShock; varying vec3 vP; varying float vD;
      ${LAKE_UV}
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vec4 s = textureLod(uSim, lakeUv(w.xz), 0.0);
        w.y += s.g + 0.16 * (1.0 - smoothstep(0.1, 0.8, s.r));
        // Resolve the cavity inside the broader simulated wave, then collapse into the jet.
        if (uShock.w > 0.0 && uShock.z < 0.54) {
          float age = uShock.z;
          float r = length(w.xz - uShock.xy);
          float rim = 0.34 + 1.15 * sqrt(age);
          float depth = smoothstep(0.0, 0.095, age) * (1.0 - smoothstep(0.21, 0.54, age));
          float edge = (r - rim) / 0.19;
          w.y += depth * (0.23 * exp(-edge * edge) - 0.86 * (1.0 - smoothstep(0.0, rim, r)));
        }
        // thick melt follows what floats in it and creeps up its sides
        float near = length(w.xz - uFloat.xy);
        w.y = mix(w.y, modelMatrix[3].y + 0.2 * exp(-pow(max(0.0, near - 0.4) * 4.0, 2.0)), uFloat.z * (1.0 - smoothstep(0.6, 1.9, near)));
        vP = w.xyz;
        vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `uniform float uTime, uFire, uCinema; uniform vec4 uShock; uniform sampler2D uNoise, uSim, uShore, uCrust; varying vec3 vP; varying float vD;
      ${HEAT}
      ${COLD}
      ${FLOW}
      ${LAKE_UV}
      const float PERIOD = 15.0;
      // r, g: slope of the stone, b: cracks (dark = deep), a: finer cracks
      vec4 stone(vec2 p) {
        vec4 r1 = texture2D(uCrust, p * 0.082);
        vec4 r2 = texture2D(uCrust, mat2(0.8, 0.6, -0.6, 0.8) * p * 0.23);
        return vec4((r1.rg - 0.5) * 1.5 + (r2.rg - 0.5) * 1.15, r1.b, r2.b);
      }
      void main() {
        // hot air trembles over the melt
        float near = textureLod(uSim, lakeUv(vP.xz), 3.5 + uCinema).r;
        vec2 p = vP.xz + (texture2D(uNoise, vec2(vP.x * 0.16, vP.z * 0.16 + uTime * 0.21)).rg - 0.5) * mix(0.34, 0.095, uCinema) * smoothstep(0.08, 0.6, near);
        vec2 uv = lakeUv(p);
        vec4 s = texture2D(uSim, uv);
        float E = mix(0.16, 0.13, uCinema);
        vec4 sx = texture2D(uSim, lakeUv(p + vec2(E, 0.0))), sz = texture2D(uSim, lakeUv(p + vec2(0.0, E)));
        vec3 dx = (sx - s).rga / E, dz = (sz - s).rga / E;
        float T = s.r;

        // the photographs drift with the current: two copies half a period apart hide each other's return
        vec2 v = flow(p);
        float f0 = fract(uTime / PERIOD), f1 = fract(uTime / PERIOD + 0.5);
        float w1 = abs(2.0 * f0 - 1.0), w0 = 1.0 - w1;
        vec4 st = stone(p - v * (f0 - 0.5) * PERIOD) * w0 + stone(p - v * (f1 - 0.5) * PERIOD + 17.3) * w1;
        float keep = 1.0 / sqrt(w0 * w0 + w1 * w1);
        st.rg *= keep;
        st.ba = (st.ba - 0.5) * keep + 0.5;
        float rock = st.b * 0.6 + st.a * 0.4;
        vec4 hi = texture2D(uNoise, p * 0.09 - v * 0.2);

        // young crust wrinkles into ropes across the current
        float young = smoothstep(0.08, 0.3, T) * (1.0 - smoothstep(0.42, 0.7, T));
        float phase = s.a * 44.0 + hi.r * 24.0 + fract(hi.a * 3.0) * 1.5 + st.a * 3.4;
        float rope = young * smoothstep(0.5, 0.72, hi.b + (st.b - 0.5) * 0.3);
        vec2 slope = st.rg * mix(1.0, 0.45, young) + vec2(dx.b, dz.b) * cos(phase) * 1.0 * rope - vec2(dx.g, dz.g) * vec2(1.0, 1.0) * 1.5;
        vec3 n = normalize(vec3(slope.x, 0.66, -slope.y));
        vec3 view = normalize(cameraPosition - vP);

        // where the melt lies open, torn along the cracks of the stone
        float tear = T + (0.5 - rock) * 0.55 + sin(phase) * 0.05 * rope;
        // a marble struck: a wave of pressure runs out and lets the fire show through the cracks, and the crust splits
        // into rays from the hole; both fade as they cool
        float shock = 0.0, ray = 0.0;
        if (uShock.w > 0.0) {
          vec2 sp = p - uShock.xy;
          float sd = length(sp), age = uShock.z;
          float front = 1.0 + 15.0 * (1.0 - exp(-age * 1.1));
          shock = exp(-pow((sd - front) / (0.7 + age * 0.9), 2.0)) * exp(-age * 1.2);
          vec4 jag = texture2D(uNoise, sp * 0.055 + 0.31), fine2 = texture2D(uNoise, sp * 0.21);
          float an = atan(sp.y, sp.x) / 6.2831853 * 11.0 + (jag.r - 0.5) * 3.0 + (fine2.g - 0.5) * 0.7;
          float id = floor(an);
          float len = 3.2 + 5.5 * fract(sin(id * 91.7) * 437.5);
          float reach = len * (1.0 - exp(-age * 5.0));
          float off = abs(fract(an) - 0.5) * sd * 0.571;
          float w = 0.02 + 0.13 * max(0.0, 1.0 - sd / len) * (0.5 + fine2.b);
          ray = (1.0 - smoothstep(w * 0.35, w + 0.05, off)) * smoothstep(reach, reach - 0.7, sd) * smoothstep(0.35, 0.8, sd) * exp(-age * 0.62);
          // in slow motion this is a fifth of a second: there at once it would be a flash
          shock *= uShock.w * smoothstep(0.0, 0.015, age); ray *= uShock.w;
        }
        tear += shock * 0.34;
        float open = smoothstep(0.56, 0.74, tear);
        float veins = smoothstep(0.44, 0.18, st.b) * smoothstep(0.1, 0.5, T) + smoothstep(0.34, 0.12, st.a) * smoothstep(0.24, 0.6, T) * 0.7;
        // a thin skin forms on it and tears again
        vec2 skinUV = p * 0.085 + (hi.ba - 0.5) * 0.16;
        vec4 fl = texture2D(uNoise, skinUV - v * (f0 - 0.5) * PERIOD * 0.085) * w0
                + texture2D(uNoise, skinUV - v * (f1 - 0.5) * PERIOD * 0.085) * w1;
        float skin = smoothstep(0.36, 0.66, fl.g * 0.6 + st.a * 0.4 + (0.9 - T) * 0.35);
        float slosh = clamp(s.g * 0.22 + length(vec2(dx.g, dz.g)) * 0.22, -0.16, 0.34);
        float heatv = open * (0.44 + 0.5 * smoothstep(0.55, 1.05, T) + 0.24 * (fl.r - 0.5) + slosh) * (1.0 - 0.62 * skin * (1.0 - smoothstep(0.85, 1.1, T)));
        heatv += (1.0 - open) * (veins * (0.3 + 0.28 * T) + smoothstep(0.12, 0.62, T) * 0.17 * (1.15 - rock));
        // the rift itself: a crooked bright line, thin where it is closing, white where it has just torn
        float gap = s.a + (rock - 0.5) * 0.055 + (hi.g - 0.5) * 0.02;
        float glint = texture2D(uNoise, p * 0.05 + uTime * vec2(0.004, -0.003)).g;
        float line = (1.0 - smoothstep(0.006, 0.026 + 0.05 * T, gap)) * smoothstep(0.1, 0.42, T);
        heatv = max(heatv, line * (0.4 + 0.42 * T + 0.5 * (glint - 0.45)));
        heatv += shock * smoothstep(0.62, 0.2, rock) * 0.5;
        heatv = max(heatv, ray * (0.86 + 0.3 * (st.a - 0.5)));
        heatv += exp(-max(gap, 0.0) * 22.0) * smoothstep(0.1, 0.5, T) * 0.13 * (1.2 - rock) * (1.0 - open);
        float fire = mix(0.22, 1.0, min(uFire, 1.0));
        heatv *= fire * (1.0 + 0.12 * max(0.0, uFire - 1.0));

        // the crust itself: grey, a little silvery where it is young, lit by pale smoke above and by the rifts beside it
        float sh = texture2D(uShore, uv).r * 4.0;
        float ground = mix(0.35, 1.0, smoothstep(0.0, 1.3, sh));
        vec3 albedo = mix(vec3(0.098, 0.092, 0.09), vec3(0.15, 0.143, 0.142), young * 0.7) * (0.55 + hi.g * 0.75) * smoothstep(0.1, 0.6, rock + 0.1);
        vec3 L = normalize(vec3(-0.55, 0.62, -0.5));
        float moon = max(0.0, dot(n, L));
        float gloss = pow(max(0.0, dot(n, normalize(L + view))), 26.0) * (0.12 + 0.75 * young);
        vec3 light = vec3(0.64, 0.6, 0.64) * moon * moon + vec3(0.085, 0.076, 0.078);
        vec3 toRift = normalize(vec3(dx.r * 3.0, 0.3, dz.r * 3.0));
        light += tint(vec3(4.6, 1.02, 0.2)) * fire * max(0.0, dot(n, toRift)) * (near * 0.9 + 0.35 * T);
        vec3 c = (albedo * light + vec3(0.075, 0.075, 0.088) * gloss) * ground * (1.0 - open);
        c += tint(heat(heatv));

        float fog = 1.0 - exp(-pow(vD * 0.0165, 2.0));
        float smoke = texture2D(uNoise, vP.xz * 0.012 + uTime * vec2(0.005, 0.003)).a;
        c = mix(c, tint(vec3(0.034, 0.013, 0.0078)) * (0.5 + smoke * 0.9) * (0.75 + near * 1.0), clamp(fog + smoothstep(0.5, 0.95, smoke) * 0.16, 0.0, 1.0));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }))
  mesh.position.y = LAVA_Y
  mesh.frustumCulled = false
  return mesh
}
