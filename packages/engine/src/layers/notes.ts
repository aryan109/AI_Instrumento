import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
  Vector4,
} from 'three';
import type { TimelineNote } from '@instrumento/timeline-schema';
import { NOTE_SPEED, SARGAM_NAMES, WESTERN_NAMES, keyX, noteWidth } from '../layout';
import { GLSL_COMMON } from '../shaders/common';
import { hash01 } from '../random';

export type LabelMode = 'none' | 'western' | 'sargam';

const HALO = 0.45;

/**
 * Falling note blocks: one instanced quad per note (a single draw call). Geometry is computed in
 * the vertex shader from (start, end, uTime), so the layer is a pure function of time.
 */
export class NotesLayer {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  private readonly atlas: Texture;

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
    notes.forEach((note, i) => {
      time.set([note.start, Math.max(note.end, note.start + 0.08)], i * 2);
      const v = note.velocity / 127;
      rect.set([keyX(note.pitch), noteWidth(note.pitch) * (0.9 + 0.1 * v)], i * 2);
      const pc = note.pitch % 12;
      const label = labels === 'none' ? -1 : labels === 'western' ? pc : 12 + ((pc - tonicPc + 12) % 12);
      props.set([v, label, hash01(seed, note.id), 0], i * 4);
      const c = colorOf(note);
      color.set([c.r, c.g, c.b], i * 3);
    });
    geo.setAttribute('aTime', new InstancedBufferAttribute(time, 2));
    geo.setAttribute('aRect', new InstancedBufferAttribute(rect, 2));
    geo.setAttribute('aProps', new InstancedBufferAttribute(props, 4));
    geo.setAttribute('aColor', new InstancedBufferAttribute(color, 3));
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
        uAtlas: { value: this.atlas },
        // world-space rect (x0, y0, x1, y1) where notes are dimmed so the title card stays legible
        uMaskRect: { value: new Vector4() },
        uMaskAmount: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec2 aTime;
        attribute vec2 aRect;
        attribute vec4 aProps;
        attribute vec3 aColor;
        uniform float uTime, uSpeed;
        varying vec2 vLocal;
        varying vec2 vSize;
        varying vec3 vColor;
        varying vec4 vProps;
        varying float vWorldY;
        varying float vWorldX;
        varying float vActive;
        varying float vSince;
        void main() {
          float y0 = (aTime.x - uTime) * uSpeed;
          float y1 = (aTime.y - uTime) * uSpeed;
          vActive = step(y0, 0.0) * step(0.0, y1);
          vSince = uTime - aTime.x;
          if (y1 <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float yb = max(y0, 0.0);
          vec2 size = vec2(aRect.y, max(y1 - yb, 0.001));
          vec2 local = position.xy * (size + 2.0 * ${HALO.toFixed(2)});
          vec3 world = vec3(aRect.x + local.x, yb + size.y * 0.5 + local.y, 0.02);
          vLocal = local;
          vSize = size;
          vColor = aColor;
          vProps = aProps;
          vWorldY = world.y;
          vWorldX = world.x;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        ${GLSL_COMMON}
        uniform float uTime, uFadeTop;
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
            vec2 lp = vec2(vLocal.x / cell + 0.5, (vLocal.y + vSize.y * 0.5 - 0.06) / cell);
            if (lp.y >= 0.0 && lp.y <= 1.0 && lp.x >= 0.0 && lp.x <= 1.0 && vSize.y > cell * 0.9) {
              float col12 = mod(label, 12.0);
              float row = floor(label / 12.0);
              vec2 auv = vec2((col12 + lp.x) / 12.0, 1.0 - (row + 1.0 - lp.y) / 2.0);
              float ink = texture2D(uAtlas, auv).r;
              col = mix(col, vec3(0.02, 0.03, 0.06), ink * 0.85);
            }
          }

          float fade = smoothstep(uFadeTop, uFadeTop - 5.0, vWorldY);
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

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.atlas.dispose();
  }
}

/** 12 western names (row 0) + 12 sargam syllables (row 1), white on black */
function makeLabelAtlas(): Texture {
  const cell = 128;
  const canvas: HTMLCanvasElement | OffscreenCanvas =
    typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(cell * 12, cell * 2);
  canvas.width = cell * 12;
  canvas.height = cell * 2;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  [WESTERN_NAMES, SARGAM_NAMES].forEach((names, row) => {
    names.forEach((name, i) => {
      ctx.font = `700 ${name.length > 2 ? 54 : 68}px Outfit, "Segoe UI", sans-serif`;
      ctx.fillText(name, i * cell + cell / 2, row * cell + cell / 2 + 4);
    });
  });
  const tex = new CanvasTexture(canvas as HTMLCanvasElement);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}
