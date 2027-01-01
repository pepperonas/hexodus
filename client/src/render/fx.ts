import * as THREE from 'three'
import { LAVA_Y } from './coords.ts'
import { COLD, HEAT, shared } from './glsl.ts'
import type { LavaSim } from './lava.ts'
import type { Shore } from './rocks.ts'

/** Thick drops of melt: they stretch in flight, crust over, and sink where they land or cool on the rock. */
export class Drops {
  readonly mesh: THREE.InstancedMesh<THREE.SphereGeometry, THREE.ShaderMaterial>
  private readonly n = 480
  private readonly p = new Float32Array(this.n * 3)
  private readonly v = new Float32Array(this.n * 3)
  private readonly size = new Float32Array(this.n)
  private readonly heat: THREE.InstancedBufferAttribute
  /** 0 free, 1 in the air, 2 lying on rock. */
  private readonly state = new Uint8Array(this.n)
  private next = 0
  private readonly mtx = new THREE.Matrix4()
  private readonly dir = new THREE.Vector3()
  private readonly q = new THREE.Quaternion()

  constructor(private readonly sim: LavaSim, private readonly shore: Shore) {
    const g = new THREE.SphereGeometry(1, 14, 10)
    this.heat = new THREE.InstancedBufferAttribute(new Float32Array(this.n), 1).setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('heat', this.heat)
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      uniforms: shared,
      vertexShader: /* glsl */ `attribute float heat; varying float vH; varying vec3 vN, vV, vO;
        void main() {
          vO = position + instanceMatrix[3].xyz * 0.0 + float(gl_InstanceID) * 3.7;
          vec3 p = position * (1.0 + 0.16 * sin(position.y * 5.0 + float(gl_InstanceID)) * cos(position.x * 4.0));
          // right in front of the lens a drop would light up the whole picture and be gone in the next
          p *= smoothstep(0.55, 2.15, length((modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz));
          vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
          // Inverse transpose for orthogonal axes with nonuniform stretch.
          mat3 axes = mat3(instanceMatrix);
          vec3 scale2 = vec3(dot(axes[0], axes[0]), dot(axes[1], axes[1]), dot(axes[2], axes[2]));
          vN = normalize(normalMatrix * axes * (normal / max(vec3(1e-8), scale2)));
          vV = -mv.xyz; vH = heat;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `uniform sampler2D uNoise; varying float vH; varying vec3 vN, vV, vO;
        ${HEAT}
        ${COLD}
        void main() {
          float n = texture2D(uNoise, vO.xy * 0.13 + vO.z * 0.07).r;
          float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
          float crust = smoothstep(vH - 0.12, vH + 0.14, n * 0.95 + 0.02);
          vec3 hot = heat(vH * (0.49 + 0.42 * f) * (1.13 - n * 0.27));
          vec3 cold = vec3(0.03, 0.026, 0.025) * (0.3 + 0.9 * max(0.0, normalize(vN).y)) + heat(vH * 0.34);
          gl_FragColor = vec4(tint(mix(hot, cold, crust)), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), this.n)
    this.mesh.frustumCulled = false
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mtx.makeScale(0, 0, 0)
    for (let i = 0; i < this.n; i++) this.mesh.setMatrixAt(i, this.mtx)
  }

  throw(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, heat = 1.05): void {
    const i = this.next
    this.next = (i + 1) % this.n
    this.p.set([x, y, z], i * 3)
    this.v.set([vx, vy, vz], i * 3)
    this.size[i] = size
    this.heat.array[i] = heat
    this.state[i] = 1
  }
  /** A fountain; `lean` tips it to one side. */
  fountain(x: number, z: number, n: number, speed: number, size: number, spread = 0.42): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2
      const up = speed * (0.55 + Math.random() * 0.75)
      const out = speed * spread * Math.random()
      this.throw(x + Math.cos(a) * 0.2, LAVA_Y + 0.1, z + Math.sin(a) * 0.2, Math.cos(a) * out, up, Math.sin(a) * out, size * (0.28 + 0.9 * Math.random() ** 2.4), 0.85 + Math.random() * 0.25)
    }
  }

  update(dt: number): void {
    const { p, v } = this
    let any = false
    for (let i = 0; i < this.n; i++) {
      if (!this.state[i]) continue
      any = true
      const j = i * 3
      let h = this.heat.array[i]!
      let s = this.size[i]!
      if (this.state[i] === 1) {
        for (let k = 0; k < 3; k++) p[j + k]! += v[j + k]! * dt
        p[j + 1]! -= 4.9 * dt * dt
        v[j + 1]! -= 9.8 * dt
        h -= dt * (0.1 + 0.05 / (s + 0.1))
        const floor = this.shore.floor(p[j]!, p[j + 2]!)
        if (v[j + 1]! < 0 && p[j + 1]! < floor + s * 0.3) {
          if (floor === LAVA_Y || p[j + 1]! < floor - 0.7) {
            this.sim.hit(p[j]!, p[j + 2]!, -1.6 * Math.min(1, s * 3), 0.25 + s * 1.3, 0.72 + h * 0.3)
            this.state[i] = 0
            s = 0
          } else {
            p[j + 1] = floor + s * 0.12
            this.state[i] = 2
          }
        }
      } else {
        h -= dt * 0.28
        if (h < 0.12) this.size[i] = s -= dt * 0.12
        if (s <= 0.01) {
          this.state[i] = 0
          s = 0
        }
      }
      this.heat.array[i] = Math.max(0, h)
      const speed = Math.hypot(v[j]!, v[j + 1]!, v[j + 2]!)
      const long = this.state[i] === 1 ? 1 + Math.min(1.1, speed * 0.085) : 1
      if (this.state[i] === 1) this.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.dir.set(v[j]!, v[j + 1]!, v[j + 2]!).normalize())
      else this.q.identity()
      const flat = this.state[i] === 2 ? 0.42 : long
      const wide = this.state[i] === 2 ? 1.5 : 1 / Math.sqrt(long)
      this.mesh.setMatrixAt(i, this.mtx.compose(this.dir.set(p[j]!, p[j + 1]!, p[j + 2]!), this.q, new THREE.Vector3(s * wide, s * flat, s * wide)))
    }
    this.mesh.visible = any
    if (!any) return
    this.mesh.instanceMatrix.needsUpdate = true
    this.heat.needsUpdate = true
  }
}

/** Smoke: soft volcanic billows that rise, turn and thin out, backlit by the magma below. */
export class Smoke {
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private readonly n = 72
  /** x, y, z, size at birth. */
  private readonly from: THREE.InstancedBufferAttribute
  /** birth, life, density, seed. */
  private readonly when: THREE.InstancedBufferAttribute
  private next = 0
  private wait = 0
  amount = 1

  constructor(private readonly shore: Shore) {
    const g = new THREE.PlaneGeometry(2, 2)
    this.from = new THREE.InstancedBufferAttribute(new Float32Array(this.n * 4), 4).setUsage(THREE.DynamicDrawUsage)
    this.when = new THREE.InstancedBufferAttribute(new Float32Array(this.n * 4).fill(-999), 4).setUsage(THREE.DynamicDrawUsage)
    g.setAttribute('born', this.from)
    g.setAttribute('span', this.when)
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: shared,
      vertexShader: /* glsl */ `attribute vec4 born, span; uniform float uTime; varying vec2 vUv; varying float vA, vSeed, vLow, vAge;
        void main() {
          float age = (uTime - span.x) / span.y;
          vUv = position.xy; vSeed = span.w; vAge = age;
          if (age < 0.0 || age > 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float t = age * span.y;
          vec3 c = born.xyz + vec3(sin(span.w * 40.0 + t * 0.32) * 0.65 * t * 0.35, t * (1.28 - age * 0.38), cos(span.w * 23.0 + t * 0.28) * 0.65 * t * 0.35);
          float size = born.w * (0.6 + 2.05 * sqrt(age));
          float a = span.w * 6.28 + t * (span.w - 0.5) * 0.45;
          vec4 mv = viewMatrix * vec4(c, 1.0);
          mv.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * size;
          gl_Position = projectionMatrix * mv;
          vLow = exp(-max(0.0, c.y - (${LAVA_Y.toFixed(1)})) * 0.145);
          vA = span.z * smoothstep(0.0, 0.18, age) * pow(1.0 - age, 1.35) * smoothstep(2.8, 7.5, -mv.z);
        }`,
      fragmentShader: /* glsl */ `uniform sampler2D uNoise; uniform float uTime, uFire; varying vec2 vUv; varying float vA, vSeed, vLow, vAge;
        ${COLD}
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          vec2 q = vUv * 0.18 + vSeed * 7.0;
          vec2 w = texture2D(uNoise, q * 0.72 + uTime * 0.009).rg - 0.5;
          float n = texture2D(uNoise, q + w * 0.34 - uTime * 0.007).b * 0.62 + texture2D(uNoise, q * 2.6 + w * 0.48).a * 0.38;
          float a = smoothstep(0.24, 0.76, n + (0.64 - r) * 0.74) * smoothstep(1.0, 0.42, r) * vA;
          vec3 ash = vec3(0.115, 0.095, 0.092) * (0.55 + n * 0.9);
          vec3 under = tint(vec3(0.66, 0.165, 0.032)) * vLow * (0.35 + n * 0.95) * min(uFire, 1.35);
          gl_FragColor = vec4(ash + under, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), this.n)
    this.mesh.frustumCulled = false
    // Pre-seed ambient plumes so volcanic smoke is already drifting gently on the very first frame
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + (Math.random() - 0.5) * 0.35
      const d = i % 2 === 0 ? 5.6 + Math.random() * 6.0 : 9.5 + Math.random() * 11.0
      const life = 9 + Math.random() * 6
      const age = Math.random() * 0.75
      this.from.array.set([Math.cos(a) * d, LAVA_Y + 1.4, Math.sin(a) * d, 1.8 + Math.random() * 2.0], this.next * 4)
      this.when.array.set([-age * life, life, 0.32 + Math.random() * 0.18, Math.random()], this.next * 4)
      this.next = (this.next + 1) % this.n
    }
    this.from.needsUpdate = this.when.needsUpdate = true
  }

  puff(x: number, y: number, z: number, size: number, life: number, density: number): void {
    const i = this.next
    this.next = (i + 1) % this.n
    this.from.array.set([x, y, z, size], i * 4)
    this.when.array.set([shared.uTime.value, life, density, Math.random()], i * 4)
    this.from.needsUpdate = this.when.needsUpdate = true
  }
  update(dt: number): void {
    this.wait -= dt
    if (this.wait > 0 || this.amount <= 0) return
    this.wait = (0.3 + Math.random() * 0.36) / this.amount
    const a = Math.random() * Math.PI * 2
    const nearRim = Math.random() < 0.55
    const d = nearRim ? 5.4 + Math.random() * 6.2 : 9.0 + Math.random() * 14.0
    const x = Math.cos(a) * d
    const z = Math.sin(a) * d
    if (nearRim || this.shore.floor(x, z) === LAVA_Y) {
      this.puff(x, LAVA_Y + (nearRim ? 2.4 : 0.8), z, 1.8 + Math.random() * 2.1, 8.5 + Math.random() * 6, 0.32 + Math.random() * 0.2)
    }
  }
}

/**
 * Stratified volcanic mist drifting lazily beneath the floating obsidian plate.
 * Three domain-warped procedural haze layers at staggered depths give clear atmospheric volume
 * without ever crossing above y = 0 (so the board and marbles remain 100% crisp) and fade smoothly
 * if the camera dives through a layer.
 */
export class Mist {
  readonly group = new THREE.Group()
  private readonly intensity = { value: 1 }

  constructor() {
    const layers: readonly { y: number; size: number; opacity: number; scale: number; speed: readonly [number, number]; glow: number }[] = [
      { y: -2.0, size: 46, opacity: 0.22, scale: 0.056, speed: [0.012, 0.006], glow: 0.34 },
      { y: -4.8, size: 54, opacity: 0.27, scale: 0.044, speed: [-0.009, 0.01], glow: 0.56 },
      { y: -8.0, size: 64, opacity: 0.32, scale: 0.036, speed: [0.007, -0.008], glow: 0.82 },
    ]
    for (let idx = 0; idx < layers.length; idx++) {
      const l = layers[idx]!
      const geo = new THREE.PlaneGeometry(l.size, l.size)
      geo.rotateX(-Math.PI / 2)
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          ...shared,
          uOpacity: { value: l.opacity },
          uScale: { value: l.scale },
          uSpeed: { value: new THREE.Vector2(l.speed[0], l.speed[1]) },
          uGlow: { value: l.glow },
          uSeed: { value: idx * 3.17 + 1.3 },
          uIntensity: this.intensity,
          uLayerY: { value: l.y },
        },
        vertexShader: /* glsl */ `varying vec3 vW; varying float vCamFade;
          uniform float uLayerY;
          void main() {
            vec4 w = modelMatrix * vec4(position, 1.0);
            vW = w.xyz;
            // Fade softly as the camera dives near or through this mist sheet (zero sudden jump)
            vCamFade = smoothstep(1.4, 4.6, abs(cameraPosition.y - uLayerY));
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: /* glsl */ `uniform sampler2D uNoise; uniform float uTime, uFire, uOpacity, uScale, uGlow, uSeed, uIntensity;
          uniform vec2 uSpeed; varying vec3 vW; varying float vCamFade;
          ${COLD}
          void main() {
            float rad = length(vW.xz);
            float radial = smoothstep(26.0, 9.5, rad);
            vec2 p = vW.xz * uScale + uSeed;
            vec2 warp = (texture2D(uNoise, p * 0.58 + uTime * uSpeed * 0.7).rg - 0.5) * 0.48;
            float n1 = texture2D(uNoise, p + warp + uTime * uSpeed).r;
            float n2 = texture2D(uNoise, p * 2.25 - warp * 0.75 - uTime * uSpeed * 1.35 + 0.37).g;
            // Crisp wispy tendrils with dark clear pockets so the basalt columns stay sculpted and legible
            float wisp = smoothstep(0.44, 0.88, n1 * 0.58 + n2 * 0.42);
            float ringBoost = 0.76 + 0.42 * smoothstep(3.4, 8.8, rad);
            float a = wisp * radial * ringBoost * uOpacity * uIntensity * vCamFade;
            if (a < 0.004) discard;
            vec3 smokeCol = vec3(0.088, 0.074, 0.074) * (0.6 + 0.6 * n2);
            vec3 lavaUnder = tint(vec3(0.68, 0.18, 0.036)) * uGlow * (0.38 + 0.78 * n1) * min(uFire, 1.35);
            gl_FragColor = vec4(smokeCol + lavaUnder, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      })
      const m = new THREE.Mesh(geo, mat)
      m.position.y = l.y
      m.renderOrder = 3
      this.group.add(m)
    }
  }

  setStrength(k: number): void {
    this.intensity.value = k
    this.group.visible = k > 0.02
  }
}

/** Glowing motes hanging in the shaft. For an eye that falls past them they are drawn out into streaks: that is all the speed one sees. */
export class Rush {
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  readonly speed = { value: 0 }

  constructor(n = 240) {
    const g = new THREE.PlaneGeometry(2, 2)
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n * 4 }, () => Math.random()), 4))
    this.mesh = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { ...shared, uSpeed: this.speed },
      vertexShader: /* glsl */ `attribute vec4 seed; uniform float uSpeed; varying vec2 vQ; varying float vA;
        void main() {
          // a box of them goes with the camera, but each stands still in the world
          vec3 box = vec3(11.0, 15.0, 11.0);
          vec3 c = cameraPosition + (fract(seed.xyz - cameraPosition / box) - 0.5) * box;
          vec3 to = c - cameraPosition;
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), to));
          float half_ = 0.012 + abs(uSpeed) * 0.012;
          vec3 p = c + right * position.x * (0.006 + 0.012 * seed.w) + vec3(0.0, position.y * half_, 0.0);
          vQ = position.xy;
          float d = length(to.xz);
          vA = smoothstep(0.7, 1.6, d) * (1.0 - smoothstep(3.5, 5.5, d)) * (1.0 - smoothstep(5.5, 7.4, abs(to.y))) * smoothstep(3.0, 10.0, abs(uSpeed)) * (0.35 + 0.65 * seed.w);
          gl_Position = vA <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `varying vec2 vQ; varying float vA;
        ${COLD}
        void main() {
          float a = max(0.0, 1.0 - vQ.x * vQ.x) * pow(max(0.0, 1.0 - vQ.y * vQ.y), 1.5) * vA;
          gl_FragColor = vec4(tint(vec3(6.5, 2.3, 0.6)) * a, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }), n)
    this.mesh.frustumCulled = false
  }
}

/**
 * Lightweight volumetric light shafts: a subtle skylight beam descending from the cavern roof onto the altar plate,
 * plus warm rising magma haze columns around the basalt shore. Soft Fresnel falloff guarantees zero hard cone edges.
 */
export class Volumetrics {
  readonly group = new THREE.Group()
  private readonly intensity = { value: 1 }

  constructor() {
    const shaftMat = (color: THREE.Color, opacity: number, rising: boolean, center: THREE.Vector3, minDist: number) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.FrontSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          ...shared,
          uColor: { value: color },
          uOpacity: { value: opacity },
          uIntensity: this.intensity,
          uRising: { value: rising ? 1 : 0 },
          uCenter: { value: center },
          uMinDist: { value: minDist },
        },
        vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vN, vV; varying float vCamFade;
          uniform vec3 uCenter; uniform float uMinDist, uRising;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vN = normalize(normalMatrix * normal);
            vV = normalize(-mv.xyz);
            float distFade = smoothstep(uMinDist, uMinDist + 6.0, length(cameraPosition - uCenter));
            float diveFade = uRising > 0.5 ? 1.0 : smoothstep(7.0, 11.0, cameraPosition.y);
            vCamFade = distFade * diveFade * smoothstep(3.5, 10.0, -mv.z);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `uniform sampler2D uNoise; uniform float uTime, uFire, uOpacity, uIntensity, uRising;
          uniform vec3 uColor; varying vec2 vUv; varying vec3 vN, vV; varying float vCamFade;
          ${COLD}
          void main() {
            float fres = pow(max(0.0, abs(dot(normalize(vN), normalize(vV)))), 2.3);
            float vFade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.18, vUv.y);
            float dir = uRising > 0.5 ? -1.0 : 0.45;
            vec2 nuv = vec2(vUv.x * 2.2, vUv.y * 1.4 + uTime * 0.018 * dir);
            float n = texture2D(uNoise, nuv).r * 0.65 + texture2D(uNoise, nuv * 2.1 - uTime * 0.011).g * 0.35;
            float fireScale = uRising > 0.5 ? min(uFire, 1.35) : mix(0.6, 1.0, min(uFire, 1.0));
            float a = fres * vFade * vCamFade * (0.45 + 0.55 * n) * uOpacity * uIntensity * fireScale;
            vec3 col = uRising > 0.5 ? tint(uColor) : uColor;
            gl_FragColor = vec4(col * a, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      })

    // 1. Subtle cavern skylight beam angled along the key light (-14, 13, -8) -> board center
    const skyPos = new THREE.Vector3(-5.8, 5.4, -3.3)
    const skyGeo = new THREE.CylinderGeometry(2.6, 6.2, 20, 28, 1, true)
    const skyBeam = new THREE.Mesh(skyGeo, shaftMat(new THREE.Color(0.55, 0.58, 0.72), 0.032, false, skyPos, 7.5))
    skyBeam.position.copy(skyPos)
    skyBeam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(-14, 13, -8).normalize())
    skyBeam.renderOrder = 4
    this.group.add(skyBeam)

    // 2. Six warm volcanic haze pillars rising gently from the lava lake around the crater rim
    const pillarGeo = new THREE.CylinderGeometry(4.4, 2.5, 15, 22, 1, true)
    const spots: readonly [number, number, number, number][] = [
      [-8.4, -4.4, 6.8, 0.1],
      [8.6, -4.6, -6.4, 0.095],
      [-12.5, -4.5, 9.5, 0.11],
      [13.0, -4.8, 8.2, 0.105],
      [10.8, -5.0, -11.2, 0.095],
      [-9.5, -4.8, -12.6, 0.095],
    ]
    for (const [x, y, z, op] of spots) {
      const pos = new THREE.Vector3(x, y, z)
      const m = new THREE.Mesh(pillarGeo, shaftMat(new THREE.Color(1.0, 0.34, 0.07), op, true, pos, 6.0))
      m.position.copy(pos)
      m.rotation.y = x * 0.37 + z * 0.19
      m.renderOrder = 4
      this.group.add(m)
    }
  }

  setStrength(k: number): void {
    this.intensity.value = k
    this.group.visible = k > 0.02
  }
}
