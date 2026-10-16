import {
  AdditiveBlending,
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from 'three';
import type { Timeline, TimelineNote } from '@instrumento/timeline-schema';
import { keyX, noteWidth, pitchToX } from '../layout';
import { rng } from '../random';
import type { Theme } from '../themes';

const SPARK = 0;
const EMBER = 1;
const DUST = 2;
const MAX_PARTICLES = 250_000;

/**
 * Stateless GPU particles. Every particle is (origin, spawn time, velocity, life, type) and its
 * position at time t is a closed-form expression evaluated in the vertex shader, so any frame
 * can be rendered in isolation (seek / offline export) with identical results.
 */
export class ParticleLayer {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;

  constructor(timeline: Timeline, notes: TimelineNote[], colorOf: (n: TimelineNote) => Color, theme: Theme, density = 1) {
    const rand = rng(timeline.seed ^ 0x5eed);
    const spawn: number[] = []; // x, y, z, t0
    const motion: number[] = []; // vx, vy, vz, type
    const look: number[] = []; // r, g, b, life
    const extra: number[] = []; // size, seed

    const flares = new Map<number, number>();
    for (const c of timeline.cues) {
      if ((c.kind === 'flare' || c.kind === 'climax' || c.kind === 'shockwave') && c.noteId !== undefined) {
        flares.set(c.noteId, Math.max(flares.get(c.noteId) ?? 0, c.kind === 'climax' ? 1.4 : c.intensity));
      }
    }

    // keep giant files within budget
    const estimate = notes.reduce((s, n) => s + 70 + Math.min(3, n.end - n.start) * 30, 0);
    const scale = Math.min(1, MAX_PARTICLES / Math.max(1, estimate)) * density;
    const white = new Color(1, 1, 1);
    const c = new Color();

    for (const note of notes) {
      const v = note.velocity / 127;
      const flare = flares.get(note.id) ?? 0;
      const base = colorOf(note);
      const x0 = keyX(note.pitch);
      const w = noteWidth(note.pitch);

      // impact sparks
      const sparks = Math.round((26 + 80 * v * v + 90 * flare) * scale);
      for (let i = 0; i < sparks; i++) {
        const ang = (rand() - 0.5) * Math.PI * 0.85; // around straight up
        const speed = (3 + rand() * 8) * (0.6 + 0.7 * v) * (1 + flare * 0.6);
        spawn.push(x0 + (rand() - 0.5) * w, 0.03, 0.05 + rand() * 0.1, note.start + rand() * 0.03);
        motion.push(Math.sin(ang) * speed, Math.cos(ang) * speed, rand() * 2.6, SPARK);
        c.copy(base).lerp(white, theme.sparkHeat * (0.4 + 0.6 * rand()));
        look.push(c.r, c.g, c.b, 0.35 + rand() * 0.9);
        extra.push(0.035 + rand() * 0.04, rand());
      }

      // rising embers while the note sustains
      const dur = Math.min(3, note.end - note.start);
      const embers = Math.round((3 + dur * 28 * (0.4 + v)) * scale);
      for (let i = 0; i < embers; i++) {
        spawn.push(x0 + (rand() - 0.5) * w * 1.1, 0.05, 0.02 + rand() * 0.6, note.start + rand() * dur);
        motion.push((rand() - 0.5) * 0.7, 0.6 + rand() * 1.6, rand() * 0.5, EMBER);
        c.copy(base).lerp(white, 0.15 * rand());
        look.push(c.r, c.g, c.b, 1.2 + rand() * 1.8);
        extra.push(0.03 + rand() * 0.05, rand());
      }
    }

    // ambient bokeh dust spread across everywhere the camera will look
    const cam = timeline.camera;
    const xs = cam.length ? cam.map((k) => pitchToX(k.center)) : [pitchToX(66)];
    const xMin = Math.min(...xs) - 16;
    const xMax = Math.max(...xs) + 16;
    const dustColor = new Color(theme.dust);
    const dustCount = Math.round(260 * Math.min(1, density));
    for (let i = 0; i < dustCount; i++) {
      const life = 9 + rand() * 12;
      spawn.push(xMin + rand() * (xMax - xMin), -1 + rand() * 6, -0.5 + rand() * 9, timeline.meta.trimStart - rand() * life);
      motion.push((rand() - 0.5) * 0.25, 0.35 + rand() * 0.6, (rand() - 0.5) * 0.2, DUST);
      look.push(dustColor.r, dustColor.g, dustColor.b, life);
      extra.push(0.03 + rand() * 0.09, rand());
    }

    const base = new PlaneGeometry(1, 1);
    const geo = new InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('aSpawn', new InstancedBufferAttribute(new Float32Array(spawn), 4));
    geo.setAttribute('aMotion', new InstancedBufferAttribute(new Float32Array(motion), 4));
    geo.setAttribute('aLook', new InstancedBufferAttribute(new Float32Array(look), 4));
    geo.setAttribute('aExtra', new InstancedBufferAttribute(new Float32Array(extra), 2));
    geo.instanceCount = spawn.length / 4;

    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        // highway plane -> world (identity for the upright wall, rotated flat for runway views)
        uHighway: { value: new Matrix4() },
        uFloor: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aSpawn;
        attribute vec4 aMotion;
        attribute vec4 aLook;
        attribute vec2 aExtra;
        uniform float uTime;
        uniform mat4 uHighway;
        uniform float uFloor;
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vType;
        varying float vFade;

        void main() {
          float type = aMotion.w;
          float life = aLook.w;
          float age = uTime - aSpawn.w;
          if (type > 1.5) age = mod(age, life);            // dust loops forever
          if (age < 0.0 || age > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

          float seed = aExtra.y;
          vec3 v0 = aMotion.xyz;
          float drag = type < 0.5 ? 2.4 : (type < 1.5 ? 0.5 : 0.05);
          float grav = type < 0.5 ? 7.5 : (type < 1.5 ? -0.25 : 0.0);
          float e = (1.0 - exp(-drag * age)) / drag;
          // note particles spawn in highway-plane coordinates; dust lives in world space
          vec3 origin = aSpawn.xyz;
          if (type > 1.5) origin.z = mix(origin.z, origin.z * 4.0 - 24.0, uFloor);
          else origin = (uHighway * vec4(origin, 1.0)).xyz;
          vec3 p = origin + v0 * e;
          p.y -= 0.5 * grav * age * age;
          // curl-ish drift
          float sw = type < 0.5 ? 0.08 : (type < 1.5 ? 0.35 : 0.6);
          p.x += sin(age * (1.7 + seed * 2.0) + seed * 6.283) * sw * min(age, 1.5);
          p.z += cos(age * 1.3 + seed * 9.0) * sw * 0.4 * min(age, 1.5);

          vec3 vel = v0 * exp(-drag * age) - vec3(0.0, grav * age, 0.0);
          float x01 = age / life;
          vFade = smoothstep(0.0, type > 1.5 ? 0.2 : 0.04, x01) * pow(1.0 - x01, type < 0.5 ? 1.3 : 0.8);
          if (type > 1.5) vFade *= 0.55 + 0.45 * sin(seed * 40.0 + uTime * 0.7);
          if (type > 0.5 && type < 1.5) vFade *= 0.7 + 0.3 * sin(uTime * 13.0 + seed * 50.0); // ember flicker

          // camera-facing billboard built in view space, streaked along the projected velocity,
          // so sparks read correctly from any camera (front, overhead, cinematic orbits)
          float size = aExtra.x;
          vec4 viewPos = viewMatrix * vec4(p, 1.0);
          vec2 vVel = (viewMatrix * vec4(vel, 0.0)).xy;
          vec2 dir = length(vVel) > 1e-4 ? normalize(vVel) : vec2(0.0, 1.0);
          vec2 perp = vec2(dir.y, -dir.x); // (perp, dir) must stay right-handed or the quad is back-face culled
          float len = type < 0.5 ? clamp(length(vVel) * 0.045, size * 2.0, size * 12.0) : size * 2.0;
          float wid = size * 2.0;
          viewPos.xy += perp * position.x * wid + dir * position.y * len;

          vUv = position.xy * 2.0;
          vColor = aLook.rgb;
          vType = type;
          gl_Position = projectionMatrix * viewPos;
        }`,
      fragmentShader: /* glsl */ `
        float gauss(float x) { return exp(-x * x); }
        varying vec2 vUv;
        varying vec3 vColor;
        varying float vType;
        varying float vFade;
        void main() {
          float r = length(vUv);
          float g;
          float gain;
          if (vType < 0.5) { g = gauss(vUv.x * 2.2) * smoothstep(1.0, 0.2, abs(vUv.y)); gain = 4.5; }
          else if (vType < 1.5) { g = exp(-r * r * 4.0); gain = 3.0; }
          else { g = smoothstep(1.0, 0.75, r) * (0.55 + 0.45 * smoothstep(0.55, 0.95, r)); gain = 0.1; }
          gl_FragColor = vec4(vColor * g * vFade * gain, 1.0);
        }`,
    });
    this.mesh = new Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
