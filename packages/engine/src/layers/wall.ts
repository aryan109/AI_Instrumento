import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector4 } from 'three';
import { GLSL_COMMON } from '../shaders/common';
import type { Theme } from '../themes';

export const MAX_BEATS = 48;
export const MAX_ACTIVE = 8;

/**
 * The backdrop "wall" behind the note highway: gradient + domain-warped nebula, octave guides,
 * scrolling beat grid, and volumetric light shafts rising from every sounding note.
 */
export class WallLayer {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;

  constructor(theme: Theme) {
    this.material = new ShaderMaterial({
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uDyn: { value: 0 },
        uBgBottom: { value: new Color() },
        uBgTop: { value: new Color() },
        uNebA: { value: new Color() },
        uNebB: { value: new Color() },
        uNebStrength: { value: 0.5 },
        uBeatY: { value: new Float32Array(MAX_BEATS) },
        uBeatW: { value: new Float32Array(MAX_BEATS) },
        uActive: { value: Array.from({ length: MAX_ACTIVE }, () => new Vector4()) },
        uActiveColor: { value: Array.from({ length: MAX_ACTIVE }, () => new Color()) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        ${GLSL_COMMON}
        uniform float uTime, uDyn, uNebStrength;
        uniform vec3 uBgBottom, uBgTop, uNebA, uNebB;
        uniform float uBeatY[${MAX_BEATS}];
        uniform float uBeatW[${MAX_BEATS}];
        uniform vec4 uActive[${MAX_ACTIVE}];      // x, width, intensity, -
        uniform vec3 uActiveColor[${MAX_ACTIVE}];
        varying vec3 vWorld;

        void main() {
          float x = vWorld.x;
          float y = max(vWorld.y, 0.0);
          float h = clamp(y / 22.0, 0.0, 1.0);
          vec3 col = mix(uBgBottom, uBgTop, pow(h, 0.7));

          // domain-warped nebula drifting slowly upward
          vec2 p = vec2(x * 0.11, y * 0.09 - uTime * 0.02);
          vec2 q = vec2(fbm(p + vec2(0.0, uTime * 0.01)), fbm(p + vec2(5.2, 1.3)));
          float n = fbm(p + 2.2 * q);
          vec3 neb = mix(uNebA, uNebB, smoothstep(0.25, 0.85, q.x));
          col += neb * smoothstep(0.45, 0.95, n) * uNebStrength * 0.22 * (0.4 + 0.6 * uDyn) * (1.0 - 0.7 * h);

          // sparse twinkling stars, high up
          vec2 sp = vec2(x, y) * 3.0;
          vec2 sc = floor(sp);
          vec2 centre = sc + 0.2 + 0.6 * vec2(hash12(sc + 7.7), hash12(sc + 1.9));
          float star = step(0.993, hash12(sc)) * smoothstep(0.09, 0.0, length(sp - centre));
          float tw = 0.5 + 0.5 * sin(uTime * 2.0 + hash12(sc + 3.1) * 40.0);
          col += star * tw * smoothstep(3.0, 14.0, y) * 0.5 * vec3(0.8, 0.9, 1.0);

          // octave guides on every C (C1 starts at white index 2)
          float oc = abs(fract((x - 2.0) / 7.0 + 0.5) - 0.5) * 7.0;
          col += smoothstep(0.035, 0.0, oc) * 0.025 * (1.0 - h) * vec3(0.7, 0.85, 1.0);

          // scrolling beat grid
          float grid = 0.0;
          for (int i = 0; i < ${MAX_BEATS}; i++) {
            float w = uBeatW[i];
            if (w <= 0.0) continue;
            grid += w * gauss((vWorld.y - uBeatY[i]) * 40.0);
          }
          col += grid * 0.035 * (1.0 - h) * vec3(0.6, 0.75, 1.0);

          // light shafts from sounding notes
          for (int i = 0; i < ${MAX_ACTIVE}; i++) {
            vec4 a = uActive[i];
            if (a.z <= 0.0) continue;
            float spread = a.y * 0.6 + y * 0.06;
            float shaft = gauss((x - a.x) / spread) * exp(-y * 0.11);
            float flicker = 0.85 + 0.15 * vnoise(vec2(x * 3.0, y * 0.6 - uTime * 4.0));
            col += uActiveColor[i] * shaft * a.z * 0.2 * flicker;
          }

          // haze hugging the horizon, breathing with the dynamics
          col += mix(uNebA, uNebB, 0.5) * exp(-y * 0.7) * (0.025 + 0.07 * uDyn);

          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.mesh = new Mesh(new PlaneGeometry(220, 90), this.material);
    this.mesh.position.set(0, 40, -0.05);
    this.mesh.renderOrder = -10;
    this.applyTheme(theme);
  }

  applyTheme(theme: Theme) {
    const u = this.material.uniforms;
    u.uBgBottom.value.set(theme.bgBottom);
    u.uBgTop.value.set(theme.bgTop);
    u.uNebA.value.set(theme.nebulaA);
    u.uNebB.value.set(theme.nebulaB);
    u.uNebStrength.value = theme.nebulaStrength;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
