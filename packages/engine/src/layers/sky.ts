import { Color, Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import { GLSL_COMMON } from '../shaders/common';
import type { Theme } from '../themes';

/**
 * Far backdrop for the floor (runway / top-down / cinematic) views: a sky that the runway
 * dissolves into at the vanishing point, with a glowing horizon band, nebula and stars.
 */
export class SkyLayer {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;

  constructor(theme: Theme) {
    this.material = new ShaderMaterial({
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uDyn: { value: 0 },
        uBottom: { value: new Color() },
        uTop: { value: new Color() },
        uNebA: { value: new Color() },
        uNebB: { value: new Color() },
        uNebStrength: { value: 0.5 },
        // eye height: on a far vertical plane the horizon line sits at the camera height
        uHorizonY: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vP;
        void main() {
          vP = (modelMatrix * vec4(position, 1.0)).xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${GLSL_COMMON}
        uniform float uTime, uDyn, uNebStrength, uHorizonY;
        uniform vec3 uBottom, uTop, uNebA, uNebB;
        varying vec2 vP;
        void main() {
          float y = vP.y - uHorizonY;
          float h = clamp(y / 70.0, 0.0, 1.0); // below the horizon: exactly the runway fog colour
          vec3 col = mix(uBottom, uTop, pow(h, 0.6));
          // horizon glow where the runway meets the sky
          col += mix(uNebA, uNebB, 0.4) * smoothstep(0.0, 6.0, y) * exp(-y * 0.07) * (0.06 + 0.1 * uDyn);
          vec2 p = vec2(vP.x * 0.03, y * 0.035 - uTime * 0.01);
          vec2 q = vec2(fbm(p), fbm(p + vec2(5.2, 1.3)));
          float n = fbm(p + 2.0 * q);
          col += mix(uNebA, uNebB, smoothstep(0.25, 0.85, q.x)) * smoothstep(0.45, 0.95, n) * uNebStrength * 0.3 * smoothstep(-5.0, 20.0, y);
          vec2 sp = vP * 0.9;
          vec2 sc = floor(sp);
          vec2 centre = sc + 0.2 + 0.6 * vec2(hash12(sc + 7.7), hash12(sc + 1.9));
          float star = step(0.992, hash12(sc)) * smoothstep(0.08, 0.0, length(sp - centre));
          col += star * (0.5 + 0.5 * sin(uTime * 2.0 + hash12(sc) * 40.0)) * smoothstep(8.0, 40.0, y) * 0.6;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.mesh = new Mesh(new PlaneGeometry(1600, 700), this.material);
    this.mesh.position.set(26, 200, -420);
    this.mesh.renderOrder = -20;
    this.applyTheme(theme);
  }

  applyTheme(theme: Theme) {
    const u = this.material.uniforms;
    u.uBottom.value.set(theme.bgBottom);
    u.uTop.value.set(theme.bgTop);
    u.uNebA.value.set(theme.nebulaA);
    u.uNebB.value.set(theme.nebulaB);
    u.uNebStrength.value = theme.nebulaStrength;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
