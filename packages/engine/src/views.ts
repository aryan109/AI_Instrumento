import { PerspectiveCamera, Vector3 } from 'three';
import type { Timeline } from '@keysutra/timeline-schema';
import { hash01 } from './random';

/**
 * Presentation views. Every camera here is a pure function of song time, like the rest of the
 * engine, so live preview and offline export frame every shot identically.
 *
 * - classic:   player's seat, notes fall down an upright wall onto the keys (original view)
 * - runway:    player's seat, notes glide along a floor runway from the far front toward the keys
 * - topdown:   bird's-eye view of the keyboard, notes travel down the screen toward the keys
 * - cinematic: an automatic shot sequence (crane, orbit, side, macro, overhead) cut on phrases
 */
export type ViewMode = 'classic' | 'runway' | 'topdown' | 'cinematic';

export interface ViewSpec {
  label: string;
  /** notes travel on a floor runway (true) or down an upright wall (false) */
  floor: boolean;
  /** highway units per second */
  speed: number;
}

export const VIEWS: Record<ViewMode, ViewSpec> = {
  classic: { label: 'Classic fall', floor: false, speed: 3.4 },
  runway: { label: 'Player runway', floor: true, speed: 6.5 },
  topdown: { label: 'Top-down', floor: true, speed: 4.6 },
  cinematic: { label: 'Cinematic', floor: true, speed: 6.0 },
};

export interface RigInput {
  t: number;
  /** keyboard x the shot is centred on */
  cx: number;
  /** world width the music occupies (already includes margin) */
  width: number;
  aspect: number;
  tanHalf: number;
}

export interface Rig {
  pos: Vector3;
  target: Vector3;
  /** distance along the highway where notes fade in */
  fade: number;
  /** how long that fade is */
  fadeLen: number;
}

const ease = (u: number) => {
  const x = Math.min(1, Math.max(0, u));
  return x * x * x * (x * (x * 6 - 15) + 10); // smootherstep
};
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

/** camera on a sphere around `target`, distance chosen so `width` fills the frame horizontally */
function orbit(target: Vector3, width: number, elevation: number, yaw: number, aspect: number, tanHalf: number): Vector3 {
  const dist = width / 2 / (tanHalf * aspect);
  return new Vector3(
    target.x + dist * Math.sin(yaw) * Math.cos(elevation),
    target.y + dist * Math.sin(elevation),
    target.z + dist * Math.cos(yaw) * Math.cos(elevation),
  );
}

const portraitOf = (aspect: number) => aspect < 0.9;

/** Original view: notes fall down an upright wall. Keyboard sits low in the frame. */
export function classicRig(i: RigInput): Rig & { halfH: number; ty: number } {
  const elevation = 0.3;
  const portrait = portraitOf(i.aspect);
  const square = !portrait && i.aspect < 1.2;
  // native vertical: frame fewer keys so they stay big, and keep the keyboard above the
  // bottom ~20% that Shorts/Reels cover with captions and buttons
  const width = i.width * (portrait ? 0.72 : square ? 0.9 : 1);
  const dist = width / 2 / (i.tanHalf * i.aspect);
  const halfH = dist * i.tanHalf;
  const horizonNdc = portrait ? -0.42 : square ? -0.5 : -0.36;
  const ty = (-horizonNdc * halfH) / Math.cos(elevation);
  const target = new Vector3(i.cx, ty, 0);
  return {
    pos: new Vector3(i.cx, ty + Math.sin(elevation) * dist, Math.cos(elevation) * dist),
    target,
    fade: 2 * halfH + 2,
    fadeLen: 5,
    halfH,
    ty,
  };
}

/** Player's seat, notes approach along the floor from the far front. */
export function runwayRig(i: RigInput): Rig {
  const portrait = portraitOf(i.aspect);
  const width = i.width * (portrait ? 0.95 : 1.25);
  const elevation = portrait ? 0.44 : 0.33;
  // look well down the runway so it recedes to the horizon, keys along the bottom edge
  const target = new Vector3(i.cx, 0, portrait ? -11 : -7.5);
  return { pos: orbit(target, width, elevation, 0, i.aspect, i.tanHalf), target, fade: 60, fadeLen: 24 };
}

/** Bird's-eye view: keys along the bottom edge, notes travel down the screen toward them. */
export function topdownRig(i: RigInput): Rig {
  const portrait = portraitOf(i.aspect);
  const width = i.width * (portrait ? 1.0 : 1.45);
  const elevation = 1.05;
  const dist = width / 2 / (i.tanHalf * i.aspect);
  const halfH = dist * i.tanHalf;
  // ground length covered by the frame, roughly; keep the key fronts just above the bottom edge
  const ground = (2 * halfH) / Math.sin(elevation);
  const keysFront = 4.4;
  const target = new Vector3(i.cx, 0, keysFront + 0.6 - ground * (portrait ? 0.38 : 0.41)); // the front rail stays inside the frame
  return { pos: orbit(target, width, elevation, 0, i.aspect, i.tanHalf), target, fade: ground * 1.05 + 4, fadeLen: 6 };
}

// ------------------------------------------------------------------ fit the whole keyboard

/** the keyboard's bounding box in world units (keys from the felt at z = 0 to the front rail) */
export const KEYBOARD_BOX = { yLo: -0.75, yHi: 0.95, zLo: -0.15, zHi: 4.7 };
/** keep the keys this far inside the frame edges (NDC) */
const FIT_MARGIN = 0.96;

const fitCam = new PerspectiveCamera();
const tmp = new Vector3();

/** NDC extent of the keyboard box's corners for this rig (|x|, |y| ≤ 1 means fully in frame) */
export function keyboardExtent(rig: Rig, xLo: number, xHi: number, aspect: number, fovDeg: number): { x: number; y: number; yMin: number; yMax: number; behind: boolean } {
  fitCam.fov = fovDeg;
  fitCam.aspect = aspect;
  fitCam.near = 0.1;
  fitCam.far = 1000;
  fitCam.updateProjectionMatrix();
  fitCam.position.copy(rig.pos);
  fitCam.lookAt(rig.target);
  fitCam.updateMatrixWorld();
  let x = 0;
  let yMin = Infinity;
  let yMax = -Infinity;
  let behind = false;
  for (const px of [xLo, xHi])
    for (const py of [KEYBOARD_BOX.yLo, KEYBOARD_BOX.yHi])
      for (const pz of [KEYBOARD_BOX.zLo, KEYBOARD_BOX.zHi]) {
        tmp.set(px, py, pz).applyMatrix4(fitCam.matrixWorldInverse);
        if (tmp.z >= -0.1) behind = true;
        tmp.applyMatrix4(fitCam.projectionMatrix);
        x = Math.max(x, Math.abs(tmp.x));
        yMin = Math.min(yMin, tmp.y);
        yMax = Math.max(yMax, tmp.y);
      }
  return { x, y: Math.max(Math.abs(yMin), Math.abs(yMax)), yMin, yMax, behind };
}

/**
 * Where the bottom of the keyboard sits in the frame (NDC): low, so the notes' lane gets the room.
 * In tall (9:16) frames the bottom ~20 % is covered by Shorts/Reels captions and buttons, so the
 * keys sit just above that band.
 */
export const keysBottomFor = (aspect: number) => (portraitOf(aspect) ? -0.58 : -0.9);

/**
 * Slide the shot along the camera's own up axis (no rotation) until the bottom of the keyboard
 * sits at `keysBottomFor(aspect)`. A wide fitted shot otherwise floats the keys mid-frame with an empty floor
 * below them (worst on tall phone screens).
 */
function seatKeyboard(rig: Rig, xLo: number, xHi: number, aspect: number, fovDeg: number): Rig {
  const tanHalf = Math.tan(((fovDeg / 2) * Math.PI) / 180);
  let r = rig;
  for (let k = 0; k < 6; k++) {
    const e = keyboardExtent(r, xLo, xHi, aspect, fovDeg);
    const err = e.yMin - keysBottomFor(aspect); // > 0: keys too high in the frame
    if (Math.abs(err) < 0.004) break;
    fitCam.position.copy(r.pos);
    fitCam.lookAt(r.target);
    fitCam.updateMatrixWorld();
    const up = new Vector3(0, 1, 0).applyQuaternion(fitCam.quaternion);
    const depth = r.pos.distanceTo(new Vector3((xLo + xHi) / 2, 0, KEYBOARD_BOX.zHi));
    const d = err * depth * tanHalf; // moving the camera up moves the scene down the frame
    r = { ...r, pos: r.pos.clone().addScaledVector(up, d), target: r.target.clone().addScaledVector(up, d) };
  }
  return r;
}

/**
 * The tightest shot of `rigFn` that shows every key from xLo to xHi in full, at any aspect ratio
 * (portrait phones, square, ultra-wide), with the keys seated near the bottom of the frame. Binary
 * search on the framed width: a wider shot moves the camera back, so the keyboard shrinks.
 */
export function fitKeyboard(rigFn: (i: RigInput) => Rig, xLo: number, xHi: number, aspect: number, fovDeg: number): Rig {
  const tanHalf = Math.tan(((fovDeg / 2) * Math.PI) / 180);
  const cx = (xLo + xHi) / 2;
  const span = xHi - xLo;
  const make = (width: number) => seatKeyboard(rigFn({ t: 0, cx, width, aspect, tanHalf }), xLo, xHi, aspect, fovDeg);
  const fits = (r: Rig) => {
    const e = keyboardExtent(r, xLo, xHi, aspect, fovDeg);
    return !e.behind && e.x <= FIT_MARGIN && e.y <= FIT_MARGIN;
  };
  let lo = span * 0.3;
  let hi = span * 2;
  while (!fits(make(hi)) && hi < span * 64) hi *= 2;
  for (let k = 0; k < 30; k++) {
    const mid = (lo + hi) / 2;
    if (fits(make(mid))) hi = mid;
    else lo = mid;
  }
  return make(hi);
}

type ShotKind = 'establish' | 'hero' | 'crane' | 'side' | 'macro' | 'orbit' | 'overhead' | 'pullback';

interface Shot {
  kind: ShotKind;
  start: number;
  end: number;
  /** -1 / +1: which side side/orbit shots favour */
  side: number;
}

const BODY_SHOTS: ShotKind[] = ['hero', 'crane', 'side', 'macro', 'orbit', 'overhead'];
const TRANSITION = 1.1;
const MIN_SHOT = 4;
const MAX_SHOT = 9;

/**
 * Cinematic director: cuts the song into shots on phrase boundaries (4–9 s each), picks a varied,
 * seeded sequence of camera moves, and cross-blends between shots. Deterministic per timeline.
 */
export class CinematicDirector {
  private readonly shots: Shot[] = [];

  constructor(tl: Timeline) {
    const { trimStart, trimEnd, firstNote, lastNote } = tl.meta;
    const cuts: number[] = [];
    let last = firstNote;
    const phraseStarts = tl.phrases.map((p) => p.start).filter((s) => s > firstNote + 0.5 && s < lastNote - 2);
    for (const s of phraseStarts) {
      while (s - last > MAX_SHOT) {
        last += MAX_SHOT * 0.75;
        cuts.push(last);
      }
      if (s - last >= MIN_SHOT) {
        cuts.push(s);
        last = s;
      }
    }
    while (lastNote - last > MAX_SHOT) {
      last += MAX_SHOT * 0.75;
      cuts.push(last);
    }

    if (firstNote - trimStart > 0.5) this.shots.push({ kind: 'establish', start: trimStart, end: firstNote, side: 1 });
    const bounds = [firstNote, ...cuts, lastNote + 0.5];
    let prev: ShotKind = 'establish';
    for (let i = 0; i < bounds.length - 1; i++) {
      // first musical shot is always the hero angle; then a seeded walk that never repeats
      let kind: ShotKind = i === 0 ? 'hero' : BODY_SHOTS[Math.floor(hash01(tl.seed, i * 7 + 1) * BODY_SHOTS.length)];
      if (kind === prev) kind = BODY_SHOTS[(BODY_SHOTS.indexOf(kind) + 1 + (i % 3)) % BODY_SHOTS.length];
      if (kind === prev) kind = 'hero';
      const side = hash01(tl.seed, i * 13 + 5) < 0.5 ? -1 : 1;
      this.shots.push({ kind, start: bounds[i], end: bounds[i + 1], side });
      prev = kind;
    }
    this.shots.push({ kind: 'pullback', start: lastNote + 0.5, end: Math.max(trimEnd, lastNote + 1.5), side: 1 });
  }

  /** shot list, for UI/debugging */
  get sequence(): { kind: string; start: number; end: number }[] {
    return this.shots.map(({ kind, start, end }) => ({ kind, start, end }));
  }

  rig(i: RigInput): Rig {
    let k = this.shots.findIndex((s) => i.t < s.end);
    if (k < 0) k = this.shots.length - 1;
    const shot = this.shots[k];
    const current = this.evaluate(shot, i);
    const blend = k > 0 ? ease((i.t - shot.start) / TRANSITION) : 1;
    if (blend >= 1) return current;
    const previous = this.evaluate(this.shots[k - 1], i);
    return {
      pos: previous.pos.lerp(current.pos, blend),
      target: previous.target.lerp(current.target, blend),
      fade: lerp(previous.fade, current.fade, blend),
      fadeLen: lerp(previous.fadeLen, current.fadeLen, blend),
    };
  }

  private evaluate(shot: Shot, i: RigInput): Rig {
    const u = Math.min(1.15, Math.max(0, (i.t - shot.start) / Math.max(0.5, shot.end - shot.start)));
    const e = ease(u);
    const portrait = portraitOf(i.aspect);
    const w = i.width * (portrait ? 0.78 : 1);
    let elevation = 0.4;
    let yaw = 0;
    let scale = 1;
    let tz = -5;
    switch (shot.kind) {
      case 'establish':
        elevation = lerp(0.95, 0.45, e);
        scale = lerp(1.9, 1.15, e);
        yaw = lerp(0.3, 0, e) * shot.side;
        tz = lerp(-12, -6, e);
        break;
      case 'hero':
        elevation = 0.24;
        scale = lerp(1.05, 0.9, e);
        tz = -7;
        break;
      case 'crane':
        elevation = lerp(1.0, 0.5, e);
        scale = lerp(1.35, 1.05, e);
        tz = -5;
        break;
      case 'side':
        elevation = 0.32;
        yaw = (0.62 + 0.1 * e) * shot.side;
        scale = 1.05;
        tz = -4;
        break;
      case 'macro':
        elevation = lerp(0.28, 0.36, e);
        yaw = 0.18 * shot.side;
        scale = 0.62;
        tz = -2.5;
        break;
      case 'orbit':
        elevation = 0.45;
        yaw = lerp(-0.5, 0.5, e) * shot.side;
        scale = 1.15;
        tz = -5;
        break;
      case 'overhead': {
        // bird's-eye framing that keeps the keys in shot, with a slow push-in
        const top = topdownRig({ ...i, width: i.width * lerp(1.25, 1.05, e) });
        return { ...top, fade: Math.max(top.fade, 30), fadeLen: 10 };
      }
      case 'pullback':
        elevation = lerp(0.45, 0.95, e);
        scale = lerp(1.1, 2.1, e);
        tz = -7;
        break;
    }
    if (portrait) {
      // tall frames: look closer to the keys and from a little higher, so the keyboard sits in the
      // middle band instead of leaving a wall of empty floor under it
      tz += 5;
      elevation += 0.1;
    }
    const target = new Vector3(i.cx, 0, tz);
    return { pos: orbit(target, w * scale, elevation, yaw, i.aspect, i.tanHalf), target, fade: 52, fadeLen: 20 };
  }
}
