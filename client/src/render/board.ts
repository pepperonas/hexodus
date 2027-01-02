import * as THREE from 'three'
import { CELLS } from '../../../shared/game/index.ts'
import { APOTHEM, BOWL_EDGE, BOWL_R, edgeAt, MARBLE_R, X, Z } from './coords.ts'
import { COLD, HEAT, noiseTexture, shared } from './glsl.ts'

export const MAX_MARBLES = 28
const MAX_TRACKS = 8

const bowlTop = Math.sqrt(BOWL_R ** 2 - BOWL_EDGE ** 2)
const bowlY = (d: number): number => (d >= BOWL_EDGE ? 0 : bowlTop - Math.sqrt(BOWL_R ** 2 - d * d))

const HEX = /* glsl */ `
uniform float uTime, uFire;
uniform sampler2D uNoise;
uniform vec4 uCellFx[${CELLS}];
uniform vec4 uMarble[${MAX_MARBLES}];
uniform vec4 uWave[4];
uniform vec4 uTrack[${MAX_TRACKS}];
uniform vec2 uTrackMeta[${MAX_TRACKS}];
uniform float uBoardAo, uCinema;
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
  /** Leaves a temporary cooling roll/friction trail on the basalt plate between two points. */
  track(x0: number, z0: number, x1: number, z1: number, strength: number): void
}

export function makeBoard(): Board {
  shared.uNoise.value = noiseTexture()
  const group = new THREE.Group()
  const fx = Array.from({ length: CELLS }, () => new THREE.Vector4())
  const marbles = Array.from({ length: MAX_MARBLES }, () => new THREE.Vector4(0, -99, 0, 0))
  const waves = Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, -99, 0))
  const tracks = Array.from({ length: MAX_TRACKS }, () => new THREE.Vector4(0, 0, 0, 0))
  const trackMeta = Array.from({ length: MAX_TRACKS }, () => new THREE.Vector2(-99, 0))
  const uniforms = { ...shared, uCellFx: { value: fx }, uMarble: { value: marbles }, uWave: { value: waves }, uTrack: { value: tracks }, uTrackMeta: { value: trackMeta }, uBoardAo: { value: 1 } }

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
  // one patch is worked out, normals included; the others are copies of it
  const cell = new THREE.BufferGeometry()
  {
    const pos: number[] = []
    const idx: number[] = []
    for (let i = -1; i < radii.length; i++) for (let k = 0; k < SEG; k++) {
      const th = (k / SEG) * Math.PI * 2
      const near = ((((th % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3)) + Math.PI / 6) % (Math.PI / 3) - Math.PI / 6
      const d = i < 0 ? 0.5 / Math.cos(near) : radii[i]!
      pos.push(Math.cos(th) * d, i < 0 ? 0 : bowlY(d), Math.sin(th) * d)
    }
    for (let i = 0; i < radii.length; i++) for (let k = 0; k < SEG; k++) {
      const a = i * SEG + k
      const b = i * SEG + ((k + 1) % SEG)
      idx.push(a, a + SEG, b, b, a + SEG, b + SEG)
    }
    cell.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    cell.setIndex(idx)
    cell.computeVertexNormals()
  }
  const cp = cell.attributes.position!.array
  const cn = cell.attributes.normal!.array
  const ci = cell.index!.array
  const first = pos.length / 3
  const per = cp.length / 3
  const total = first + CELLS * per
  const P = new Float32Array(total * 3)
  const Nm = new Float32Array(total * 3)
  const F = new Float32Array(total)
  const I = new Uint32Array(idx.length + CELLS * ci.length)
  P.set(pos)
  F.set(flat)
  I.set(idx)
  for (let i = 0; i < first; i++) Nm[i * 3 + 1] = 1
  for (let c = 0; c < CELLS; c++) {
    const base = first + c * per
    for (let i = 0; i < per; i++) {
      const o = (base + i) * 3
      P[o] = cp[i * 3]! + X[c]!
      P[o + 1] = cp[i * 3 + 1]!
      P[o + 2] = cp[i * 3 + 2]! + Z[c]!
    }
    Nm.set(cn, base * 3)
    const io = idx.length + c * ci.length
    for (let i = 0; i < ci.length; i++) I[io + i] = ci[i]! + base
  }
  const top = new THREE.BufferGeometry()
  top.setAttribute('position', new THREE.BufferAttribute(P, 3))
  top.setAttribute('normal', new THREE.BufferAttribute(Nm, 3))
  top.setAttribute('flatPart', new THREE.BufferAttribute(F, 1))
  top.setIndex(new THREE.BufferAttribute(I, 1))

  const stone = new THREE.MeshPhysicalMaterial({ fog: false, color: 0x0c0b0f, roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.07, reflectivity: 0.55, envMapIntensity: 1 })
  stone.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms)
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float flatPart; varying float vFlat; varying vec3 vP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvP = position; vFlat = flatPart;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEX}\nfloat gVein; float gBowl; float gAo; float gTrack; vec2 gTrackN; vec4 gFx; vec2 gLocal; float gInside;`)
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
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.108, 0.104) * (0.75 + 0.5 * nz.b), gBowl);
        // what the marbles take of the sky above this point, one by one
        gAo = 1.0;
        for (int i = 0; i < ${MAX_MARBLES}; i++) {
          vec3 to = uMarble[i].xyz - vP;
          float d2 = dot(to, to);
          if (d2 > 3.2) continue;
          if (uCinema > 0.5) {
            float gap = max(0.0, sqrt(d2) - ${MARBLE_R.toFixed(3)});
            gAo *= 1.0 - 0.34 * exp(-gap * 16.0) * uMarble[i].w * step(0.0, to.y);
          }
          float up = clamp(to.y / sqrt(d2) * 0.75 + 0.25, 0.0, 1.0);
          gAo *= 1.0 - clamp(up * ${(MARBLE_R * MARBLE_R).toFixed(4)} / d2, 0.0, 1.0) * 0.94 * uMarble[i].w;
        }
        gAo = mix(1.0, gAo, uBoardAo);
        // a bowl shades itself, most at its bottom
        gAo *= mix(1.0, mix(0.5, 1.0, pow(max(0.0, bd / 0.385), 2.0)), gBowl);
        // temporary roll & push friction tracks on the basalt surface ("tire tracks")
        gTrack = 0.0;
        gTrackN = vec2(0.0);
        for (int i = 0; i < ${MAX_TRACKS}; i++) {
          float age = uTime - uTrackMeta[i].x;
          float str = uTrackMeta[i].y;
          if (str <= 0.0 || age < 0.0 || age > 8.5) continue;
          vec2 a = uTrack[i].xy;
          vec2 b = uTrack[i].zw;
          vec2 ab = b - a;
          float len2 = max(1e-4, dot(ab, ab));
          float proj = clamp(dot(vP.xz - a, ab) / len2, 0.0, 1.0);
          vec2 diff = vP.xz - (a + ab * proj);
          float d2 = dot(diff, diff);
          if (d2 > 0.14) continue;
          float fade = exp(-age * 0.42) * str;
          float w = exp(-d2 / 0.014) * fade;
          gTrack = min(1.0, gTrack + w);
          gTrackN += diff * (w * 2.4);
        }`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `#include <roughnessmap_fragment>
        vec4 nzHi = texture2D(uNoise, vP.xz * 0.58);
        float rimPol = gInside * (1.0 - gBowl) * (1.0 - smoothstep(0.0, 0.06, length(gLocal) - ${BOWL_EDGE.toFixed(3)}));
        float bowlFine = 0.58 + 0.12 * nzHi.b;
        roughnessFactor = mix(roughnessFactor * mix(0.72, 1.48, nz.a * 0.65 + nzHi.r * 0.35), bowlFine, gBowl);
        roughnessFactor = mix(roughnessFactor, 0.17, rimPol * 0.55);
        if (uCinema > 0.5) roughnessFactor += (texture2D(uNoise, vP.xz * 1.42).b - 0.5) * 0.065;
        roughnessFactor *= 1.0 - gTrack * 0.38;`)
      .replace('#include <normal_fragment_begin>', /* glsl */ `#include <normal_fragment_begin>
        {
          vec3 wn = vec3(0.0, 1.0, 0.0);
          float r = length(gLocal);
          if (gBowl > 0.0) {
            vec3 bn = normalize(vec3(-gLocal.x, sqrt(max(0.0, ${(BOWL_R * BOWL_R).toFixed(4)} - r * r)), -gLocal.y));
            // faint turned-stone concentric micro-texture inside each bowl
            float lathe = sin(r * 92.0) * 0.012 * smoothstep(0.05, 0.34, r);
            bn.xz += gLocal / max(r, 1e-3) * lathe;
            wn = normalize(mix(wn, bn, gBowl));
          } else if (gInside > 0.5) {
            // a small chamfer round every bowl and along the seams catches the light
            float ch = 1.0 - smoothstep(0.0, 0.035, r - ${BOWL_EDGE.toFixed(3)});
            wn.xz -= gLocal / max(r, 1e-3) * ch * 0.55;
            float e = hexEdge(gLocal);
            float sc = 1.0 - smoothstep(0.02, 0.055, e);
            wn.xz += normalize(gLocal + 1e-4) * sc * 0.5;
          }
          vec2 fineN = (texture2D(uNoise, vP.xz * 0.23).rg - 0.5) * 0.024 + (texture2D(uNoise, vP.xz * 0.85).ba - 0.5) * 0.014;
          wn.xz += fineN + gTrackN * 0.14;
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
          // faint residual heat glow along fresh marble friction tracks
          em += tint(heat(0.28 + 0.38 * gTrack)) * gTrack * 0.16 * uFire * gInside;
          totalEmissiveRadiance += em * mix(1.0, gAo, 0.35);
        }`)
      // the mirror images of lamp and light panels would turn the plate grey as soon as somebody turns the board
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
        reflectedLight.directSpecular /= 1.0 + 14.0 * reflectedLight.directSpecular;
        clearcoatSpecularDirect /= 1.0 + 6.0 * clearcoatSpecularDirect;
        float plate = 1.0 - gBowl;
        reflectedLight.indirectSpecular /= 1.0 + plate * 24.0 * reflectedLight.indirectSpecular;
        clearcoatSpecularIndirect /= 1.0 + plate * 24.0 * clearcoatSpecularIndirect;`)
      .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
        reflectedLight.indirectDiffuse *= gAo;
        reflectedLight.indirectSpecular *= gAo * gAo;
        reflectedLight.directDiffuse *= mix(1.0, gAo, 0.6);
        reflectedLight.directSpecular *= mix(1.0, 0.3, gBowl);
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= gAo * gAo * mix(1.0, 0.12, gBowl);
          clearcoatSpecularDirect *= mix(1.0, 0.04, gBowl);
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

  let nextWave = 0
  let nextTrack = 0
  return {
    group,
    fx,
    marbles,
    pulse(x, z, strength) {
      waves[nextWave]!.set(x, z, shared.uTime.value, strength)
      nextWave = (nextWave + 1) % 4
    },
    track(x0, z0, x1, z1, strength) {
      tracks[nextTrack]!.set(x0, z0, x1, z1)
      trackMeta[nextTrack]!.set(shared.uTime.value, strength)
      nextTrack = (nextTrack + 1) % MAX_TRACKS
    },
  }
}
