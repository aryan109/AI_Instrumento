import {
  AdditiveBlending,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from 'three';
import { keyX, noteWidth } from '../layout';

export const MAX_PULSES = 64;

export interface LivePulse {
  pitch: number;
  /** wall-clock seconds when the key was pressed */
  t0: number;
  ok: boolean;
}

/**
 * Live-input light: a beam of light leaves the key you press and travels *away* from the keyboard
 * along the highway (up the wall, or out along the runway): the reverse of incoming notes. Green-ish
 * theme light for a right note, red for a wrong one. Live-only (wall clock), never used in export.
 */
export class PulseLayer {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  private readonly attr: InstancedBufferAttribute;
  private readonly geo: InstancedBufferGeometry;

  constructor() {
    const base = new PlaneGeometry(1, 1);
    this.geo = new InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute('position', base.getAttribute('position'));
    this.attr = new InstancedBufferAttribute(new Float32Array(MAX_PULSES * 4), 4); // x, width, t0, ok
    this.geo.setAttribute('aPulse', this.attr);
    this.geo.instanceCount = 0;

    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uNow: { value: 0 },
        uOk: { value: new Color('#7dffb2') },
        uBad: { value: new Color('#ff3b5c') },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aPulse;
        uniform float uNow;
        varying vec2 vUv;
        varying float vAge;
        varying float vOk;
        void main() {
          float age = uNow - aPulse.z;
          vAge = age;
          vOk = aPulse.w;
          if (age < 0.0 || age > 1.6) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float head = 0.2 + age * 11.0;         // travels away from the keys
          float len = min(head, 3.2);
          vec2 size = vec2(aPulse.y * (1.0 + age * 0.4), len);
          vec3 p = vec3(aPulse.x + position.x * size.x, head - len * 0.5 + position.y * size.y, 0.03);
          vUv = position.xy + 0.5;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uOk, uBad;
        varying vec2 vUv;
        varying float vAge;
        varying float vOk;
        void main() {
          float d = (vUv.x - 0.5) * 3.2;
          float across = exp(-d * d); // no pow() on a negative base (NaN on D3D)
          float along = smoothstep(0.0, 0.25, vUv.y) * (0.35 + 0.65 * smoothstep(0.55, 1.0, vUv.y)); // bright head
          float fade = exp(-vAge * 2.4);
          vec3 c = mix(uBad, uOk, vOk);
          gl_FragColor = vec4(c * across * along * fade * 3.2, 1.0);
        }`,
    });
    this.mesh = new Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
  }

  setOkColor(c: Color) {
    this.material.uniforms.uOk.value.copy(c);
  }

  update(now: number, pulses: LivePulse[]) {
    const recent = pulses.filter((p) => now - p.t0 <= 1.6).slice(-MAX_PULSES);
    const a = this.attr.array as Float32Array;
    recent.forEach((p, i) => a.set([keyX(p.pitch), noteWidth(p.pitch) * 1.1, p.t0, p.ok ? 1 : 0], i * 4));
    this.attr.needsUpdate = true;
    this.geo.instanceCount = recent.length;
    this.material.uniforms.uNow.value = now;
  }

  dispose() {
    this.geo.dispose();
    this.material.dispose();
  }
}
