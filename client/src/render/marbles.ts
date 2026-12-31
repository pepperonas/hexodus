import * as THREE from 'three'
import { BLACK, type Color } from '../../../shared/game/index.ts'
import { LAVA_Y, MARBLE_R } from './coords.ts'
import { COLD, HEAT, shared } from './glsl.ts'
import { LAKE_UV } from './lava.ts'

export const lakeReflection = { value: null as THREE.Texture | null }

export interface MarbleMat extends THREE.MeshPhysicalMaterial {
  glow: { value: number }
  /** How much melt clings to it, 0–1. */
  coat: { value: number }
}

/** Onyx: black stone with fire in fine cracks. Pearl: milky glass, lit from inside. The veins make the rolling visible. */
export function marbleMaterial(color: Color): MarbleMat {
  const black = color === BLACK
  const m = new THREE.MeshPhysicalMaterial(
    black
      ? { fog: false, color: 0x060507, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.025, reflectivity: 0.6, envMapIntensity: 1.35 }
      : { fog: false, color: 0xf1e7d6, roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.03, iridescence: 0.8, iridescenceIOR: 1.45, envMapIntensity: 0.8 },
  ) as MarbleMat
  m.glow = { value: 0 }
  m.coat = { value: 0 }
  m.customProgramCacheKey = () => (black ? 'onyx' : 'pearl')
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, { uLake: lakeReflection, uGlow: m.glow, uCoat: m.coat })
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vP;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvP = position / ${MARBLE_R.toFixed(3)};`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        uniform float uTime, uFire, uGlow, uCoat; uniform sampler2D uNoise, uLake;
        ${LAKE_UV} varying vec3 vP;
        ${HEAT}
        ${COLD}
        vec4 tri(vec3 p, float k) {
          vec3 w = pow(abs(normalize(p)), vec3(4.0)); w /= w.x + w.y + w.z;
          return texture2D(uNoise, p.yz * k) * w.x + texture2D(uNoise, p.zx * k + 0.37) * w.y + texture2D(uNoise, p.xy * k + 0.71) * w.z;
        }`)
      .replace('#include <color_fragment>', black
        ? /* glsl */ `#include <color_fragment>
          vec4 n = tri(vP, 0.17);
          diffuseColor.rgb *= mix(0.3, 1.8, n.b);`
        : /* glsl */ `#include <color_fragment>
          vec4 n = tri(vP, 0.13);
          float swirl = smoothstep(0.35, 0.65, tri(vP + n.rgb * 0.9, 0.16).g);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.4, 0.22), swirl * 0.55);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.98, 0.94, 0.88), smoothstep(0.55, 0.8, n.a) * 0.5);
          // fine honey veins, as in alabaster
          float vein = 1.0 - smoothstep(0.0, 0.06, abs(n.r - 0.5 + (n.b - 0.5) * 0.45));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.3, 0.14), vein * vein * 0.6);`)
      .replace('#include <emissivemap_fragment>', black
        ? /* glsl */ `#include <emissivemap_fragment>
          {
            float c = 1.0 - smoothstep(0.004, 0.032, abs(n.r - 0.5 + (n.g - 0.5) * 0.4));
            float hot = smoothstep(0.42, 0.72, tri(vP + uTime * 0.012, 0.09).a);
            float f = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
            totalEmissiveRadiance += tint(heat(0.5 * hot + 0.1) * c * uFire) * 0.8;
            totalEmissiveRadiance += (heat(0.62) * c + vec3(1.0, 0.34, 0.06) * f * 1.5) * uGlow;
          }`
        : /* glsl */ `#include <emissivemap_fragment>
          {
            float nv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
            totalEmissiveRadiance += diffuseColor.rgb * vec3(0.09, 0.062, 0.042) * (0.35 + 0.65 * nv);
            totalEmissiveRadiance += (vec3(1.0, 0.62, 0.3) * pow(1.0 - nv, 2.5) * 1.5 + diffuseColor.rgb * 0.18) * uGlow;
          }`)
  }
  const inner = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => {
    inner.call(m, s, r)
    // melt runs down it and sets in patches
    s.fragmentShader = s.fragmentShader.replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
      // Intersect the reflected view ray with the lake in world space.
      vec3 worldP = cameraPosition - transpose(mat3(viewMatrix)) * vViewPosition;
      if (worldP.y < -1.0) {
        vec3 ray = transpose(mat3(viewMatrix)) * reflect(-normalize(vViewPosition), normal);
        float height = max(0.0, worldP.y - (${LAVA_Y.toFixed(1)}));
        vec2 point = worldP.xz + ray.xz * height / max(0.035, -ray.y);
        vec2 lake = lakeUv(point);
        float visible = smoothstep(0.02, 0.23, -ray.y) * (1.0 - smoothstep(0.4, 0.5, max(abs(lake.x - 0.5), abs(lake.y - 0.5))));
        float temperature = textureLod(uLake, lake, 0.45 + height * 0.13).r;
        float grazing = 1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
        totalEmissiveRadiance += tint(heat(0.26 + 0.71 * temperature)) * visible * (0.43 + grazing * grazing) * smoothstep(1.0, 5.0, -worldP.y);
      }
      if (uCoat > 0.0) {
        vec4 a = tri(vP, 0.21), b = tri(vP + a.rgb * 0.4, 0.55);
        float thick = a.r * 0.6 + b.g * 0.4 + uCoat * 0.75 - 0.72;
        float film = smoothstep(0.0, 0.05, thick);
        float crust = smoothstep(0.42, 0.56, b.r + (1.0 - uCoat) * 0.25) ;
        vec3 melt = tint(heat(0.8 - crust * 0.42 + thick * 0.2)) + vec3(0.03, 0.026, 0.024) * crust;
        reflectedLight.directDiffuse *= 1.0 - film; reflectedLight.indirectDiffuse *= 1.0 - film;
        reflectedLight.directSpecular *= 1.0 - film * 0.8; reflectedLight.indirectSpecular *= 1.0 - film;
        totalEmissiveRadiance = mix(totalEmissiveRadiance, melt, film);
      }`)
  }
  return m
}

let geo: THREE.SphereGeometry | null = null
export const marbleGeometry = (): THREE.SphereGeometry => (geo ??= new THREE.SphereGeometry(MARBLE_R, 48, 32))

/** The see-through marbles that show where a move would lead. */
export function ghostMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color(1, 0.6, 0.25) }, uAlpha: { value: 0 } },
    vertexShader: `varying vec3 vN, vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uAlpha; varying vec3 vN, vV;
      void main() { float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.8); gl_FragColor = vec4(uColor * (0.35 + f * 1.7), (0.1 + f * 0.8) * uAlpha); }`,
  })
}
