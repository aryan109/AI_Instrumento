import { Color, Mesh, PlaneGeometry, ShaderMaterial, Vector4 } from 'three';
import { GLSL_COMMON } from '../shaders/common';
import type { Theme } from '../themes';

export const MAX_BEATS = 48;
export const MAX_ACTIVE = 8;

/**
 * The note highway surface, in highway-plane coordinates (x = keyboard axis, y = distance from the
 * impact line). Standing upright it is the "wall" behind falling notes (classic view); laid flat
 * (uFloor = 1) it is the runway the notes travel along toward the keys. Gradient + domain-warped
 * nebula, octave guides, scrolling beat grid, and light shafts from every sounding note.
 */
export class WallLayer {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;

  constructor(theme: Theme) {
    this.material = new ShaderMaterial({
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
        uFloor: { value: 0 },
        uFogStart: { value: 30 },
        uFogEnd: { value: 70 },
        uFogColor: { value: new Color() },
      },
      vertexShader: /* glsl */ `
        varying vec2 vPlane;
        void main() {
          vPlane = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${GLSL_COMMON}
        uniform float uTime, uDyn, uNebStrength;
        uniform vec3 uBgBottom, uBgTop, uNebA, uNebB;
        uniform float uBeatY[${MAX_BEATS}];
        uniform float uBeatW[${MAX_BEATS}];
        uniform vec4 uActive[${MAX_ACTIVE}];      // x, width, intensity, -
        uniform vec3 uActiveColor[${MAX_ACTIVE}];
        uniform float uFloor, uFogStart, uFogEnd;
        uniform vec3 uFogColor;
        varying vec2 vPlane;

        void main() {
          // floor views: nothing of the runway under the keys (it would show through a pressed key)
          if (uFloor > 0.5 && vPlane.y < 0.0) discard;
          float x = vPlane.x;
          float y = max(vPlane.y, 0.0);
          float h = clamp(y / 22.0, 0.0, 1.0);
          vec3 col = mix(uBgBottom, uBgTop, pow(h, 0.7));

          // domain-warped nebula drifting slowly upward
          vec2 p = vec2(x * 0.11, y * 0.09 - uTime * 0.02);
          vec2 q = vec2(fbm(p + vec2(0.0, uTime * 0.01)), fbm(p + vec2(5.2, 1.3)));
          float n = fbm(p + 2.2 * q);
          vec3 neb = mix(uNebA, uNebB, smoothstep(0.25, 0.85, q.x));
          col += neb * smoothstep(0.45, 0.95, n) * uNebStrength * 0.22 * (1.0 - 0.65 * uFloor) * (0.4 + 0.6 * uDyn) * (1.0 - 0.7 * h);

          // sparse twinkling stars, high up
          vec2 sp = vec2(x, y) * 3.0;
          vec2 sc = floor(sp);
          vec2 centre = sc + 0.2 + 0.6 * vec2(hash12(sc + 7.7), hash12(sc + 1.9));
          float star = step(0.993, hash12(sc)) * smoothstep(0.09, 0.0, length(sp - centre));
          float tw = 0.5 + 0.5 * sin(uTime * 2.0 + hash12(sc + 3.1) * 40.0);
          col += star * tw * smoothstep(3.0, 14.0, y) * 0.5 * vec3(0.8, 0.9, 1.0) * (1.0 - uFloor);

          // runway lane separators between white keys (floor views only)
          float lane = abs(fract(x) - 0.5);
          col += uFloor * smoothstep(0.47, 0.5, lane) * 0.018 * vec3(0.7, 0.85, 1.0);

          // octave guides on every C (C1 starts at white index 2)
          float oc = abs(fract((x - 2.0) / 7.0 + 0.5) - 0.5) * 7.0;
          col += smoothstep(0.035, 0.0, oc) * 0.025 * (1.0 - h) * vec3(0.7, 0.85, 1.0);

          // scrolling beat grid
          float grid = 0.0;
          for (int i = 0; i < ${MAX_BEATS}; i++) {
            float w = uBeatW[i];
            if (w <= 0.0) continue;
            grid += w * gauss((vPlane.y - uBeatY[i]) * (40.0 - 22.0 * uFloor));
          }
          col += grid * mix(0.035 * (1.0 - h), 0.05, uFloor) * vec3(0.6, 0.75, 1.0);

          // light shafts from sounding notes
          for (int i = 0; i < ${MAX_ACTIVE}; i++) {
            vec4 a = uActive[i];
            if (a.z <= 0.0) continue;
            float spread = a.y * 0.6 + y * 0.06;
            float shaft = gauss((x - a.x) / spread) * exp(-y * 0.11);
            float flicker = 0.85 + 0.15 * vnoise(vec2(x * 3.0, y * 0.6 - uTime * 4.0));
            col += uActiveColor[i] * shaft * a.z * mix(0.2, 0.11, uFloor) * flicker;
          }

          // haze hugging the horizon, breathing with the dynamics
          col += mix(uNebA, uNebB, 0.5) * exp(-y * 0.7) * (0.025 + 0.07 * uDyn);

          // floor views: the runway dissolves into the sky toward the vanishing point
          col = mix(col, uFogColor, uFloor * smoothstep(uFogStart, uFogEnd, y));
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    // geometry is baked in plane coordinates and covers the whole keyboard, so it never moves
    // long enough that, laid flat, its far edge sits at the vanishing point (no seam with the sky)
    const geo = new PlaneGeometry(260, 420);
    geo.translate(26, 205, 0);
    this.mesh = new Mesh(geo, this.material);
    this.mesh.position.set(0, 0, -0.05);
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
    u.uFogColor.value.set(theme.bgBottom);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
