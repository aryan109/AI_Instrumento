import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  LinearMipmapLinearFilter,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
} from 'three';
import { GLSL_COMMON } from '../shaders/common';

const TEX_W = 2048;
const TEX_H = 640;

/**
 * Intro title card shown during the lead-in: materialises through a glowing noise-dissolve,
 * then burns away upward just before the first note lands.
 */
export class TitleLayer {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  private readonly texture: Texture;

  constructor(title: string, subtitle: string, accent: Color, accent2: Color) {
    this.texture = drawTitle(title, subtitle);
    this.material = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false, // floats in front of everything (floor views put it close to the camera)
      blending: AdditiveBlending,
      uniforms: {
        uMap: { value: this.texture },
        uReveal: { value: 0 },
        uBurn: { value: 0 },
        uTime: { value: 0 },
        uAccent: { value: accent.clone() },
        uAccent2: { value: accent2.clone() },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        ${GLSL_COMMON}
        uniform sampler2D uMap;
        uniform float uReveal, uBurn, uTime;
        uniform vec3 uAccent, uAccent2;
        varying vec2 vUv;
        void main() {
          vec2 uv = vUv;
          uv.x += (vnoise(vec2(uv.y * 30.0, uTime * 3.0)) - 0.5) * 0.004 * uBurn;
          float ink = texture2D(uMap, uv).r;
          float glowInk = texture2D(uMap, uv, 3.0).r;
          float n = fbm(vUv * vec2(9.0, 3.0) + 3.7);
          // reveal sweeps left -> right with a noisy front; burn sweeps bottom -> top
          float front = vUv.x * 0.7 + n * 0.3;
          float shown = smoothstep(front - 0.02, front + 0.02, uReveal * 1.1);
          float burnFront = vUv.y * 0.6 + n * 0.4;
          float alive = 1.0 - smoothstep(burnFront - 0.03, burnFront + 0.03, uBurn * 1.15);
          float edge = (gauss((uReveal * 1.1 - front) * 30.0) * (1.0 - step(1.0, uReveal))
                      + gauss((uBurn * 1.15 - burnFront) * 25.0) * step(0.001, uBurn)) * (ink + glowInk * 0.6);
          vec3 tint = mix(uAccent, uAccent2, vUv.x);
          vec3 col = vec3(1.0) * ink * shown * alive * 1.15
                   + tint * glowInk * shown * alive * 0.9
                   + mix(tint, vec3(1.0), 0.4) * edge * 6.0;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.mesh = new Mesh(new PlaneGeometry(1, TEX_H / TEX_W), this.material);
    this.mesh.renderOrder = 10;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}

function drawTitle(title: string, subtitle: string): Texture {
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : new OffscreenCanvas(TEX_W, TEX_H);
  canvas.width = TEX_W;
  canvas.height = TEX_H;
  // CPU-backed canvas: Chrome rasterises GPU canvases' text non-bit-stably, which broke export
  // determinism for frames with key labels / the title card (KI-001)
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, TEX_W, TEX_H);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let size = 220;
  const upper = title.toUpperCase();
  ctx.font = `600 ${size}px Cinzel, "Times New Roman", serif`;
  while (ctx.measureText(upper).width > TEX_W * 0.9 && size > 60) {
    size -= 8;
    ctx.font = `600 ${size}px Cinzel, "Times New Roman", serif`;
  }
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '12px';
  ctx.fillText(upper, TEX_W / 2, TEX_H * 0.42);

  ctx.font = `300 64px Outfit, "Segoe UI", sans-serif`;
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '18px';
  ctx.globalAlpha = 0.8;
  ctx.fillText(subtitle.toUpperCase(), TEX_W / 2, TEX_H * 0.8);
  ctx.globalAlpha = 1;
  ctx.fillRect(TEX_W * 0.38, TEX_H * 0.64, TEX_W * 0.24, 3);

  const tex = new CanvasTexture(canvas as HTMLCanvasElement);
  tex.colorSpace = SRGBColorSpace;
  tex.minFilter = LinearMipmapLinearFilter; // the shader samples a blurred mip for the glow
  tex.generateMipmaps = true;
  return tex;
}
