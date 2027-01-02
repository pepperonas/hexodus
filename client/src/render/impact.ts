import * as THREE from 'three'
import type { Drops } from './fx.ts'
import { SplashSheet } from './splash.ts'
import { LAVA_Y } from './coords.ts'
import { COLD, HEAT, shared } from './glsl.ts'
import { LAKE_UV, type LavaSim } from './lava.ts'

/** Seconds after the blow at which the hole has closed and its jet shoots up. */
export const JET = 0.46

/**
 * What a heavy ball throws up out of thick melt: a thin sheet that opens into a crown, its rim drawn out into fingers,
 * tearing as it thins; then, when the hole closes, a jet whose tip pinches off. Both follow the throw of a stone:
 * height = v·t − ½·g·t².
 */
export class Crown {
  readonly group = new THREE.Group()
  private readonly u = { uAge: { value: -1 }, uAt: { value: new THREE.Vector3() }, uSeed: { value: 0 }, uLean: { value: new THREE.Vector2() } }

  private readonly sheet = new SplashSheet()

  constructor(private readonly drops: Drops) {
    const make = (jet: boolean) => {
      const m = new THREE.Mesh(jet ? new THREE.PlaneGeometry(1, 1, 44, 44) : this.sheet.geometry, new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { ...shared, ...this.u },
        vertexShader: /* glsl */ `uniform float uAge, uSeed; uniform vec3 uAt; uniform vec2 uLean; uniform sampler2D uNoise; varying vec3 vP; varying vec3 vSurfaceNormal; varying float vH, vN; varying vec2 vQ;
          void main() {
            float a = uv.x * 6.2831853, h = uv.y;
            vec2 e = vec2(cos(a), sin(a));
            vec4 n = textureLod(uNoise, e * 0.11 + uSeed, 0.0);
            vec3 p; float t;
            ${jet
              ? `t = max(0.0, uAge - ${JET});
            float top = max(0.0, 5.4 * t - 4.9 * t * t);
            float stands = smoothstep(0.0, 0.3, top);
            float r = mix(0.52, 0.11, smoothstep(0.0, 0.5, h)) * mix(1.55, 1.0, smoothstep(0.0, 0.25, t));
            r += 0.13 * exp(-pow(abs(h - 0.9) / 0.075, 2.0)) * smoothstep(0.1, 0.35, t);
            r *= 1.0 - 0.97 * exp(-pow(abs(h - 0.77) / 0.06, 2.0)) * smoothstep(0.29, 0.52, t);
            // The detached tip is now a ballistic drop. Pull the neck back into the jet.
            float pinch = smoothstep(0.47, 0.55, t);
            r *= 1.0 - pinch * smoothstep(0.68, 0.81, h);
            h -= pinch * max(0.0, h - 0.72);
            r *= sqrt(max(0.0, 1.0 - pow(max(0.0, h - 0.93) / 0.07, 2.0)));
            r *= 0.86 + 0.32 * textureLod(uNoise, vec2(h * 0.5 - t * 0.35, uSeed) + e * 0.05, 0.0).g;
            p = vec3(e.x * r, h * (top + 0.45) - 0.45 - 0.5 * (1.0 - stands), e.y * r);
            p.xz += uLean * h * h * top * 0.16;`
              : `p = position; t = uAge;`}
            vSurfaceNormal = normal;
            vH = h; vN = n.a; vQ = ${jet ? 'vec2(uv.x * 0.7, h * top * 0.55 - t * 0.2)' : 'vec2(uv.x * 3.0, h * 0.51 + p.y * 0.31 - t * 0.21) + e * (length(p.xz) * 0.18 + 0.075 * n.a)'};
            vP = uAt + p;
            gl_Position = uAge < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(vP, 1.0);
          }`,
        fragmentShader: /* glsl */ `uniform float uAge, uSeed, uCinema; uniform sampler2D uNoise; varying vec3 vP; varying vec3 vSurfaceNormal; varying float vH, vN; varying vec2 vQ;
          ${HEAT}
          ${COLD}
          void main() {
            float age = uAge${jet ? ` - ${JET}` : ''};
            vec2 q = vQ + 0.095 * texture2D(uNoise, vQ + uSeed).gb;
            vec4 a = texture2D(uNoise, q * (2.0 / 3.0) + uSeed), b = texture2D(uNoise, q * 2.0 - uSeed + vec2(0.0, age * 0.12));
            float n = a.r * 0.6 + b.g * 0.4;
            vec3 N = normalize(cross(dFdx(vP), dFdy(vP)));
            ${jet ? '' : 'if (uCinema > 0.5 && dot(vSurfaceNormal,vSurfaceNormal) > 0.01) N = normalize(vSurfaceNormal) * (gl_FrontFacing ? 1.0 : -1.0);'}
            float f = abs(dot(N, normalize(cameraPosition - vP)));
            // thin parts glow through, the skin darkens in the air
            float T = ${jet ? '0.9 - 0.3 * age + 0.08 * vH' : '0.78 - 0.26 * age - 0.09 * vH + 0.085 * smoothstep(0.86, 1.0, vH)'};
            T *= 0.77 + 0.34 * b.b + 0.12 * vN;
            n = n * 0.62 + texture2D(uNoise, q * 5.0 + a.rg * 0.2).r * 0.38;
            float skin = smoothstep(0.47, 0.69, n + age * ${jet ? '0.16' : '0.26'} - 0.05 + 0.1 * (1.0 - f));
            vec3 c = heat(T * (0.63 + 0.37 * f)) * (1.0 - skin) + heat(T * (0.12 + 0.2 * (1.0 - smoothstep(0.0, 0.5, skin)))) * skin;
            // the skin cracks as it is stretched
            float torn = (1.0 - smoothstep(0.0, 0.03, abs(b.a - 0.5 + (a.g - 0.5) * 0.3))) * skin;
            c += heat(T * 0.47) * pow(1.0 - f, 3.0) * (1.0 - skin) * 0.55;
            c += heat(T * 0.95) * torn * 0.8;
            c += vec3(0.05, 0.043, 0.04) * skin * (0.25 + max(0.0, dot(N, normalize(vec3(-0.55, 0.62, -0.5)))));
            gl_FragColor = vec4(tint(c), 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }))
      m.frustumCulled = false
      this.group.add(m)
      return m
    }
    make(false)
    make(true)
  }
  start(x: number, z: number, vx: number, vz: number): void {
    this.sheet.start(x, z, vx, vz)
    this.u.uAge.value = 0
    this.u.uSeed.value = Math.random()
    this.u.uAt.value.set(x, LAVA_Y, z)
    this.u.uLean.value.set(vx, vz)
  }
  /** Drawn, though nothing of it shows, in the first pictures: else the first splash of a visit would stutter. */
  private warm = 4
  update(dt: number): void {
    const u = this.u.uAge
    if (u.value < 0) {
      if (this.warm && !--this.warm) for (const m of this.group.children) m.visible = false
      return
    }
    this.warm = 0
    u.value += dt
    const [crown, jet] = this.group.children as [THREE.Object3D, THREE.Object3D]
    crown.visible = u.value < 1.15
    if (crown.visible) {
      this.sheet.update(u.value, dt, this.drops)
      if (shared.uCinema.value) this.sheet.smoothNormals()
    }
    jet.visible = u.value > JET && u.value < JET + 1.12
    if (u.value > JET + 1.55) u.value = -1
  }
}

/** Slabs of the crust: broken off by the blow, thrown tumbling through the air, floating for a while, then melting in. */
export class Slabs {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private readonly n = 64
  private warm = 4
  private readonly list = Array.from({ length: this.n }, () => ({ on: false, floats: false, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: new THREE.Vector3(), rest: new THREE.Quaternion(), heat: 0, age: 0 }))
  private readonly heat: THREE.InstancedBufferAttribute
  /** How firmly each lies on the waves, 0–1. */
  private readonly ride: THREE.InstancedBufferAttribute
  private next = 0

  constructor(private readonly sim: LavaSim, private readonly floor: (x: number, z: number) => number) {
    // a jagged plate: its outline is irregular, its broken side leans
    const M = 9
    const rim = Array.from({ length: M }, (_, i) => {
      const a = (i / M) * Math.PI * 2
      const r = 0.72 + 0.28 * Math.sin(i * 2.4 + 1) * Math.cos(i * 1.3)
      return [Math.cos(a) * r, Math.sin(a) * r] as const
    })
    const pos: number[] = []
    const side: number[] = []
    const tri = (e: number, ...v: (readonly [number, number, number])[]) => v.forEach((p) => (pos.push(...p), side.push(e)))
    for (let i = 0; i < M; i++) {
      const [ax, az] = rim[i]!
      const [bx, bz] = rim[(i + 1) % M]!
      const k = 0.84
      tri(0, [0, 0.55, 0], [bx, 0.5, bz], [ax, 0.5, az])
      tri(1, [ax, 0.5, az], [bx, 0.5, bz], [bx * k, -0.5, bz * k])
      tri(1, [ax, 0.5, az], [bx * k, -0.5, bz * k], [ax * k, -0.5, az * k])
      tri(1, [0, -0.6, 0], [ax * k, -0.5, az * k], [bx * k, -0.5, bz * k])
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('broken', new THREE.Float32BufferAttribute(side, 1))
    g.computeVertexNormals()
    this.heat = new THREE.InstancedBufferAttribute(new Float32Array(this.n), 1).setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('heat', this.heat)
    this.ride = new THREE.InstancedBufferAttribute(new Float32Array(this.n), 1).setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('ride', this.ride)
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      uniforms: { ...shared, uSim: sim.map },
      vertexShader: /* glsl */ `uniform sampler2D uSim; attribute float broken, heat, ride; varying float vB, vHeat; varying vec3 vN, vO;
        ${LAKE_UV}
        void main() { vB = broken; vHeat = heat; vO = position * 0.31 + float(gl_InstanceID) * 0.173;
          vN = normalize(mat3(instanceMatrix) * normal);
          vec4 w = instanceMatrix * vec4(position, 1.0);
          vec4 s = textureLod(uSim, lakeUv(instanceMatrix[3].xz), 1.5);
          w.y += ride * (s.g + 0.16 * (1.0 - smoothstep(0.1, 0.8, s.r)));
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `uniform sampler2D uNoise; varying float vB, vHeat; varying vec3 vN, vO;
        ${HEAT}
        ${COLD}
        void main() {
          float n = texture2D(uNoise, vO.xz * 0.9 + vO.y).r * 0.45 + texture2D(uNoise, vO.xz * 3.1 - vO.y).g * 0.3 + texture2D(uNoise, vO.xz * 8.0 + vO.y).b * 0.25;
          vec3 N = normalize(vN);
          vec3 stone = vec3(0.1, 0.092, 0.09) * (0.35 + n) * (0.12 + 0.75 * max(0.0, dot(N, normalize(vec3(-0.55, 0.62, -0.5)))));
          // lit from the melt below
          stone += tint(vec3(0.5, 0.11, 0.02)) * max(0.0, -N.y * 0.6 + 0.4) * (0.3 + n) * 0.5;
          float crack = (1.0 - smoothstep(0.0, 0.02, abs(n - 0.42))) * smoothstep(0.3, 0.6, vHeat) * 0.8;
          float T = mix(crack * vHeat * 0.75, vHeat * (0.22 + 0.85 * smoothstep(0.4, 0.62, n)), vB) + max(0.0, vHeat - 1.0) * 1.6;
          gl_FragColor = vec4(stone * (1.0 - min(1.0, T)) + tint(heat(T)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), this.n)
    this.mesh.frustumCulled = false
    const none = new THREE.Matrix4().makeScale(0, 0, 0)
    for (let i = 0; i < this.n; i++) this.mesh.setMatrixAt(i, none)
  }

  /** The crust breaks around a point; `vx`, `vz`: where the blow was heading. */
  shatter(x: number, z: number, vx: number, vz: number): void {
    const N = 15
    const r = Math.random
    for (let i = 0; i < N; i++) {
      const b = this.list[this.next]!
      this.next = (this.next + 1) % this.n
      const a = ((i + r() * 0.8) / N) * Math.PI * 2
      const size = 0.075 + 0.23 * r() ** 1.65
      const d = 0.42 + r() * 0.38
      // small ones fly far, big ones are only heaved up
      const out = (1.35 + r() * 1.9) * (0.25 / (size + 0.08))
      b.on = true
      b.floats = false
      b.age = 0
      b.heat = 0.58 + r() * 0.18
      b.p.set(x + Math.cos(a) * d, LAVA_Y - 0.075, z + Math.sin(a) * d)
      b.v.set(Math.cos(a) * out + vx * 0.55, (2.8 + r() * 3.4) * (0.27 / (size + 0.12)) ** 0.6, Math.sin(a) * out + vz * 0.55)
      b.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28)
      // the inner edge is pressed down: they turn over outwards
      b.w.set(Math.sin(a), 0, -Math.cos(a)).multiplyScalar(-(3 + r() * 7)).add(new THREE.Vector3((r() - 0.5) * 3.5, (r() - 0.5) * 3.5, (r() - 0.5) * 3.5))
      b.s.set(size, size * (0.2 + r() * 0.16), size * (0.7 + r() * 0.5))
    }
  }

  /** Splinters of the plate's edge: they fall beside the marble, exactly as fast as it does. */
  crumbs(x: number, y: number, z: number, ox: number, oz: number): void {
    const r = Math.random
    for (let i = 0; i < 15; i++) {
      const b = this.list[this.next]!
      this.next = (this.next + 1) % this.n
      const along = (r() - 0.5) * 0.7
      const size = 0.014 + 0.05 * r() ** 2.5
      b.on = true
      b.floats = false
      b.age = 0
      b.heat = 0
      b.p.set(x - oz * along + ox * 0.05, y - 0.04 - r() * 0.12, z + ox * along + oz * 0.05)
      b.v.set(ox * (0.15 + r() * 0.8) - oz * along, 0.5 * r() - 0.2, oz * (0.15 + r() * 0.8) + ox * along)
      b.q.set(r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5).normalize()
      b.w.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(22)
      b.s.set(size, size * 0.5, size * (0.5 + r() * 0.5))
    }
  }

  private readonly m = new THREE.Matrix4()
  private readonly dq = new THREE.Quaternion()
  private readonly level = new THREE.Quaternion()
  private readonly ax = new THREE.Vector3()
  update(dt: number): void {
    let any = false
    this.list.forEach((b, i) => {
      if (!b.on) return
      any = true
      b.age += dt
      if (!b.floats) {
        b.v.y -= 9.8 * dt
        b.p.addScaledVector(b.v, dt)
        const w = b.w.length()
        if (w > 1e-4) b.q.premultiply(this.dq.setFromAxisAngle(this.ax.copy(b.w).divideScalar(w), w * dt))
        b.heat = Math.max(Math.min(b.heat, 0.3), b.heat - dt * 0.16)
        const ground = this.floor(b.p.x, b.p.z)
        if (b.v.y < 0 && b.p.y < ground + b.s.y * 0.4) {
          b.floats = true
          b.age = ground > LAVA_Y ? -4 : 0
          b.p.y = ground + b.s.y * 0.3
          if (ground === LAVA_Y) this.sim.hit(b.p.x, b.p.z, -9 * b.s.x, 0.2 + b.s.x, 0.8)
          b.v.multiplyScalar(0.12).setY(0)
          // where it will come to lie: flat, turned as it is
          this.ax.set(0, 1, 0).applyQuaternion(b.q)
          this.level.setFromUnitVectors(this.ax, new THREE.Vector3(0, this.ax.y < 0 ? -1 : 1, 0)).multiply(b.q)
          b.w.set(0, 0, 0)
          b.rest.copy(this.level)
        }
      } else {
        b.p.addScaledVector(b.v, dt)
        b.q.slerp(b.rest, 1 - Math.exp(-dt * 5))
        // heat creeps in from below; softened, it goes down
        if (b.age > 0) b.heat = Math.min(1.12, b.heat + dt * 0.13)
        else b.heat = Math.max(0, b.heat - dt * 0.12)
        const melt = b.age - 1.4 - b.s.x * 5
        if (b.age < 0 && b.age > -0.4) b.s.multiplyScalar(Math.exp(-dt * 9))
        if (b.age >= 0 && b.age < dt * 2 && b.p.y > LAVA_Y + 0.4) b.on = false
        if (melt > 0) b.p.y -= dt * (0.05 + melt * 0.12)
        if (b.p.y < LAVA_Y - 0.35) b.on = false
      }
      this.heat.array[i] = b.heat
      this.ride.array[i] = b.floats && b.p.y < LAVA_Y + 0.4 ? Math.min(1, b.age * 4) : 0
      if (!b.on) this.m.makeScale(0, 0, 0)
      else this.m.compose(b.p, b.q, b.s)
      this.mesh.setMatrixAt(i, this.m)
    })
    if (this.warm) this.warm--
    this.mesh.visible = any || this.warm > 0
    if (!any) return
    this.mesh.instanceMatrix.needsUpdate = true
    this.heat.needsUpdate = this.ride.needsUpdate = true
  }
}
