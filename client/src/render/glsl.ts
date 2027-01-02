import * as THREE from 'three'
import { NOISE } from './ground.ts'

/** The tiling noise everything draws from, one independent noise per channel; its numbers come later (ground.ts). */
export function noiseTexture(): THREE.DataTexture {
  const tex = new THREE.DataTexture(null, NOISE, NOISE, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  return tex
}

const flat = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
flat.needsUpdate = true
/** Photographed rock (CC0, Poly Haven): r, g the normal, b brightness (basalt) or cracks (crust). Flat grey until loaded. */
export function photoTexture(packed: Promise<Blob>, target: { value: THREE.Texture | null }): Promise<void> {
  target.value = flat
  // unpacked beside the main thread where the browser can; an old one takes the long way
  const load = packed.then((blob) => createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).then((b) => {
    const t: THREE.Texture = new THREE.Texture(b)
    t.flipY = false
    t.needsUpdate = true
    return t
  }).catch(async () => {
    const img = new Image()
    img.src = await new Promise<string>((ok) => {
      const f = new FileReader()
      f.onload = () => ok(f.result as string)
      f.readAsDataURL(blob)
    })
    await img.decode()
    const t: THREE.Texture = new THREE.Texture(img)
    t.needsUpdate = true
    return t
  }))
  return load.then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 8
    target.value = t
  }, () => {})
}

/** Glow of hot rock: 0 cold, about 0.5 orange, 1 and more yellow-white. Linear HDR. */
export const HEAT = /* glsl */ `
vec3 heat(float t) {
  t = max(t, 0.0);
  return vec3(2.6, 0.42, 0.045) * t * t + vec3(2.2, 1.15, 0.28) * pow(t, 5.0);
}
`
/** Shared by everything that burns, so that the whole scene breathes together. */
export const shared = {
  uCinema: { value: 0 },
  uTime: { value: 0 },
  /** 1 = normal; higher after a capture, near 0 when the fire goes out (defeat). */
  uFire: { value: 1 },
  /** 0 = ember orange, 1 = cold blue. */
  uCold: { value: 0 },
  /** A marble floating in the melt: x, z, and how firmly the melt clings to it (0–1). */
  uFloat: { value: new THREE.Vector3() },
  /** The last blow of a marble on the lake: x, z, its age in seconds, strength (0 = none). */
  uShock: { value: new THREE.Vector4() },
  uNoise: { value: null as THREE.Texture | null },
}
export const COLD = /* glsl */ `
uniform float uCold;
vec3 tint(vec3 c) { float l = dot(c, vec3(0.5, 0.4, 0.1)); return mix(c, l * vec3(0.25, 0.55, 1.1), uCold); }
`
