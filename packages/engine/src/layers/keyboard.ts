import {
  BoxGeometry,
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NormalBlending,
  PlaneGeometry,
  PointLight,
  ShaderMaterial,
  type Texture,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BLACK_KEY, PITCH_MAX, PITCH_MIN, WHITE_KEY, WHITE_COUNT, isBlack, keyX } from '../layout';
import type { Theme } from '../themes';
import { GLSL_ATLAS, labelIndex, makeLabelAtlas, type LabelMode } from '../labels';

export interface KeyState {
  /** 0..1 physical depression */
  press: number;
  /** HDR emissive colour (already scaled) */
  glow: Color;
}

const MAX_KEY_LIGHTS = 4;

/** Adds a per-instance emissive colour attribute ("aGlow") to a standard PBR material. */
function withInstanceGlow<T extends MeshStandardMaterial>(material: T): T {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aGlow;\nvarying vec3 vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow;');
  };
  return material;
}

/** 88 procedural PBR keys (two instanced meshes) that hinge at the back and light up when played. */
export class KeyboardLayer {
  readonly group = new Group();
  private readonly white: InstancedMesh;
  private readonly black: InstancedMesh;
  private readonly whiteGlow: InstancedBufferAttribute;
  private readonly blackGlow: InstancedBufferAttribute;
  private readonly slot = new Map<number, { black: boolean; index: number }>();
  private readonly lights: PointLight[] = [];
  private readonly whiteMat: MeshPhysicalMaterial;
  private readonly blackMat: MeshPhysicalMaterial;
  private readonly m = new Matrix4();
  private readonly r = new Matrix4();
  private readonly o = new Matrix4();
  private felt!: Mesh;
  private readonly labels: InstancedMesh;
  private readonly labelIndexAttr: InstancedBufferAttribute;
  private readonly labelGlow: InstancedBufferAttribute;
  private readonly atlas: Texture;
  /** label quad placement relative to the key hinge (flat on the key top, near the front) */
  private readonly whiteLabelOffset = new Matrix4()
    .makeTranslation(0, 0.004, WHITE_KEY.length - 0.62)
    .multiply(new Matrix4().makeRotationX(-Math.PI / 2))
    .multiply(new Matrix4().makeScale(0.74, 0.74, 1));
  private readonly blackLabelOffset = new Matrix4()
    .makeTranslation(0, BLACK_KEY.rise + 0.004, BLACK_KEY.length - 0.45)
    .multiply(new Matrix4().makeRotationX(-Math.PI / 2))
    .multiply(new Matrix4().makeScale(0.5, 0.5, 1));

  constructor(theme: Theme) {
    const whiteGeo = new RoundedBoxGeometry(WHITE_KEY.width, WHITE_KEY.height, WHITE_KEY.length, 3, 0.07);
    const blackGeo = new RoundedBoxGeometry(BLACK_KEY.width, BLACK_KEY.height, BLACK_KEY.length, 3, 0.06);
    this.whiteMat = withInstanceGlow(
      new MeshPhysicalMaterial({ roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.25, envMapIntensity: 0.55 }),
    );
    this.blackMat = withInstanceGlow(
      new MeshPhysicalMaterial({ roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.9 }),
    );
    this.white = new InstancedMesh(whiteGeo, this.whiteMat, WHITE_COUNT);
    this.black = new InstancedMesh(blackGeo, this.blackMat, 88 - WHITE_COUNT);
    this.whiteGlow = new InstancedBufferAttribute(new Float32Array(WHITE_COUNT * 3), 3);
    this.blackGlow = new InstancedBufferAttribute(new Float32Array((88 - WHITE_COUNT) * 3), 3);
    whiteGeo.setAttribute('aGlow', this.whiteGlow);
    blackGeo.setAttribute('aGlow', this.blackGlow);

    // note names printed on the key tops: one instanced quad per key, riding with the key as it presses
    const labelGeo = new PlaneGeometry(1, 1);
    this.labelIndexAttr = new InstancedBufferAttribute(new Float32Array(88).fill(-1), 1);
    this.labelGlow = new InstancedBufferAttribute(new Float32Array(88 * 3), 3);
    const blackFlags = new Float32Array(88);
    for (let p = PITCH_MIN; p <= PITCH_MAX; p++) blackFlags[p - PITCH_MIN] = isBlack(p) ? 1 : 0;
    labelGeo.setAttribute('aLabel', this.labelIndexAttr);
    labelGeo.setAttribute('aGlow', this.labelGlow);
    labelGeo.setAttribute('aBlack', new InstancedBufferAttribute(blackFlags, 1));
    this.atlas = makeLabelAtlas();
    this.labels = new InstancedMesh(
      labelGeo,
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: NormalBlending,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        uniforms: { uAtlas: { value: this.atlas } },
        vertexShader: /* glsl */ `
          attribute float aLabel;
          attribute float aBlack;
          attribute vec3 aGlow;
          varying vec2 vUv;
          varying float vLabel;
          varying float vBlack;
          varying vec3 vGlow;
          void main() {
            vUv = uv;
            vLabel = aLabel;
            vBlack = aBlack;
            vGlow = aGlow;
            gl_Position = aLabel < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0)
                                       : projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          ${GLSL_ATLAS}
          uniform sampler2D uAtlas;
          varying vec2 vUv;
          varying float vLabel;
          varying float vBlack;
          varying vec3 vGlow;
          void main() {
            float ink = smoothstep(0.05, 0.45, atlasInk(uAtlas, vLabel, vUv));
            if (ink < 0.02) discard;
            // engraved look: dark ink on ivory, silver on ebony; lights up in the note colour when played
            vec3 col = mix(vec3(0.004, 0.005, 0.012), vec3(0.75, 0.77, 0.85), vBlack);
            float lit = clamp(max(max(vGlow.r, vGlow.g), vGlow.b) * 1.5, 0.0, 1.0);
            col = mix(col, vGlow * 7.0 + 0.25, lit);
            gl_FragColor = vec4(col, ink);
          }`,
      }),
      88,
    );
    this.labels.frustumCulled = false;
    this.labels.renderOrder = 1;
    this.labels.visible = false;

    let wi = 0;
    let bi = 0;
    for (let p = PITCH_MIN; p <= PITCH_MAX; p++) {
      const black = isBlack(p);
      this.slot.set(p, { black, index: black ? bi++ : wi++ });
      this.setKeyMatrix(p, 0);
    }
    this.white.frustumCulled = false;
    this.black.frustumCulled = false;
    this.group.add(this.white, this.black, this.labels);

    // key bed + felt strip + front rail
    const bedMat = new MeshStandardMaterial({ color: '#050507', roughness: 0.9 });
    const bed = new Mesh(new BoxGeometry(WHITE_COUNT + 2, 0.3, WHITE_KEY.length + 1), bedMat);
    bed.position.set(WHITE_COUNT / 2, -WHITE_KEY.height - 0.15, WHITE_KEY.length / 2);
    const felt = (this.felt = new Mesh(new BoxGeometry(WHITE_COUNT + 2, 0.12, 0.22), new MeshStandardMaterial({ color: '#3a0b12', roughness: 1 })));
    felt.position.set(WHITE_COUNT / 2, 0.02, -0.12);
    const rail = new Mesh(
      new RoundedBoxGeometry(WHITE_COUNT + 2, 0.5, 0.5, 3, 0.12),
      new MeshPhysicalMaterial({ color: '#07070a', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }),
    );
    rail.position.set(WHITE_COUNT / 2, -0.55, WHITE_KEY.length + 0.3);
    // glossy stage floor in front of the instrument (visible in tall portrait frames)
    const floor = new Mesh(
      new BoxGeometry(400, 0.1, 80),
      new MeshPhysicalMaterial({ color: '#020204', roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.25, envMapIntensity: 0.25 }),
    );
    floor.position.set(WHITE_COUNT / 2, -1.25, 40 - 0.5);
    this.group.add(bed, felt, rail, floor);

    for (let i = 0; i < MAX_KEY_LIGHTS; i++) {
      const light = new PointLight(0xffffff, 0, 7, 2);
      light.position.set(0, 1.4, 1.8);
      this.lights.push(light);
      this.group.add(light);
    }
    this.applyTheme(theme);
  }

  /** floor views run the note runway right up to the keys, so the felt strip goes away */
  setFloor(floor: boolean) {
    this.felt.visible = !floor;
  }

  applyTheme(theme: Theme) {
    this.whiteMat.color.set(theme.keyWhite);
    this.blackMat.color.set(theme.keyBlack);
  }

  private setKeyMatrix(pitch: number, press: number) {
    const s = this.slot.get(pitch)!;
    const x = keyX(pitch);
    const angle = press * (s.black ? 0.06 : 0.05);
    // pivot at the back of the key (z = 0, top surface), then offset to the key's centre
    this.m.makeTranslation(x, 0, 0);
    this.r.makeRotationX(angle);
    this.m.multiply(this.r); // hinge transform
    this.o.copy(this.m).multiply(s.black ? this.blackLabelOffset : this.whiteLabelOffset);
    this.labels.setMatrixAt(pitch - PITCH_MIN, this.o);
    if (s.black) this.o.makeTranslation(0, BLACK_KEY.rise - BLACK_KEY.height / 2, BLACK_KEY.length / 2);
    else this.o.makeTranslation(0, -WHITE_KEY.height / 2, WHITE_KEY.length / 2);
    this.m.multiply(this.o);
    (s.black ? this.black : this.white).setMatrixAt(s.index, this.m);
  }

  /** note names on the key tops; western mode tags every C with its octave (C4 = middle C) */
  setLabels(mode: LabelMode, tonicPc: number) {
    const arr = this.labelIndexAttr.array as Float32Array;
    for (let p = PITCH_MIN; p <= PITCH_MAX; p++) arr[p - PITCH_MIN] = labelIndex(p, mode, tonicPc, true);
    this.labelIndexAttr.needsUpdate = true;
    this.labels.visible = mode !== 'none';
  }

  /** apply per-key state; `states` holds only keys that are pressed or glowing */
  update(states: Map<number, KeyState>, lit: { x: number; color: Color; intensity: number }[]) {
    this.whiteGlow.array.fill(0);
    this.blackGlow.array.fill(0);
    this.labelGlow.array.fill(0);
    for (let p = PITCH_MIN; p <= PITCH_MAX; p++) {
      const st = states.get(p);
      this.setKeyMatrix(p, st?.press ?? 0);
      if (!st) continue;
      const s = this.slot.get(p)!;
      const attr = s.black ? this.blackGlow : this.whiteGlow;
      (attr.array as Float32Array).set([st.glow.r, st.glow.g, st.glow.b], s.index * 3);
      (this.labelGlow.array as Float32Array).set([st.glow.r, st.glow.g, st.glow.b], (p - PITCH_MIN) * 3);
    }
    this.labelGlow.needsUpdate = true;
    this.labels.instanceMatrix.needsUpdate = true;
    this.whiteGlow.needsUpdate = true;
    this.blackGlow.needsUpdate = true;
    this.white.instanceMatrix.needsUpdate = true;
    this.black.instanceMatrix.needsUpdate = true;

    this.lights.forEach((light, i) => {
      const l = lit[i];
      if (!l) {
        light.intensity = 0;
        return;
      }
      light.position.x = l.x;
      light.color.copy(l.color);
      light.intensity = l.intensity;
    });
  }

  dispose() {
    this.atlas.dispose();
    this.group.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as MeshStandardMaterial | undefined;
      mat?.dispose?.();
    });
  }
}
