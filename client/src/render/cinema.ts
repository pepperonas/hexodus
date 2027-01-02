import * as THREE from 'three'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { LAVA_Y } from './coords.ts'

/** Reuse the scene depth instead of rendering a depth override that misses the displaced lava. */
export function cinemaLens(): ShaderPass {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null }, tDepth: { value: null }, uFocus: { value: 0 },
      uTime: { value: 0 }, uAmount: { value: 0 }, uInverse: { value: new THREE.Matrix4() },
    },
    vertexShader: `varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse, tDepth;
      uniform float uFocus, uTime, uAmount;
      uniform mat4 uInverse;
      varying vec2 vUv;
      void main() {
        vec2 uv = vUv;
        vec4 c = texture2D(tDiffuse, uv);
        if (uAmount > 0.001) {
          float depth = texture2D(tDepth, uv).x;
          vec4 p = uInverse * vec4(uv*2.0-1.0, depth*2.0-1.0, 1.0);
          float distanceZ = 1.0 / p.w;
          vec3 world = p.xyz * distanceZ;
          vec2 aspect = vec2(float(textureSize(tDiffuse,0).y) / float(textureSize(tDiffuse,0).x), 1.0);
          // Keep the impact in focus. Refract only the hot layer close to the melt.
          float hot = (1.0 - smoothstep(0.1, 0.85, abs(world.y - (${LAVA_Y.toFixed(1)}))))
                    * smoothstep(0.18, 1.1, c.r - c.b) * uAmount;
          if (hot > 0.01) {
            vec2 flow = sin(world.xz * 6.7 + uTime * vec2(3.1,-4.7) + sin(world.zx * 12.0 + uTime));
            uv += flow * aspect * hot * 0.00125;
            c = texture2D(tDiffuse, uv);
          }
          float radius = smoothstep(0.18, 0.95, abs(1.0 - uFocus / distanceZ)) * uAmount * 0.003;
          if (radius > 0.00022) {
            vec2 offset = vec2(radius, 0.0);
            c *= 2.0;
            for (int i = 0; i < 8; ++i) {
              c += texture2D(tDiffuse, uv + aspect * offset * (0.55 + 0.45 * float(i % 2)));
              offset = mat2(0.707107,0.707107,-0.707107,0.707107) * offset;
            }
            c *= 0.1;
          }
        }
        if (any(isnan(c.rgb)) || any(isinf(c.rgb))) c = vec4(0.0,0.0,0.0,1.0);
        c.rgb *= min(1.0, 3.2 / max(0.0001, max(c.r, max(c.g,c.b))));
        gl_FragColor = c;
      }`,
  })
}
