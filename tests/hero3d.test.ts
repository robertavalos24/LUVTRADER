import { describe, it, expect, vi, afterEach } from "vitest";
import * as THREE from "three";
import {
  SpinMomentum,
  tileCountForWidth,
  pickTileSpecs,
  tileTooltip,
  tiltToParallax,
  parallaxFromPointer,
  rafThrottle,
  whenFontReady,
  watchContextLoss,
  pickTile,
  type TileSpec,
} from "../src/components/hero3dControls";

afterEach(() => {
  vi.useRealTimers();
});

describe("drag-to-spin with momentum", () => {
  it("turns the orbit while dragging", () => {
    const spin = new SpinMomentum({ radiansPerPx: 0.01 });
    spin.grab(100, 0);
    spin.drag(150, 16);
    expect(spin.angle).toBeCloseTo(0.5);
    expect(spin.dragDistance).toBe(50);
  });

  it("keeps gliding after a fling and slows to a stop", () => {
    const spin = new SpinMomentum({ radiansPerPx: 0.01, friction: 3 });
    spin.grab(0, 0);
    spin.drag(40, 16);
    spin.drag(80, 32);
    spin.release(40);
    expect(spin.velocity).toBeGreaterThan(0);
    const before = spin.angle;
    spin.step(0.1);
    expect(spin.angle).toBeGreaterThan(before);
    for (let i = 0; i < 200; i++) spin.step(0.05);
    expect(spin.velocity).toBe(0);
    expect(spin.moving).toBe(false);
  });

  it("does not fling when the finger was held still before release", () => {
    const spin = new SpinMomentum({ radiansPerPx: 0.01 });
    spin.grab(0, 0);
    spin.drag(80, 16);
    spin.release(400);
    expect(spin.velocity).toBe(0);
  });

  it("can release without momentum (reduced motion)", () => {
    const spin = new SpinMomentum({ radiansPerPx: 0.01 });
    spin.grab(0, 0);
    spin.drag(80, 16);
    spin.release(20, { momentum: false });
    expect(spin.velocity).toBe(0);
  });

  it("caps the fling speed", () => {
    const spin = new SpinMomentum({ radiansPerPx: 0.01, maxVelocity: 5 });
    spin.grab(0, 0);
    spin.drag(5000, 1);
    spin.release(2);
    expect(Math.abs(spin.velocity)).toBeLessThanOrEqual(5);
  });
});

describe("phone tilt", () => {
  it("is neutral at the baseline grip and clamps strong tilts", () => {
    expect(tiltToParallax(45, 0, 45)).toEqual({ x: 0, y: 0 });
    expect(tiltToParallax(45, 90, 45)).toEqual({ x: 1, y: 0 });
    expect(tiltToParallax(-30, -90, 45)).toEqual({ x: -1, y: -1 });
  });

  it("ignores events without orientation data", () => {
    expect(tiltToParallax(null, 10, 45)).toBeNull();
    expect(tiltToParallax(10, null, 45)).toBeNull();
  });
});

describe("parallax only follows the pointer inside the hero", () => {
  const rect = { left: 100, top: 50, width: 200, height: 100 };
  it("maps the hero rect to -1..1", () => {
    expect(parallaxFromPointer(rect, 200, 100)).toEqual({ x: 0, y: 0 });
    expect(parallaxFromPointer(rect, 100, 50)).toEqual({ x: -1, y: -1 });
  });
  it("returns null once the pointer is outside the hero", () => {
    expect(parallaxFromPointer(rect, 20, 100)).toBeNull();
    expect(parallaxFromPointer(rect, 200, 400)).toBeNull();
  });
});

describe("reduced-motion render throttle", () => {
  it("coalesces many requests into one render per frame", () => {
    const frames: FrameRequestCallback[] = [];
    const raf = (cb: FrameRequestCallback) => frames.push(cb);
    const render = vi.fn();
    const throttled = rafThrottle(render, raf, () => {});
    for (let i = 0; i < 25; i++) throttled.schedule();
    expect(frames).toHaveLength(1);
    frames.shift()!(0);
    expect(render).toHaveBeenCalledTimes(1);
    throttled.schedule();
    expect(frames).toHaveLength(1);
  });

  it("drops a pending render when cancelled", () => {
    const cancel = vi.fn();
    const throttled = rafThrottle(vi.fn(), () => 7, cancel);
    throttled.schedule();
    throttled.cancel();
    expect(cancel).toHaveBeenCalledWith(7);
  });
});

describe("tiles on narrow phones", () => {
  it("uses fewer tiles on narrow screens", () => {
    expect(tileCountForWidth(360)).toBe(6);
    expect(tileCountForWidth(1024)).toBe(8);
  });

  it("keeps a mix of shifts and days off in the compact set", () => {
    const specs = pickTileSpecs(6);
    expect(specs).toHaveLength(6);
    const labels = new Set(specs.map((s) => s.label));
    expect(labels).toEqual(new Set(["AM", "PM", "MID", "OFF"]));
  });
});

describe("tile tooltips", () => {
  it("describes working shifts and days off", () => {
    const am: TileSpec = { label: "AM", time: "05:00", color: "", ink: "" };
    const off: TileSpec = { label: "OFF", time: "Day off", color: "", ink: "" };
    expect(tileTooltip(am)).toBe("AM shift, starts 05:00");
    expect(tileTooltip(off)).toBe("Day off");
  });

  it("finds the tile under the pointer", () => {
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0, 0, 10);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const geo = new THREE.BoxGeometry(1, 1, 0.2);
    const left = new THREE.Mesh(geo);
    left.position.x = -2;
    const right = new THREE.Mesh(geo);
    right.position.x = 2;
    left.updateMatrixWorld();
    right.updateMatrixWorld();
    const centerOfRight = right.position.clone().project(camera);
    expect(pickTile(camera, { x: centerOfRight.x, y: centerOfRight.y }, [left, right])).toBe(1);
    expect(pickTile(camera, { x: 0, y: 0.9 }, [left, right])).toBeNull();
  });
});

describe("redraw labels after the font loads", () => {
  it("calls back once the font has loaded", async () => {
    const fonts = { load: vi.fn(() => Promise.resolve([{}])) };
    const cb = vi.fn();
    whenFontReady(fonts, "800 46px Inter", cb);
    await Promise.resolve();
    await Promise.resolve();
    expect(fonts.load).toHaveBeenCalledWith("800 46px Inter");
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("does nothing after the scene is torn down", async () => {
    const fonts = { load: () => Promise.resolve([{}]) };
    const cb = vi.fn();
    const cancel = whenFontReady(fonts, "800 46px Inter", cb);
    cancel();
    await Promise.resolve();
    await Promise.resolve();
    expect(cb).not.toHaveBeenCalled();
  });

  it("survives a missing font API or a failed load", async () => {
    const cb = vi.fn();
    expect(() => whenFontReady(undefined, "800 46px Inter", cb)).not.toThrow();
    whenFontReady({ load: () => Promise.reject(new Error("offline")) }, "800 46px Inter", cb);
    await Promise.resolve();
    await Promise.resolve();
    expect(cb).not.toHaveBeenCalled();
  });
});

describe("WebGL context loss", () => {
  const lose = (canvas: EventTarget) => {
    const ev = new Event("webglcontextlost", { cancelable: true });
    canvas.dispatchEvent(ev);
    return ev;
  };

  it("asks the browser to restore the context and rebuilds when it does", () => {
    vi.useFakeTimers();
    const canvas = new EventTarget();
    const onLost = vi.fn();
    const onRestored = vi.fn();
    const onGiveUp = vi.fn();
    watchContextLoss(canvas, { onLost, onRestored, onGiveUp, timeoutMs: 3000 });
    const ev = lose(canvas);
    expect(ev.defaultPrevented).toBe(true);
    expect(onLost).toHaveBeenCalledTimes(1);
    canvas.dispatchEvent(new Event("webglcontextrestored"));
    expect(onRestored).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(onGiveUp).not.toHaveBeenCalled();
  });

  it("falls back when the context never comes back", () => {
    vi.useFakeTimers();
    const canvas = new EventTarget();
    const onGiveUp = vi.fn();
    watchContextLoss(canvas, { onLost: () => {}, onRestored: () => {}, onGiveUp, timeoutMs: 3000 });
    lose(canvas);
    vi.advanceTimersByTime(2999);
    expect(onGiveUp).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onGiveUp).toHaveBeenCalledTimes(1);
  });

  it("stops listening once disposed", () => {
    vi.useFakeTimers();
    const canvas = new EventTarget();
    const onLost = vi.fn();
    const onGiveUp = vi.fn();
    const dispose = watchContextLoss(canvas, { onLost, onRestored: () => {}, onGiveUp, timeoutMs: 3000 });
    lose(canvas);
    dispose();
    vi.advanceTimersByTime(5000);
    lose(canvas);
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(onGiveUp).not.toHaveBeenCalled();
  });
});
