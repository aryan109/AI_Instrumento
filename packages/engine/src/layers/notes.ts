import {
  AdditiveBlending,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Texture,
  Vector4,
} from 'three';
import type { TimelineNote } from '@keysutra/timeline-schema';
import { NOTE_SPEED, keyX, noteWidth } from '../layout';
import { pianoFingering } from '@keysutra/music-core';
import { fingerLabel, GLSL_ATLAS, labelIndex, makeLabelAtlas, type LabelMode } from '../labels';
import { GLSL_COMMON } from '../shaders/common';
import { hash01 } from '../random';

export type { LabelMode };

const HALO = 0.45;

/** live judgement of a note (learning modes); 0 = not judged. Never set during export. */
export const NOTE_STATE = { none: 0, correct: 1, early: 2, late: 3, missed: 4 } as const;
export type NoteStateName = Exclude<keyof typeof NOTE_STATE, 'none'>;

/**
 * Falling note blocks: one instanced quad per note (a single draw call). Geometry is computed in
 * the vertex shader from (start, end, uTime), so the layer is a pure function of time.
 */
export class NotesLayer {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  private readonly atlas: Texture;
  private readonly index = new Map<number, number>();
  private readonly state: InstancedBufferAttribute;
  private lastStates: ReadonlyMap<number, NoteStateName> | null = null;

  constructor(
    notes: TimelineNote[],
    colorOf: (n: TimelineNote) => Color,
    labels: LabelMode,
    tonicPc: number,
    seed: number,
  ) {
    const base = new PlaneGeometry(1, 1);
    const geo = new InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('uv', base.getAttribute('uv'));

    const n = notes.length;
    const time = new Float32Array(n * 2);
    const rect = new Float32Array(n * 2);
    const props = new Float32Array(n * 4); // velocity, label, seed, isBlackish
    const color = new Float32Array(n * 3);
    const fingers = labels === 'finger' ? pianoFingering(notes) : null;
    notes.forEach((note, i) => {
      this.index.set(note.id, i);
      time.set([note.start, Math.max(note.end, note.start + 0.08)], i * 2);
      const v = note.velocity / 127;
      rect.set([keyX(note.pitch), noteWidth(note.pitch) * (0.9 + 0.1 * v)], i * 2);
      const label = fingers ? fingerLabel(fingers.get(note.id)) : labelIndex(note.pitch, labels, tonicPc);
      props.set([v, label, hash01(seed, note.id), 0], i * 4);
      const c = colorOf(note);
      color.set([c.r, c.g, c.b], i * 3);
    });
    geo.setAttribute('aTime', new InstancedBufferAttribute(time, 2));
    geo.setAttribute('aRect', new InstancedBufferAttribute(rect, 2));
    geo.setAttribute('aProps', new InstancedBufferAttribute(props, 4));
    geo.setAttribute('aColor', new InstancedBufferAttribute(color, 3));
    this.state = new InstancedBufferAttribute(new Float32Array(n), 1);
    geo.setAttribute('aState', this.state);
    geo.instanceCount = n;

    this.atlas = makeLabelAtlas();
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uSpeed: { value: NOTE_SPEED },
        uFadeTop: { value: 18 },
        uFadeLen: { value: 5 },
        uAtlas: { value: this.atlas },
        // world-space rect (x0, y0, x1, y1) where notes are dimmed so the title card stays legible
        uMaskRect: { value: new Vector4() },
        uMaskAmount: { value: 0 },
        // 1 = draw only notes that already have a live judgement (test modes: no answers ahead)
        uOnlyJudged: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec2 aTime;
        attribute vec2 aRect;
        attribute vec4 aProps;
        attribute vec3 aColor;
        attribute float aState;
        uniform float uTime, uSpeed, uOnlyJudged;
        varying float vState;
        varying vec2 vLocal;
        varying vec2 vSize;
        varying vec3 vColor;
        varying vec4 vProps;
        varying float vWorldY;
        varying float vWorldX;
        varying float vActive;
        varying float vSince;
        varying float vHold;
        void main() {
          float y0 = (aTime.x - uTime) * uSpeed;
          float y1 = (aTime.y - uTime) * uSpeed;
          // test modes: a judged note lingers at the key line and fades, so short notes stay readable
          vHold = 1.0;
          if (uOnlyJudged > 0.5 && aState > 0.5) {
            float after = uTime - max(aTime.y, aTime.x + 0.12);
            if (after > 0.0) {
              if (after > 0.9) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
              vHold = 1.0 - after / 0.9;
              y0 = min(y0, 0.0);
              y1 = 0.4;
            }
          }
          vActive = step(y0, 0.0) * step(0.0, y1);
          vSince = uTime - aTime.x;
          vState = aState;
          if (y1 <= 0.0 || (uOnlyJudged > 0.5 && aState < 0.5)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float yb = max(y0, 0.0);
          vec2 size = vec2(aRect.y, max(y1 - yb, 0.001));
          vec2 local = position.xy * (size + 2.0 * ${HALO.toFixed(2)});
          // highway-plane coordinates; the mesh's parent decides whether the plane stands or lies flat
          vec3 world = vec3(aRect.x + local.x, yb + size.y * 0.5 + local.y, 0.02);
          vLocal = local;
          vSize = size;
          vColor = aColor;
          vProps = aProps;
          vWorldY = world.y;
          vWorldX = world.x;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(world, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${GLSL_COMMON}
        ${GLSL_ATLAS}
        uniform float uTime, uFadeTop, uFadeLen;
        uniform sampler2D uAtlas;
        uniform vec4 uMaskRect;
        uniform float uMaskAmount;
        varying float vWorldX;
        varying vec2 vLocal;
        varying vec2 vSize;
        varying vec3 vColor;
        varying vec4 vProps;
        varying float vWorldY;
        varying float vActive;
        varying float vSince;
        varying float vState;
        varying float vHold;

        void main() {
          float vel = vProps.x;
          float r = min(0.17, min(vSize.x, vSize.y) * 0.5);
          float d = sdRoundBox(vLocal, vSize * 0.5, r);
          float aa = fwidth(d) * 1.2;
          float inside = smoothstep(aa, -aa, d);
          float t01 = clamp(vLocal.y / vSize.y + 0.5, 0.0, 1.0);    // 0 = leading (bottom) edge

          // brightness: velocity, ignition flash on impact, sustained glow while sounding
          float flash = vActive * exp(-max(vSince, 0.0) * 5.0);
          float bright = mix(0.75, 1.5, vel) * (1.0 + vActive * 0.7) + flash * 2.2;
          // anticipation: notes warm up as they approach the horizon
          bright *= 1.0 + 0.35 * smoothstep(3.0, 0.0, vWorldY) * (1.0 - vActive);

          // flowing liquid-light interior (scrolls in note space so it reads as energy flowing down)
          vec2 np = vec2(vLocal.x * 2.2 + vProps.z * 17.0, vLocal.y * 0.7 + uTime * 1.3);
          float liquid = fbm(np);
          vec3 body = vColor * (0.6 + 0.55 * liquid) * mix(1.2, 0.75, t01);

          // glass edge: dark inner core, bright rim, glossy top highlight
          float rim = smoothstep(-0.1, 0.0, d);
          float innerEdge = smoothstep(-0.22, -0.05, d);
          float spec = smoothstep(0.86, 1.0, t01) * smoothstep(vSize.x * 0.5, 0.0, abs(vLocal.x)) * 0.6;
          vec3 core = body * bright * (0.8 + 0.2 * innerEdge) + mix(vColor, vec3(1.0), 0.18) * rim * bright * 1.25
                    + vec3(spec) * bright * 0.3;

          // white-hot contact edge while the note is being "eaten" by the horizon
          float hot = vActive * exp(-(vLocal.y + vSize.y * 0.5) * 10.0);
          core += mix(vColor, vec3(1.0), 0.5) * hot * (1.5 + 2.5 * vel);

          // soft outer halo
          float halo = exp(-max(d, 0.0) * 9.0) * (1.0 - inside);
          vec3 col = core * inside + vColor * halo * bright * 0.12;

          // note-name label near the leading edge
          float label = vProps.y;
          if (label >= 0.0 && inside > 0.5) {
            float cell = min(vSize.x * 0.95, 0.7);
            // finger numbers (row 4) also go on short notes, shrunk to fit: every note needs one
            bool finger = label >= 48.0;
            if (finger) cell = min(cell, vSize.y - 0.04);
            vec2 lp = vec2(vLocal.x / cell + 0.5, (vLocal.y + vSize.y * 0.5 - (finger ? 0.02 : 0.06)) / cell);
            if (lp.y >= 0.0 && lp.y <= 1.0 && lp.x >= 0.0 && lp.x <= 1.0 && (finger ? cell > 0.1 : vSize.y > cell * 0.9)) {
              float ink = atlasInk(uAtlas, label, lp);
              col = mix(col, vec3(0.02, 0.03, 0.06), ink * 0.85);
            }
          }

          // live judgement: right = green, early = cyan, late = amber, missed = a dim red ghost
          if (vState > 0.5) {
            vec3 tint = vState < 1.5 ? vec3(0.29, 0.87, 0.5) : vState < 2.5 ? vec3(0.35, 0.85, 1.0) : vState < 3.5 ? vec3(0.98, 0.75, 0.14) : vec3(0.95, 0.27, 0.33);
            float lum = max(max(col.r, col.g), col.b);
            // body takes the judgement colour; the halo keeps a faint tint only
            vec3 judged = tint * max(lum, 0.9) * (1.0 + 0.4 * innerEdge);
            if (vState > 3.5) judged *= 0.3 + 0.35 * step(0.5, fract((vLocal.y - vLocal.x) * 4.0)); // missed: dim hatched ghost
            col = mix(col, judged, 0.85 * inside) + tint * halo * 0.12 * (1.0 - inside);
            col *= vHold;
          }

          float fade = smoothstep(uFadeTop, uFadeTop - uFadeLen, vWorldY);
          if (uMaskAmount > 0.0) {
            vec2 q = vec2(vWorldX, vWorldY);
            vec2 inMask = smoothstep(uMaskRect.xy - 0.8, uMaskRect.xy + 0.4, q) * smoothstep(uMaskRect.zw + 0.8, uMaskRect.zw - 0.4, q);
            fade *= 1.0 - uMaskAmount * 0.85 * inMask.x * inMask.y;
          }
          gl_FragColor = vec4(col * fade, 1.0);  // additive
        }`,
    });
    this.mesh = new Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  /** live-only: colour notes by judgement; a new map instance means "changed" */
  setStates(states: ReadonlyMap<number, NoteStateName> | null) {
    if (states === this.lastStates) return;
    this.lastStates = states;
    const arr = this.state.array as Float32Array;
    arr.fill(0);
    if (states) for (const [id, s] of states) {
      const i = this.index.get(id);
      if (i !== undefined) arr[i] = NOTE_STATE[s];
    }
    this.state.needsUpdate = true;
  }

  /** for tests: the state value currently uploaded for a note */
  stateOf(id: number): number {
    const i = this.index.get(id);
    return i === undefined ? -1 : (this.state.array as Float32Array)[i];
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.atlas.dispose();
  }
}
