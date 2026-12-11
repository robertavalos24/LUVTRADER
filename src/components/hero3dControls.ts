import * as THREE from "three";

/**
 * Pure helpers behind the interactive 3D hero (Hero3D.tsx). Kept free of React
 * and of a live WebGL context so they can be unit-tested in Node.
 */

export type TileSpec = { label: string; time: string; color: string; ink: string };

export const TILE_SPECS: TileSpec[] = [
  { label: "AM", time: "05:00", color: "#DCE7FF", ink: "#192D74" },
  { label: "PM", time: "13:00", color: "#D1FADF", ink: "#065F46" },
  { label: "MID", time: "22:00", color: "#EDE4FF", ink: "#5B21B6" },
  { label: "OFF", time: "Day off", color: "#FFF3D1", ink: "#92400E" },
  { label: "AM", time: "06:00", color: "#DCE7FF", ink: "#192D74" },
  { label: "PM", time: "14:00", color: "#D1FADF", ink: "#065F46" },
  { label: "OFF", time: "Day off", color: "#FFF3D1", ink: "#92400E" },
  { label: "MID", time: "23:00", color: "#EDE4FF", ink: "#5B21B6" },
];

/** Hero widths below this (CSS px) get the compact orbit. */
export const NARROW_HERO_WIDTH = 480;

export function tileCountForWidth(width: number): number {
  return width < NARROW_HERO_WIDTH ? 6 : TILE_SPECS.length;
}

/** Compact set keeps every shift class plus a day off, so swaps still read. */
const COMPACT_ORDER = [0, 1, 3, 2, 5, 6];

export function pickTileSpecs(count: number): TileSpec[] {
  if (count >= TILE_SPECS.length) return TILE_SPECS;
  return COMPACT_ORDER.slice(0, count).map((i) => TILE_SPECS[i]);
}

export function tileTooltip(spec: TileSpec): string {
  if (spec.label === "OFF") return "Day off";
  return `${spec.label} shift, starts ${spec.time}`;
}

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/**
 * Drag-to-spin with momentum. Feed it pointer x positions (px) and timestamps
 * (ms); `angle` is the extra orbit rotation in radians.
 */
export class SpinMomentum {
  angle = 0;
  velocity = 0; // rad/s
  dragging = false;
  dragDistance = 0; // px moved since grab, to tell taps from drags
  private lastX = 0;
  private lastT = 0;
  private readonly radiansPerPx: number;
  private readonly friction: number;
  private readonly maxVelocity: number;

  constructor(opts: { radiansPerPx?: number; friction?: number; maxVelocity?: number } = {}) {
    this.radiansPerPx = opts.radiansPerPx ?? 0.012;
    this.friction = opts.friction ?? 2.2;
    this.maxVelocity = opts.maxVelocity ?? 7;
  }

  grab(x: number, tMs: number) {
    this.dragging = true;
    this.velocity = 0;
    this.dragDistance = 0;
    this.lastX = x;
    this.lastT = tMs;
  }

  drag(x: number, tMs: number) {
    if (!this.dragging) return;
    const dx = x - this.lastX;
    const delta = dx * this.radiansPerPx;
    this.angle += delta;
    this.dragDistance += Math.abs(dx);
    const dt = (tMs - this.lastT) / 1000;
    if (dt > 0) {
      const instant = delta / dt;
      this.velocity = this.clampV(this.velocity * 0.2 + instant * 0.8);
    }
    this.lastX = x;
    this.lastT = tMs;
  }

  release(tMs: number, opts: { momentum?: boolean } = {}) {
    if (!this.dragging) return;
    this.dragging = false;
    // Held still before letting go, or motion is reduced: no glide.
    if (opts.momentum === false || tMs - this.lastT > 100) this.velocity = 0;
  }

  step(dt: number) {
    if (this.dragging || this.velocity === 0) return;
    this.angle += this.velocity * dt;
    this.velocity *= Math.exp(-this.friction * dt);
    if (Math.abs(this.velocity) < 0.01) this.velocity = 0;
  }

  get moving(): boolean {
    return this.dragging || this.velocity !== 0;
  }

  private clampV(v: number) {
    return Math.max(-this.maxVelocity, Math.min(this.maxVelocity, v));
  }
}

/**
 * Device tilt -> parallax in -1..1. `beta` is front/back tilt, `gamma`
 * left/right (deviceorientation degrees); `baselineBeta` is how the phone was
 * held when we started listening.
 */
export function tiltToParallax(
  beta: number | null,
  gamma: number | null,
  baselineBeta: number,
): { x: number; y: number } | null {
  if (beta == null || gamma == null) return null;
  return { x: clamp1(gamma / 25) + 0, y: clamp1((beta - baselineBeta) / 25) + 0 };
}

/** Pointer -> parallax in -1..1, or null when the pointer is outside the hero. */
export function parallaxFromPointer(
  rect: { left: number; top: number; width: number; height: number },
  clientX: number,
  clientY: number,
): { x: number; y: number } | null {
  const inside =
    clientX >= rect.left &&
    clientX <= rect.left + rect.width &&
    clientY >= rect.top &&
    clientY <= rect.top + rect.height;
  if (!inside || rect.width <= 0 || rect.height <= 0) return null;
  return {
    x: ((clientX - rect.left) / rect.width) * 2 - 1,
    y: ((clientY - rect.top) / rect.height) * 2 - 1,
  };
}

/** Coalesce any number of render requests into at most one per frame. */
export function rafThrottle(
  fn: () => void,
  raf: (cb: FrameRequestCallback) => number = (cb) => requestAnimationFrame(cb),
  caf: (id: number) => void = (id) => cancelAnimationFrame(id),
) {
  let pending = false;
  let id = 0;
  return {
    schedule() {
      if (pending) return;
      pending = true;
      id = raf(() => {
        pending = false;
        fn();
      });
    },
    cancel() {
      if (pending) caf(id);
      pending = false;
    },
  };
}

/**
 * Run `cb` once `font` has loaded (e.g. "800 46px Inter"). Canvas text drawn
 * before a web font arrives uses the fallback font and never updates on its
 * own. Returns a cancel function.
 */
export function whenFontReady(
  fonts: { load: (font: string) => Promise<unknown> } | undefined,
  font: string,
  cb: () => void,
): () => void {
  let cancelled = false;
  if (!fonts || typeof fonts.load !== "function") return () => {};
  fonts.load(font).then(
    () => {
      if (!cancelled) cb();
    },
    () => {
      /* offline or blocked: keep the fallback-font labels */
    },
  );
  return () => {
    cancelled = true;
  };
}

/**
 * Handle WebGL context loss on `canvas`. Prevents the default so the browser
 * may restore the context, then calls `onRestored` (rebuild the scene) or,
 * if nothing comes back within `timeoutMs`, `onGiveUp` (show the fallback).
 */
export function watchContextLoss(
  canvas: EventTarget,
  handlers: { onLost: () => void; onRestored: () => void; onGiveUp: () => void; timeoutMs?: number },
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const onLost = (e: Event) => {
    e.preventDefault();
    handlers.onLost();
    clear();
    timer = setTimeout(() => {
      timer = undefined;
      handlers.onGiveUp();
    }, handlers.timeoutMs ?? 3000);
  };
  const onRestored = () => {
    clear();
    handlers.onRestored();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);
  return () => {
    clear();
    canvas.removeEventListener("webglcontextlost", onLost);
    canvas.removeEventListener("webglcontextrestored", onRestored);
  };
}

const raycaster = new THREE.Raycaster();
const ndcVec = new THREE.Vector2();

/** Index of the nearest object under `ndc` (-1..1 device coords), or null. */
export function pickTile(
  camera: THREE.Camera,
  ndc: { x: number; y: number },
  objects: THREE.Object3D[],
): number | null {
  ndcVec.set(ndc.x, ndc.y);
  raycaster.setFromCamera(ndcVec, camera);
  const hits = raycaster.intersectObjects(objects, true);
  if (hits.length === 0) return null;
  let obj: THREE.Object3D | null = hits[0].object;
  while (obj) {
    const idx = objects.indexOf(obj);
    if (idx >= 0) return idx;
    obj = obj.parent;
  }
  return null;
}
