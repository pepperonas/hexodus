import * as THREE from 'three'
import { BLACK, type Color } from '../../../shared/game/index.ts'
import { LAVA_Y, MARBLE_R } from './coords.ts'
import { COLD, HEAT, shared } from './glsl.ts'
import { LAKE_UV } from './lava.ts'

export const MAX_MARBLE_AO = 28
export const pearlSlots = { value: new Float32Array(MAX_MARBLE_AO) }
export const lakeReflection = { value: null as THREE.Texture | null }
/** Shared live marble positions `(x, y, z, visible)` for analytic marble-to-marble contact AO. */
export const marblePositions = {
  value: Array.from({ length: MAX_MARBLE_AO }, () => new THREE.Vector4(0, -99, 0, 0)),
}

export interface MarbleMat extends THREE.MeshPhysicalMaterial {
  glow: { value: number }
  /** How much melt clings to it, 0–1. */
  coat: { value: number }
}

/** Onyx: black volcanic glass with fire in fine cracks. Pearl: translucent alabaster with SSS. Veins make rolling visible. */
export function marbleMaterial(color: Color): MarbleMat {
  const black = color === BLACK
  const m = new THREE.MeshPhysicalMaterial(
    black
      ? { fog: false, color: 0x060507, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.025, reflectivity: 0.65, envMapIntensity: 1.35 }
      : { fog: false, color: 0xf1e7d6, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.03, iridescence: 0.8, iridescenceIOR: 1.45, envMapIntensity: 0.85 },
  ) as MarbleMat
  m.glow = { value: 0 }
  m.coat = { value: 0 }
  m.customProgramCacheKey = () => (black ? 'onyx-v2' : 'pearl-v2')
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, { uLake: lakeReflection, uMarble: marblePositions, uPearl: pearlSlots, uGlow: m.glow, uCoat: m.coat })
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vP; varying vec3 vW;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvP = position / ${MARBLE_R.toFixed(3)};`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        uniform float uTime, uFire, uGlow, uCoat, uCinema; uniform sampler2D uNoise, uLake;
        uniform vec4 uMarble[${MAX_MARBLE_AO}];
        uniform float uPearl[${MAX_MARBLE_AO}];
        ${LAKE_UV} varying vec3 vP; varying vec3 vW;
        float gVeinRough; float gThickness;
        ${HEAT}
        ${COLD}
        vec4 tri(vec3 p, float k) {
          vec3 w = pow(max(vec3(0.0), abs(normalize(p))), vec3(4.0)); w /= max(1e-4, w.x + w.y + w.z);
          return texture2D(uNoise, p.yz * k) * w.x + texture2D(uNoise, p.zx * k + 0.37) * w.y + texture2D(uNoise, p.xy * k + 0.71) * w.z;
        }`)
      .replace('#include <color_fragment>', black
        ? /* glsl */ `#include <color_fragment>
          vec4 n = tri(vP, 0.17);
          vec4 nHi = tri(vP, 0.52);
          float crack = 1.0 - smoothstep(0.004, 0.036, abs(n.r - 0.5 + (n.g - 0.5) * 0.4));
          gVeinRough = clamp(crack * 0.65 + nHi.a * 0.25, 0.0, 1.0);
          gThickness = 0.5 + 0.5 * crack;
          diffuseColor.rgb *= mix(0.32, 1.82, n.b);`
        : /* glsl */ `#include <color_fragment>
          vec4 n = tri(vP, 0.13);
          vec4 nHi = tri(vP, 0.48);
          float swirl = smoothstep(0.35, 0.65, tri(vP + n.rgb * 0.9, 0.16).g);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.4, 0.22), swirl * 0.55);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.98, 0.94, 0.88), smoothstep(0.55, 0.8, n.a) * 0.5);
          // fine honey veins, as in alabaster
          float vein = 1.0 - smoothstep(0.0, 0.06, abs(n.r - 0.5 + (n.b - 0.5) * 0.45));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.56, 0.3, 0.14), vein * vein * 0.6);
          gVeinRough = clamp(vein * 0.55 + swirl * 0.25 + nHi.g * 0.2, 0.0, 1.0);
          gThickness = clamp(1.0 - swirl * 0.42 - vein * 0.25, 0.25, 1.0);`)
      .replace('#include <roughnessmap_fragment>', black
        ? /* glsl */ `#include <roughnessmap_fragment>
          roughnessFactor = mix(0.08, 0.28, gVeinRough);`
        : /* glsl */ `#include <roughnessmap_fragment>
          roughnessFactor = mix(0.14, 0.34, gVeinRough);`)
      .replace('#include <emissivemap_fragment>', black
        ? /* glsl */ `#include <emissivemap_fragment>
          {
            vec3 wN = normalize(transpose(mat3(viewMatrix)) * normal);
            vec3 wV = normalize(cameraPosition - vW);
            float c = 1.0 - smoothstep(0.004, 0.032, abs(n.r - 0.5 + (n.g - 0.5) * 0.4));
            float hot = smoothstep(0.42, 0.72, tri(vP + uTime * 0.012, 0.09).a);
            float nv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
            float f = pow(max(0.0, 1.0 - nv), 3.0);
            // Subtle volcanic glass under-rim translucency from the lava lake below
            float under = smoothstep(0.25, -0.8, wN.y);
            float rimSss = pow(max(0.0, 1.0 - clamp(dot(wN, wV), 0.0, 1.0)), 2.6) * under;
            totalEmissiveRadiance += tint(heat(0.5 * hot + 0.1) * c * uFire) * 0.82;
            totalEmissiveRadiance += tint(vec3(0.18, 0.042, 0.008)) * rimSss * uFire * gThickness;
            totalEmissiveRadiance += (heat(0.62) * c + vec3(1.0, 0.34, 0.06) * f * 1.5) * uGlow;
          }`
        : /* glsl */ `#include <emissivemap_fragment>
          {
            vec3 wN = normalize(transpose(mat3(viewMatrix)) * normal);
            vec3 wV = normalize(cameraPosition - vW);
            float nv = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
            // Controlled directional alabaster SSS: warm inner glow without clipping above bloom threshold
            vec3 keyL = normalize(vec3(-14.0, 13.0, -8.0));
            vec3 hKey = normalize(keyL + wN * 0.48);
            float sssBack = pow(max(0.0, dot(wV, -hKey)), 3.2);
            float wrap = clamp((dot(wN, keyL) + 0.5) / 1.5, 0.0, 1.0);
            float under = smoothstep(0.35, -0.85, wN.y);
            vec3 sss = diffuseColor.rgb * vec3(0.055, 0.036, 0.022) * (0.35 + 0.65 * wrap);
            sss += vec3(0.095, 0.05, 0.02) * sssBack * gThickness;
            sss += tint(vec3(0.14, 0.044, 0.01)) * under * gThickness * uFire * (0.55 + 0.45 * (1.0 - nv));
            totalEmissiveRadiance += sss;
            totalEmissiveRadiance += (vec3(1.0, 0.62, 0.3) * pow(max(0.0, 1.0 - nv), 2.5) * 1.5 + diffuseColor.rgb * 0.18) * uGlow;
          }`)
      .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
        // Analytic marble-to-marble & bowl contact ambient occlusion (skips self via dot(wN, to) > 0)
        {
          vec3 wN = normalize(transpose(mat3(viewMatrix)) * normal);
          vec3 rayDir = reflect(normalize(vW - cameraPosition), wN);
          float closest = 10.0;
          vec3 bounce = vec3(0.0);
          float mAo = 1.0;
          for (int i = 0; i < ${MAX_MARBLE_AO}; i++) {
            if (uMarble[i].w < 0.5) continue;
            vec3 to = uMarble[i].xyz - vW;
            float d2 = dot(to, to);
            if (d2 > 2.25) continue;
            float nd = dot(wN, to);
            if (nd <= 0.0) continue;
            // Intersect the reflected ray with moving neighbours. Soften the silhouette on rough veins.
            if (uCinema > 0.5) {
              float along = dot(to, rayDir);
              float miss = sqrt(max(0.0, d2 - along * along));
              float r = ${MARBLE_R.toFixed(3)};
              float blur = 0.025 + roughnessFactor * 0.32;
              if (along > 0.0 && along < closest && miss < r + blur) {
                closest = along;
                vec3 hitN = normalize(rayDir * (along - sqrt(max(0.0, r*r - miss*miss))) - to);
                float light = max(0.0, dot(hitN, normalize(vec3(-14.0,13.0,-8.0))));
                vec3 stone = mix(vec3(0.016,0.012,0.011), vec3(0.32,0.25,0.19), uPearl[i]);
                bounce = (stone * (0.25 + light) + vec3(0.42,0.3,0.22) * pow(light, 28.0)) * (1.0 - smoothstep(r-blur,r+blur,miss));
              }
            }
            float cosA = nd / sqrt(max(d2, 1e-4));
            float occ = clamp(cosA * ${(MARBLE_R * MARBLE_R).toFixed(4)} / max(d2, 0.15), 0.0, 1.0);
            mAo *= 1.0 - occ * 0.85;
          }
          if (uCinema > 0.5) {
            reflectedLight.indirectSpecular += bounce * (0.35 + pow(1.0 - clamp(dot(wN, normalize(cameraPosition-vW)), 0.0, 1.0), 3.0));
            reflectedLight.directDiffuse *= 1.0 + (tri(vP, 1.2).g - 0.5) * 0.035;
          }
          // Soft bowl contact darkening underneath seated marbles
          float bowlOcc = smoothstep(0.36, -0.04, vW.y) * smoothstep(0.15, -0.78, wN.y);
          mAo *= 1.0 - bowlOcc * 0.46;
          reflectedLight.indirectDiffuse *= mAo;
          reflectedLight.indirectSpecular *= mix(1.0, mAo, 0.72);
          reflectedLight.directDiffuse *= mix(1.0, mAo, 0.6);
          totalEmissiveRadiance *= mix(1.0, mAo, 0.55 * (1.0 - uGlow));
          #ifdef USE_CLEARCOAT
            clearcoatSpecularIndirect *= mix(1.0, mAo, 0.6);
          #endif
        }
        // Intersect the reflected view ray with the lake in world space when plunging into the abyss.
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
          float crust = smoothstep(0.42, 0.56, b.r + (1.0 - uCoat) * 0.25);
          vec3 melt = tint(heat(0.8 - crust * 0.42 + thick * 0.2)) + vec3(0.03, 0.026, 0.024) * crust;
          reflectedLight.directDiffuse *= 1.0 - film; reflectedLight.indirectDiffuse *= 1.0 - film;
          reflectedLight.directSpecular *= 1.0 - film * 0.8; reflectedLight.indirectSpecular *= 1.0 - film;
          totalEmissiveRadiance = mix(totalEmissiveRadiance, melt, film);
        }`)
  }
  return m
}

let closeGeo: THREE.SphereGeometry | null = null
export const closeMarble = () => (closeGeo ??= new THREE.SphereGeometry(MARBLE_R, 128, 96))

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
      void main() { float f = pow(max(0.0, 1.0 - abs(dot(normalize(vN), normalize(vV)))), 1.8); gl_FragColor = vec4(uColor * (0.35 + f * 1.7), (0.1 + f * 0.8) * uAlpha); }`,
  })
}
