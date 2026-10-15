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
  PointLight,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BLACK_KEY, PITCH_MAX, PITCH_MIN, WHITE_KEY, WHITE_COUNT, isBlack, keyX } from '../layout';
import type { Theme } from '../themes';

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

    let wi = 0;
    let bi = 0;
    for (let p = PITCH_MIN; p <= PITCH_MAX; p++) {
      const black = isBlack(p);
      this.slot.set(p, { black, index: black ? bi++ : wi++ });
      this.setKeyMatrix(p, 0);
    }
    this.white.frustumCulled = false;
    this.black.frustumCulled = false;
    this.group.add(this.white, this.black);

    // key bed + felt strip + front rail
    const bedMat = new MeshStandardMaterial({ color: '#050507', roughness: 0.9 });
    const bed = new Mesh(new BoxGeometry(WHITE_COUNT + 2, 0.3, WHITE_KEY.length + 1), bedMat);
    bed.position.set(WHITE_COUNT / 2, -WHITE_KEY.height - 0.15, WHITE_KEY.length / 2);
    const felt = new Mesh(new BoxGeometry(WHITE_COUNT + 2, 0.12, 0.22), new MeshStandardMaterial({ color: '#3a0b12', roughness: 1 }));
    felt.position.set(WHITE_COUNT / 2, 0.02, -0.12);
    const rail = new Mesh(
      new RoundedBoxGeometry(WHITE_COUNT + 2, 0.5, 0.5, 3, 0.12),
      new MeshPhysicalMaterial({ color: '#07070a', roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 }),
    );
    rail.position.set(WHITE_COUNT / 2, -0.55, WHITE_KEY.length + 0.3);
    // glossy stage floor in front of the instrument (visible in tall portrait frames)
    const floor = new Mesh(
      new BoxGeometry(400, 0.1, 80),
      new MeshPhysicalMaterial({ color: '#030306', roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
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
    if (s.black) this.o.makeTranslation(0, BLACK_KEY.rise - BLACK_KEY.height / 2, BLACK_KEY.length / 2);
    else this.o.makeTranslation(0, -WHITE_KEY.height / 2, WHITE_KEY.length / 2);
    this.m.multiply(this.r).multiply(this.o);
    (s.black ? this.black : this.white).setMatrixAt(s.index, this.m);
  }

  /** apply per-key state; `states` holds only keys that are pressed or glowing */
  update(states: Map<number, KeyState>, lit: { x: number; color: Color; intensity: number }[]) {
    this.whiteGlow.array.fill(0);
    this.blackGlow.array.fill(0);
    for (let p = PITCH_MIN; p <= PITCH_MAX; p++) {
      const st = states.get(p);
      this.setKeyMatrix(p, st?.press ?? 0);
      if (!st) continue;
      const s = this.slot.get(p)!;
      const attr = s.black ? this.blackGlow : this.whiteGlow;
      (attr.array as Float32Array).set([st.glow.r, st.glow.g, st.glow.b], s.index * 3);
    }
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
    this.group.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as MeshStandardMaterial | undefined;
      mat?.dispose?.();
    });
  }
}
