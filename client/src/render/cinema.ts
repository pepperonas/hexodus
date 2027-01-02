import * as THREE from 'three'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'

/** Reuse the scene depth instead of rendering a depth override that misses the displaced lava. */
export function cinemaLens(): ShaderPass {
  return new ShaderPass({
    uniforms: {
      tDiffuse: { value: null }, tDepth: { value: null }, uFocus: { value: 0 },
      uAmount: { value: 0 }, uInverse: { value: new THREE.Matrix4() },
    },
    vertexShader: `varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse, tDepth;
      uniform float uFocus, uAmount;
      uniform mat4 uInverse;
      varying vec2 vUv;
      void main() {
        vec2 uv = vUv;
        vec4 c = texture2D(tDiffuse, uv);
        if (uAmount > 0.001) {
          float depth = texture2D(tDepth, uv).x;
          vec4 p = uInverse * vec4(uv*2.0-1.0, depth*2.0-1.0, 1.0);
          float distanceZ = 1.0 / p.w;
          vec2 aspect = vec2(float(textureSize(tDiffuse,0).y) / float(textureSize(tDiffuse,0).x), 1.0);
          float radius = smoothstep(0.18, 0.95, abs(1.0 - uFocus / distanceZ)) * uAmount * 0.0016;
          if (radius > 0.00022) {
            vec2 offset = vec2(radius, 0.0);
            vec4 original = c;
            c *= 2.0;
            for (int i = 0; i < 8; ++i) {
              c += texture2D(tDiffuse, uv + aspect * offset * (0.55 + 0.45 * float(i % 2)));
              offset = mat2(0.707107,0.707107,-0.707107,0.707107) * offset;
            }
            c = mix(original, c * 0.1, smoothstep(0.00022, 0.0006, radius));
          }
        }
        if (any(isnan(c.rgb)) || any(isinf(c.rgb))) c = vec4(0.0,0.0,0.0,1.0);
        c.rgb *= min(1.0, 3.2 / max(0.0001, max(c.r, max(c.g,c.b))));
        gl_FragColor = c;
      }`,
  })
}
