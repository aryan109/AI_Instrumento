import { AdditiveBlending, Color, Mesh, PlaneGeometry, ShaderMaterial, Vector4 } from 'three';
import { GLSL_COMMON } from '../shaders/common';
import type { Theme } from '../themes';
import { MAX_ACTIVE } from './wall';

export const MAX_SHOCKS = 8;

/**
 * The impact horizon: an HDR light line with heat shimmer, local hot-spots under sounding notes,
 * a glowing splash puddle, and analytic shockwave ripples that race sideways along the line.
 */
export class HorizonLayer {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;

  constructor(theme: Theme) {
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uDyn: { value: 0 },
        uColor: { value: new Color() },
        uActive: { value: Array.from({ length: MAX_ACTIVE }, () => new Vector4()) },
        uActiveColor: { value: Array.from({ length: MAX_ACTIVE }, () => new Color()) },
        uShock: { value: Array.from({ length: MAX_SHOCKS }, () => new Vector4()) }, // x, age, intensity, -
        uShockColor: { value: Array.from({ length: MAX_SHOCKS }, () => new Color()) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vPlane;
        void main() {
          vPlane = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${GLSL_COMMON}
        uniform float uTime, uDyn;
        uniform vec3 uColor;
        uniform vec4 uActive[${MAX_ACTIVE}];
        uniform vec3 uActiveColor[${MAX_ACTIVE}];
        uniform vec4 uShock[${MAX_SHOCKS}];
        uniform vec3 uShockColor[${MAX_SHOCKS}];
        varying vec2 vPlane;

        void main() {
          float x = vPlane.x;
          float y = vPlane.y;
          float shimmer = 0.8 + 0.2 * vnoise(vec2(x * 1.7 - uTime * 2.3, uTime * 1.1));
          float line = exp(-abs(y) * 30.0);
          float band = exp(-abs(y) * 6.0);
          vec3 col = uColor * (line * (0.9 + 0.8 * uDyn) * shimmer + band * 0.05);

          for (int i = 0; i < ${MAX_ACTIVE}; i++) {
            vec4 a = uActive[i];
            if (a.z <= 0.0) continue;
            float lx = gauss((x - a.x) / (a.y * 0.75));
            float wide = gauss((x - a.x) / (a.y * 2.6));
            vec3 c = uActiveColor[i];
            col += mix(c, vec3(1.0), 0.35) * lx * a.z * exp(-abs(y) * 26.0) * 3.2;  // hot spot
            col += c * wide * a.z * exp(-abs(y) * 12.0) * 1.1;                        // line ignition
            col += c * lx * a.z * step(0.0, y) * exp(-y * 3.5) * 0.35;                // splash puddle
          }

          for (int i = 0; i < ${MAX_SHOCKS}; i++) {
            vec4 s = uShock[i];
            if (s.z <= 0.0) continue;
            float age = s.y;
            float radius = age * 9.0;
            float ring = gauss((abs(x - s.x) - radius) / (0.3 + age * 0.8));
            float fade = exp(-age * 2.2) * s.z;
            col += uShockColor[i] * ring * fade * (exp(-abs(y) * 16.0) * 6.0 + exp(-abs(y) * 3.0) * 0.6);
          }

          gl_FragColor = vec4(col, 1.0);  // additive
        }`,
    });
    // baked in highway-plane coordinates, wide enough for the whole keyboard
    const geo = new PlaneGeometry(220, 3);
    geo.translate(26, 0.3, 0);
    this.mesh = new Mesh(geo, this.material);
    this.mesh.position.set(0, 0, 0.04);
    this.mesh.renderOrder = 3;
    this.applyTheme(theme);
  }

  applyTheme(theme: Theme) {
    this.material.uniforms.uColor.value.set(theme.horizon);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
