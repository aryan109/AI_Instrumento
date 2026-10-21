import { AdditiveBlending, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial } from 'three';
import { energyFrame, MAX_ENERGY, STRIDE, DEFAULT_ENERGY, type EnergyBurst, type EnergyEvent, type EnergySettings, type EnergyStage } from '../energy-model';

/**
 * Performance Mode energy (plan P4.2), the GPU half: one instanced quad per pillar / ripple / arc /
 * aura sprite, one draw call. World space with the key line on x at y = 0, z = 0: pillars and
 * arcs rise upright in every view; ripples lie on the wall (classic) or on the floor (runway,
 * top-down, cinematic). Pure function of the time it is given: song time for export, wall-clock
 * time for live play.
 */
export class EnergyLayer {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  private readonly geo: InstancedBufferGeometry;
  private readonly buf: Float32Array;
  private readonly attrs: InstancedBufferAttribute[];
  settings: EnergySettings = { ...DEFAULT_ENERGY };

  constructor() {
    const base = new PlaneGeometry(1, 1);
    this.geo = new InstancedBufferGeometry();
    this.geo.index = base.index;
    this.geo.setAttribute('position', base.getAttribute('position'));
    base.dispose();
    this.buf = new Float32Array(MAX_ENERGY * STRIDE);
    // the interleaved CPU buffer is split into three vec4 attributes
    this.attrs = [0, 1, 2].map(() => new InstancedBufferAttribute(new Float32Array(MAX_ENERGY * 4), 4));
    this.geo.setAttribute('aA', this.attrs[0]);
    this.geo.setAttribute('aB', this.attrs[1]);
    this.geo.setAttribute('aC', this.attrs[2]);
    this.geo.instanceCount = 0;

    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uFloor: { value: 0 }, uBuild: { value: 0 }, uCenter: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 aA; // x, w, t0, t1
        attribute vec4 aB; // velocity, kind, seed, x2
        attribute vec4 aC; // r, g, b, intensity
        uniform float uTime, uFloor, uBuild, uCenter;
        varying vec2 vUv;
        varying vec4 vC;
        varying float vKind, vFade, vAge, vHeld;
        float h1(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
        void main() {
          float x = aA.x, w = aA.y, t0 = aA.z, t1 = aA.w;
          float v = aB.x, kind = aB.y, seed = aB.z, x2 = aB.w;
          float age = uTime - t0;
          vKind = kind; vAge = age; vC = aC; vUv = position.xy + 0.5;
          vHeld = step(uTime, t1);
          vec3 p;
          if (kind < 0.5) {
            // pillar: grows while held, then lifts off and fades
            float rel = max(0.0, uTime - t1);
            float h = min(1.0 + age * 16.0, 4.5 + 5.0 * v);
            float lift = rel * 9.0;
            vFade = exp(-rel * 2.4);
            float width = w * (0.75 + 0.5 * v) * (1.0 - 0.55 * uBuild); // the light narrows before a drop
            p = vec3(x + position.x * width, lift + (position.y + 0.5) * h, 0.06);
          } else if (kind < 1.5) {
            // ripple on the keybed: a ring spreading from the key
            float r = 0.25 + age * (2.2 + 2.0 * v);
            vFade = exp(-age * 2.0);
            vec2 q = position.xy * 2.0 * (r + 0.3);
            // the half behind the keys is hidden by the keyboard itself (depth-tested)
            p = uFloor > 0.5 ? vec3(x + q.x, 0.02, q.y) : vec3(x + q.x, q.y, 0.04);
          } else if (kind < 2.5) {
            // chord arc: spans the chord, rises and fades
            float span = max(x2 - x, 0.2);
            float hgt = 0.6 + span * 0.35;
            vFade = exp(-age * 3.2);
            p = vec3(x + (position.x + 0.5) * span, (position.y + 0.5) * hgt + age * 1.5, 0.08);
          } else if (kind > 5.5) {
            // sparkle: a small firework bursting above the key, falling under gravity
            float ang = h1(seed) * 6.28318;
            float spd = 2.0 + 3.5 * h1(seed + 2.3);
            vec2 dir = vec2(cos(ang), sin(ang));
            vec2 q = dir * spd * age - vec2(0.0, 2.2 * age * age);
            vFade = exp(-age * 2.4) * step(0.12, age);
            float size = 0.06 + 0.06 * h1(seed + 5.1);
            p = vec3(x + q.x + position.x * size, 2.8 + 1.6 * v + q.y + position.y * size, 0.14); // louder bursts higher
          } else if (kind > 4.5) {
            // rain: a faint streak falling from the top of the stage to the keys
            float period = aB.w;
            float fall = clamp(age / period, 0.0, 1.0);
            vFade = smoothstep(0.0, 0.08, fall) * smoothstep(1.0, 0.85, fall);
            float len = 0.9;
            p = vec3(x + position.x * 0.03 - fall * 0.6, 12.0 * (1.0 - fall) + position.y * len, -0.2);
          } else if (kind > 3.5) {
            // drop burst: sprites thrown out radially from the centre, slowing and fading
            float ang = h1(seed) * 6.28318;
            float spd = 14.0 + 22.0 * h1(seed + 1.7);
            float travel = spd * (1.0 - exp(-age * 2.8)) / 2.8;
            vFade = exp(-age * 1.6);
            float size = (0.16 + 0.3 * h1(seed + 4.2)) * (1.0 + age * 0.8);
            vec2 dir = vec2(cos(ang), abs(sin(ang)) * 0.9 + 0.1);
            p = vec3(x + dir.x * travel + position.x * size, 1.2 + dir.y * travel + position.y * size, 0.12);
          } else {
            // aura sprite: drifts up and sideways from the key, seeded per note
            float s = aB.w;
            float life = age / 1.8;
            vFade = (1.0 - life) * smoothstep(0.0, 0.08, age);
            float size = 0.07 + 0.11 * h1(seed + 3.1);
            vec2 drift = vec2((h1(seed) - 0.5) * w * 3.0 + sin(age * 2.0 + seed) * 0.15, age * (1.2 + 2.2 * h1(seed + 7.7)));
            // before a drop the aura is drawn in toward the centre ("gathering")
            float gx = mix(x + drift.x, uCenter + (x + drift.x - uCenter) * 0.25, uBuild);
            p = vec3(gx + position.x * size, 0.2 + drift.y * (1.0 - 0.4 * uBuild) + position.y * size, 0.1 + (s - 0.5) * 0.6);
          }
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec4 vC;
        varying float vKind, vFade, vAge, vHeld;
        void main() {
          vec2 c = vUv - 0.5;
          float a;
          if (vKind < 0.5) {
            float across = exp(-c.x * c.x * 14.0);
            // a lifted (released) pillar has no hard bottom edge: it dissolves from below
            float base = mix(smoothstep(0.0, 0.35, vUv.y), 1.0, vHeld);
            float along = smoothstep(1.0, 0.0, vUv.y) * (0.55 + 0.45 * vHeld) + exp(-vUv.y * 8.0) * 0.8 * vHeld;
            a = across * along * base;
          } else if (vKind < 1.5) {
            float d = length(c) * 2.0;
            a = exp(-pow((d - 0.82) / 0.07, 2.0)) * smoothstep(1.0, 0.7, d);
          } else if (vKind < 2.5) {
            float yArc = 4.0 * vUv.x * (1.0 - vUv.x) * 0.85;
            float dy = (vUv.y - yArc) * 9.0;
            float head = smoothstep(0.0, 0.25, min(vAge * 3.0, 1.0)); // the arc draws itself in
            a = exp(-dy * dy) * head;
          } else if (vKind > 4.5 && vKind < 5.5) {
            a = exp(-c.x * c.x * 40.0) * smoothstep(0.5, -0.5, c.y);
          } else {
            float d = length(c) * 2.0;
            a = exp(-d * d * 3.0);
          }
          gl_FragColor = vec4(vC.rgb * a * vFade * vC.a * 2.4, 1.0); // additive
        }`,
    });
    this.mesh = new Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  setFloor(floor: boolean) {
    this.material.uniforms.uFloor.value = floor ? 1 : 0;
  }

  /** draw the energy of `events` at `time` (song seconds for export, wall-clock for live) */
  update(time: number, events: EnergyEvent[], drop?: { build: number; center: number; burst?: EnergyBurst }, stage: EnergyStage = {}) {
    this.material.uniforms.uBuild.value = drop?.build ?? 0;
    this.material.uniforms.uCenter.value = drop?.center ?? 0;
    const f = energyFrame(time, events, this.settings, this.buf, { ...stage, burst: drop?.burst });
    for (let i = 0; i < f.count; i++) {
      for (let k = 0; k < 3; k++) (this.attrs[k].array as Float32Array).set(this.buf.subarray(i * STRIDE + k * 4, i * STRIDE + k * 4 + 4), i * 4);
    }
    this.attrs.forEach((a) => (a.needsUpdate = true));
    this.geo.instanceCount = f.count;
    this.material.uniforms.uTime.value = time;
    return f;
  }

  dispose() {
    this.geo.dispose();
    this.material.dispose();
  }
}
