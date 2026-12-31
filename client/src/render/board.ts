import * as THREE from 'three'
import { CELLS } from '../../../shared/game/index.ts'
import { APOTHEM, BOWL_EDGE, BOWL_R, edgeAt, MARBLE_R, X, Z } from './coords.ts'
import { COLD, HEAT, noiseTexture, shared } from './glsl.ts'

export const MAX_MARBLES = 28

const bowlTop = Math.sqrt(BOWL_R ** 2 - BOWL_EDGE ** 2)
const bowlY = (d: number): number => (d >= BOWL_EDGE ? 0 : bowlTop - Math.sqrt(BOWL_R ** 2 - d * d))

const HEX = /* glsl */ `
uniform float uTime, uFire;
uniform sampler2D uNoise;
uniform vec4 uCellFx[${CELLS}];
uniform vec4 uMarble[${MAX_MARBLES}];
uniform vec4 uWave[4];
uniform float uBoardAo;
varying vec3 vP;
varying float vFlat;
vec2 hexAxial(vec2 p) {
  float r = p.y / 0.8660254;
  float q = p.x - r * 0.5;
  float s = -q - r;
  vec3 f = vec3(q, r, s), k = floor(f + 0.5), d = abs(k - f);
  if (d.x > d.y && d.x > d.z) k.x = -k.y - k.z; else if (d.y > d.z) k.y = -k.x - k.z;
  return k.xy;
}
vec2 hexCentre(vec2 a) { return vec2(a.x + a.y * 0.5, a.y * 0.8660254); }
float hexRing(vec2 a) { return max(max(abs(a.x), abs(a.y)), abs(a.x + a.y)); }
float hexEdge(vec2 l) { return 0.5 - max(abs(l.x), max(abs(l.x * 0.5 + l.y * 0.8660254), abs(l.x * 0.5 - l.y * 0.8660254))); }
int hexIndex(vec2 a) {
  int r = int(a.y), q = int(a.x), n = 0;
  for (int i = -4; i < r; i++) n += 9 - (i < 0 ? -i : i);
  return n + q + 4 + (r < 0 ? r : 0);
}
${HEAT}
${COLD}
`

export interface Board {
  group: THREE.Group
  /** rgb colour and strength per cell. */
  fx: THREE.Vector4[]
  marbles: THREE.Vector4[]
  /** Sends a wave of heat through the seams from a point on the plate. */
  pulse(x: number, z: number, strength: number): void
}

export function makeBoard(): Board {
  shared.uNoise.value = noiseTexture()
  const group = new THREE.Group()
  const fx = Array.from({ length: CELLS }, () => new THREE.Vector4())
  const marbles = Array.from({ length: MAX_MARBLES }, () => new THREE.Vector4(0, -99, 0, 0))
  const waves = Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -99, 0))
  const uniforms = { ...shared, uCellFx: { value: fx }, uMarble: { value: marbles }, uWave: { value: waves }, uBoardAo: { value: 1 } }

  // the plate: a flat hexagon with softened corners, its cells left out …
  const RAYS = 384
  const pos: number[] = []
  const flat: number[] = []
  const idx: number[] = []
  for (let i = 0; i < 2; i++) for (let k = 0; k < RAYS; k++) {
    const th = (k / RAYS) * Math.PI * 2
    const d = i * edgeAt(th)
    pos.push(Math.cos(th) * d, 0, Math.sin(th) * d)
    flat.push(1)
  }
  for (let k = 0; k < RAYS; k++) idx.push(k, RAYS + ((k + 1) % RAYS), RAYS + k)
  // … and a patch per cell whose rings follow the bowl exactly, so that its edge is a true circle
  const SEG = 60
  const radii = [BOWL_EDGE, 0.375, 0.35, 0.3, 0.24, 0.17, 0.09, 0]
  for (let c = 0; c < CELLS; c++) {
    const base = pos.length / 3
    for (let i = -1; i < radii.length; i++) for (let k = 0; k < SEG; k++) {
      const th = (k / SEG) * Math.PI * 2
      const near = ((((th % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3)) + Math.PI / 6) % (Math.PI / 3) - Math.PI / 6
      const d = i < 0 ? 0.5 / Math.cos(near) : radii[i]!
      pos.push(X[c]! + Math.cos(th) * d, i < 0 ? 0 : bowlY(d), Z[c]! + Math.sin(th) * d)
      flat.push(0)
    }
    for (let i = 0; i < radii.length; i++) for (let k = 0; k < SEG; k++) {
      const a = base + i * SEG + k
      const b = base + i * SEG + ((k + 1) % SEG)
      idx.push(a, a + SEG, b, b, a + SEG, b + SEG)
    }
  }
  const top = new THREE.BufferGeometry()
  top.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  top.setAttribute('flatPart', new THREE.Float32BufferAttribute(flat, 1))
  top.setIndex(idx)
  top.computeVertexNormals()

  const stone = new THREE.MeshPhysicalMaterial({ fog: false, color: 0x0c0b0f, roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.07, reflectivity: 0.55, envMapIntensity: 1 })
  stone.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float flatPart; varying float vFlat; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vFlat = flatPart;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEX}\nfloat gVein; float gBowl; float gAo; vec4 gFx; vec2 gLocal; float gInside;`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec2 ax = hexAxial(vP.xz);
        gInside = hexRing(ax) <= 4.0 ? 1.0 : 0.0;
        gLocal = vP.xz - hexCentre(ax);
        float bd = length(gLocal);
        float aa = fwidth(vP.x) + fwidth(vP.z);
        gBowl = gInside * (1.0 - smoothstep(${BOWL_EDGE.toFixed(3)} - aa, ${BOWL_EDGE.toFixed(3)} + aa, bd));
        float edge = hexEdge(gLocal);
        if (vFlat > 0.5 && gInside > 0.5 && edge > 0.004) discard;
        if (gInside < 0.5) {
          // just outside: the seam's other half belongs to the neighbouring cell
          edge = 1.0;
          for (int k = 0; k < 6; k++) {
            float a = float(k) * 1.0471976;
            vec2 dir = vec2(cos(a), sin(a));
            if (hexRing(hexAxial(hexCentre(ax) + dir)) <= 4.0) edge = min(edge, 0.5 - dot(gLocal, dir));
          }
        }
        gVein = (1.0 - smoothstep(0.007, 0.02 + aa * 0.5, edge));
        gFx = gInside > 0.5 ? uCellFx[hexIndex(ax)] : vec4(0.0);
        // flow banding of volcanic glass
        vec4 nz = texture2D(uNoise, vP.xz * 0.11);
        float band = texture2D(uNoise, vec2(vP.x * 0.05 + nz.r * 0.35, vP.z * 0.42 + nz.g * 0.5)).b;
        diffuseColor.rgb *= mix(0.55, 1.9, band);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55 + vec3(0.0022, 0.0016, 0.0014), gBowl);
        // what the marbles take of the sky above this point, one by one
        gAo = 1.0;
        for (int i = 0; i < ${MAX_MARBLES}; i++) {
          vec3 to = uMarble[i].xyz - vP;
          float d2 = dot(to, to);
          if (d2 > 3.2) continue;
          float up = clamp(to.y / sqrt(d2) * 0.75 + 0.25, 0.0, 1.0);
          gAo *= 1.0 - clamp(up * ${(MARBLE_R * MARBLE_R).toFixed(4)} / d2, 0.0, 1.0) * 0.94 * uMarble[i].w;
        }
        gAo = mix(1.0, gAo, uBoardAo);
        // a bowl shades itself, most at its bottom
        gAo *= mix(1.0, mix(0.22, 0.9, pow(bd / 0.385, 3.0)), gBowl);`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor * mix(0.75, 1.5, nz.a), 0.4, gBowl);`)
      .replace('#include <normal_fragment_begin>', /* glsl */ `#include <normal_fragment_begin>
        {
          vec3 wn = vec3(0.0, 1.0, 0.0);
          float r = length(gLocal);
          if (gBowl > 0.0) {
            vec3 bn = normalize(vec3(-gLocal.x, sqrt(max(0.0, ${(BOWL_R * BOWL_R).toFixed(4)} - r * r)), -gLocal.y));
            wn = normalize(mix(wn, bn, gBowl));
          } else if (gInside > 0.5) {
            // a small chamfer round every bowl and along the seams catches the light
            float ch = 1.0 - smoothstep(0.0, 0.035, r - ${BOWL_EDGE.toFixed(3)});
            wn.xz -= gLocal / max(r, 1e-3) * ch * 0.55;
            float e = hexEdge(gLocal);
            float sc = 1.0 - smoothstep(0.02, 0.055, e);
            wn.xz += normalize(gLocal + 1e-4) * sc * 0.5;
          }
          wn.xz += (texture2D(uNoise, vP.xz * 0.23).rg - 0.5) * 0.02;
          normal = normalize((viewMatrix * vec4(normalize(wn), 0.0)).xyz);
          nonPerturbedNormal = normal;
        }`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        {
          vec2 p = vP.xz;
          float n1 = texture2D(uNoise, p * 0.075 + vec2(uTime * 0.006, -uTime * 0.004)).r;
          float n2 = texture2D(uNoise, p * 0.19 - vec2(uTime * 0.013, uTime * 0.009)).g;
          float h = smoothstep(0.32, 0.86, n1 * 0.62 + n2 * 0.5) * 0.85 + 0.13;
          for (int i = 0; i < 4; i++) {
            float age = uTime - uWave[i].z;
            float d = length(p - uWave[i].xy);
            float w = exp(-pow((d - age * 5.5) * 1.3, 2.0)) * exp(-age * 1.5) * uWave[i].w * step(0.0, age);
            h += w + exp(-d * 1.4 - age * 1.8) * uWave[i].w * 0.7 * step(0.0, age);
          }
          float fxGlow = gFx.a;
          h = (h * 0.62 + fxGlow * 0.08) * uFire;
          vec3 em = heat(h) * gVein;
          // light spilling from the seams over the polished stone
          float spill = gInside * exp(-max(0.0, hexEdge(gLocal)) * 13.0) * (1.0 - gBowl);
          em += heat(h * 0.8) * spill * 0.035;
          em = tint(em);
          // marks of the game: a ring round the bowl and a soft fill
          float r = length(gLocal);
          float ring = exp(-pow((r - ${(BOWL_EDGE + 0.035).toFixed(3)}) * 30.0, 2.0));
          em += gFx.rgb * gFx.a * (ring * 2.4 + gBowl * 0.16 * (1.0 - r * 1.4));
          // a molten inlay along the plate's edge
          float th = atan(p.y, p.x);
          float s = 0.0;
          for (int k = 0; k < 3; k++) s = max(s, abs(dot(p, vec2(cos(0.5235988 + float(k) * 1.0471976), sin(0.5235988 + float(k) * 1.0471976)))));
          float line = 1.0 - smoothstep(0.008, 0.02 + fwidth(s), abs(s - ${(APOTHEM - 0.11).toFixed(3)}));
          em += tint(heat(0.36 + 0.3 * h)) * line * 0.6 * uFire * smoothstep(5.2, 4.7, length(p));
          totalEmissiveRadiance += em * mix(1.0, gAo, 0.35);
        }`)
      .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= gAo;
        reflectedLight.indirectSpecular *= gAo * gAo;
        reflectedLight.directDiffuse *= mix(1.0, gAo, 0.6);
        reflectedLight.directSpecular *= mix(1.0, 0.3, gBowl);
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= gAo * gAo * mix(1.0, 0.75, gBowl);
          clearcoatSpecularDirect *= mix(1.0, 0.4, gBowl);
        #endif`)
  }
  const plate = new THREE.Mesh(top, stone)
  plate.receiveShadow = true
  group.add(plate)

  // the polished edge: a rounded bevel, then a short vertical face
  const profile: [number, number][] = [[0, 0], [0.035, -0.008], [0.07, -0.035], [0.095, -0.08], [0.105, -0.14], [0.105, -0.5], [0.06, -0.58], [-0.1, -0.62]]
  const sp: number[] = []
  const si: number[] = []
  profile.forEach(([o, y]) => {
    for (let k = 0; k < RAYS; k++) {
      const th = (k / RAYS) * Math.PI * 2
      const d = edgeAt(th) + o
      sp.push(Math.cos(th) * d, y, Math.sin(th) * d)
    }
  })
  for (let i = 0; i < profile.length - 1; i++) for (let k = 0; k < RAYS; k++) {
    const a = i * RAYS + k
    const b = i * RAYS + ((k + 1) % RAYS)
    si.push(a, b, a + RAYS, b, b + RAYS, a + RAYS)
  }
  const side = new THREE.BufferGeometry()
  side.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3))
  side.setIndex(si)
  side.computeVertexNormals()
  const sideMesh = new THREE.Mesh(side, new THREE.MeshPhysicalMaterial({ fog: false, color: 0x0a090c, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05 }))
  group.add(sideMesh)

  group.add(makeShard())

  let nextWave = 0
  return {
    group,
    fx,
    marbles,
    pulse(x, z, strength) {
      waves[nextWave]!.set(x, z, shared.uTime.value, strength)
      nextWave = (nextWave + 1) % 4
    },
  }
}

/** The raw rock under the plate: a broken shard, faceted, with fire in its cracks. */
function makeShard(): THREE.Mesh {
  let s = 77
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff)
  const RAYS = 42
  const levels = [0, -0.5, -1.2, -2.1, -3.2, -4.4, -5.6]
  const widths = [0.985, 0.95, 0.83, 0.64, 0.42, 0.2, 0.03]
  const pts = levels.map((y, i) => Array.from({ length: RAYS }, (_, k) => {
    const th = (k / RAYS) * Math.PI * 2
    const rough = i === 0 ? 0 : 0.2 * Math.min(1, i / 2)
    const d = edgeAt(th) * widths[i]! * (1 + (rnd() - 0.5) * rough * 2)
    return new THREE.Vector3(Math.cos(th) * d, -0.56 + y + (i === 0 ? 0 : (rnd() - 0.5) * 0.55), Math.sin(th) * d)
  }))
  const p: number[] = []
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => p.push(...a.toArray(), ...b.toArray(), ...c.toArray())
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < RAYS; k++) {
    const k2 = (k + 1) % RAYS
    const [a, b, c, d] = [pts[i]![k]!, pts[i]![k2]!, pts[i + 1]![k]!, pts[i + 1]![k2]!]
    if ((i + k) % 2) {
      tri(a, b, c)
      tri(b, d, c)
    } else {
      tri(a, b, d)
      tri(a, d, c)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
  g.computeVertexNormals()
  const m = new THREE.MeshStandardMaterial({ color: 0x17120f, roughness: 0.62, metalness: 0.05, flatShading: true })
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime, uFire; uniform sampler2D uNoise; varying vec3 vP;\n${HEAT}\n${COLD}`)
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
        float a = atan(vP.z, vP.x);
        vec4 n = texture2D(uNoise, vec2(a * 0.35, vP.y * 0.14));
        float crack = 1.0 - smoothstep(0.0, 0.045, abs(n.r - 0.5 + (n.b - 0.5) * 0.35));
        float hot = smoothstep(0.35, 0.8, texture2D(uNoise, vec2(a * 0.16, vP.y * 0.08 - uTime * 0.012)).g);
        totalEmissiveRadiance += tint(heat(0.72 * hot + 0.15) * crack * uFire);
        // the glow of the lava below
        totalEmissiveRadiance += tint(vec3(0.5, 0.12, 0.02)) * smoothstep(-0.6, -5.5, vP.y) * 0.16 * uFire;`)
  }
  return new THREE.Mesh(g, m)
}
