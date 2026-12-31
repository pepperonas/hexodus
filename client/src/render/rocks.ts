import * as THREE from 'three'
import { edgeAt, LAVA_Y } from './coords.ts'
import { COLD, shared } from './glsl.ts'
import { AFTER_COLUMNS, at, Ground, LAKE, N, Rng, SEED, SHORE, type GroundData } from './ground.ts'
import { LAKE_UV } from './lava.ts'

/** The rock around the lake: the numbers of ground.ts as things Three.js can draw. */
export class Shore extends Ground {
  readonly r: () => number
  /** Distance from the rock over the lake, 0–4 units; empty until `fill`. */
  readonly shoreMap: THREE.DataTexture
  readonly columnGeometry = new THREE.BufferGeometry()
  constructor() {
    super(new Rng(SEED))
    this.rng.state = AFTER_COLUMNS
    this.r = this.rng.next
    const t = (this.shoreMap = new THREE.DataTexture(null, SHORE, SHORE, THREE.RedFormat))
    t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping
    t.minFilter = t.magFilter = THREE.LinearFilter
    t.unpackAlignment = 1
  }
  /** The numbers have arrived. */
  fill(d: GroundData): void {
    this.shoreMap.image.data = d.shore
    this.shoreMap.needsUpdate = true
    const c = d.columns
    const g = this.columnGeometry
    g.setAttribute('position', new THREE.BufferAttribute(c.pos, 3))
    g.setAttribute('normal', new THREE.BufferAttribute(c.nor, 3, true))
    g.setAttribute('along', new THREE.BufferAttribute(c.tan, 3, true))
    g.setAttribute('uv', new THREE.BufferAttribute(c.uv, 2))
    g.setAttribute('tone', new THREE.BufferAttribute(c.tone, 3, true))
    // it stands all around the camera: nothing to measure or to cull
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 80)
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
