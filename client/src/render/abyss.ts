import * as THREE from 'three'
import { LAVA_Y } from './coords.ts'
import { COLD, HEAT, shared } from './glsl.ts'

export interface Abyss {
  group: THREE.Group
  /** A marble hits the lava. */
  splash(x: number, z: number): void
  /** A shower of sparks from a point. */
  burst(at: THREE.Vector3, n: number, speed: number, up?: number): void
  update(dt: number): void
  setDensity(k: number): void
}

const rng = (s: number) => () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)

export function makeAbyss(): Abyss {
  const group = new THREE.Group()
  const rings = [new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0), new THREE.Vector4(0, 0, -99, 0)]
  let nextRing = 0

  // lava: slow plates of crust drifting apart, the melt shining through
  const lava = new THREE.Mesh(
    new THREE.CircleGeometry(95, 64).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { ...shared, uRing: { value: rings } },
      vertexShader: `varying vec3 vP; varying float vD; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `uniform float uTime, uFire; uniform sampler2D uNoise; uniform vec4 uRing[3]; varying vec3 vP; varying float vD;
        ${HEAT}
        ${COLD}
        void main() {
          vec2 p = vP.xz * 0.021;
          float t = uTime * 0.0042;
          vec2 w = texture2D(uNoise, p * 0.8 + vec2(t, -t * 0.7)).rg - 0.5;
          vec4 a = texture2D(uNoise, p * 1.3 + w * 0.42 + vec2(-t, t * 0.6));
          vec4 b = texture2D(uNoise, p * 4.1 + w * 0.9 - t * 1.5);
          float ridge = 1.0 - abs(a.b * 2.0 - 1.0 + (b.r - 0.5) * 0.45);
          float melt = smoothstep(0.62, 0.99, ridge);
          float pool = smoothstep(0.6, 0.85, a.g);
          float h = melt * melt * 0.62 + pool * melt * 0.3 + b.g * 0.1;
          for (int i = 0; i < 3; i++) {
            float age = uTime - uRing[i].z;
            float d = length(vP.xz - uRing[i].xy);
            h += step(0.0, age) * uRing[i].w * (exp(-pow((d - age * 6.0) * 0.8, 2.0) - age * 1.1) + exp(-d * 0.8 - age * 1.6) * 1.6);
          }
          vec3 c = vec3(0.012, 0.007, 0.006) * (0.4 + b.b) + tint(heat(h * 0.92 * mix(0.3, 1.0, min(uFire, 1.0)) + 0.1 * (uFire - 1.0))) * 0.8;
          float fog = 1.0 - exp(-pow(vD * 0.0175, 2.0));
          c = mix(c, tint(vec3(0.02, 0.0055, 0.0028)), fog);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  )
  lava.position.y = LAVA_Y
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
  sky.renderOrder = -1
  group.add(sky)

  // basalt columns: hexagonal like the board, low near it, a crater wall further out
  const r = rng(4711)
  const spots: { x: number; z: number; y: number; s: number }[] = []
  const step = 1.9
  for (let q = -34; q <= 34; q++) for (let k = -34; k <= 34; k++) {
    const x = (q + k / 2) * step
    const z = k * step * 0.866
    const d = Math.hypot(x, z)
    if (d < 13 || d > 52) continue
    const wall = THREE.MathUtils.smoothstep(d, 24, 46)
    const clump = Math.sin(x * 0.21 + 1.3) * Math.cos(z * 0.19 - 0.6) + Math.sin(x * 0.07 - z * 0.09) * 0.8
    if (r() > 0.36 + wall * 0.64 + clump * 0.28) continue
    const y = LAVA_Y + 0.6 + Math.max(0, clump) * 2.2 + r() * 2.4 + wall * (9 + clump * 4.5 + r() * 4)
    spots.push({ x, z, y, s: 0.94 + r() * 0.1 })
  }
  const H = 22
  const col = new THREE.CylinderGeometry(1.07, 1.07, H, 6, 1)
  const stone = new THREE.MeshStandardMaterial({ color: 0x110f10, roughness: 0.6, metalness: 0.08, flatShading: true })
  stone.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vNw;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz; vNw = normal;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime, uFire; uniform sampler2D uNoise; varying vec3 vW; varying vec3 vNw;\n${COLD}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat nn = texture2D(uNoise, vec2(vW.x * 0.13 + vW.z * 0.11, vW.y * 0.09)).r; diffuseColor.rgb *= 0.45 + nn * 1.2;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        float k = exp(-(vW.y - (${LAVA_Y.toFixed(1)})) * 0.34);
        float flick = 0.8 + 0.4 * texture2D(uNoise, vW.xz * 0.02 + uTime * 0.01).g;
        totalEmissiveRadiance += tint(vec3(0.5, 0.085, 0.014)) * k * (1.0 - abs(vNw.y) * 0.75) * (0.25 + nn) * flick * mix(0.35, 1.0, min(uFire, 1.0));`)
  }
  const cols = new THREE.InstancedMesh(col, stone, spots.length)
  const mtx = new THREE.Matrix4()
  spots.forEach((p, i) => cols.setMatrixAt(i, mtx.compose(new THREE.Vector3(p.x, p.y - H / 2, p.z), new THREE.Quaternion(), new THREE.Vector3(p.s, 1, p.s))))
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
    setDensity(k) {
      eg.setDrawRange(0, Math.round(N * k))
    },
  }
}
