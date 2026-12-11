import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  SpinMomentum,
  parallaxFromPointer,
  pickTile,
  pickTileSpecs,
  rafThrottle,
  tileCountForWidth,
  tileTooltip,
  tiltToParallax,
  watchContextLoss,
  whenFontReady,
  type TileSpec,
} from "./hero3dControls";

/**
 * Interactive 3D hero scene for the landing screen.
 *
 * A glossy "swap" emblem (two arrows chasing each other around a ring) sits in
 * the middle of an orbit of floating shift tiles. Every few seconds two tiles
 * trade places along an arc — a literal picture of a shift trade. The camera
 * leans toward the pointer (or the phone's tilt) for a parallax feel, the
 * orbit can be dragged and flung, and tiles show a tooltip on hover or tap.
 *
 * Everything is drawn live with three.js (no image assets), so it also works
 * inside the single-file offline HTML export. If WebGL is unavailable, the
 * `fallback` node is rendered instead, and the same happens if the WebGL
 * context is lost and the browser does not give it back.
 */

const BRAND_BLUE = "#304CB2";
const BRAND_BLUE_DARK = "#192D74";
const BRAND_RED = "#F91124";
const BRAND_YELLOW = "#FFBF27";

const LABEL_FONT = "800 46px Inter";

function drawTileFace(canvas: HTMLCanvasElement, spec: TileSpec) {
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Pill with the shift class
  ctx.fillStyle = spec.ink;
  const pillW = 30 + spec.label.length * 22;
  roundRect(ctx, 22, 22, pillW, 40, 20);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 26px Inter, system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.fillText(spec.label, 37, 43);

  // Time text
  ctx.fillStyle = spec.ink;
  ctx.font = "800 46px Inter, system-ui, sans-serif";
  ctx.fillText(spec.time, 22, 112);
}

function makeTileFaceTexture(spec: TileSpec): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 160;
  drawTileFace(canvas, spec);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(25,45,116,0.35)");
  g.addColorStop(0.5, "rgba(25,45,116,0.12)");
  g.addColorStop(1, "rgba(25,45,116,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** A curved arrow following an arc of `sweep` radians on a circle of `radius`. */
function makeArcArrow(radius: number, sweep: number, color: string): THREE.Group {
  const group = new THREE.Group();
  const points: THREE.Vector3[] = [];
  const segments = 48;
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * sweep;
    points.push(new THREE.Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
  }
  const curve = new THREE.CatmullRomCurve3(points);
  const material = new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.25,
    roughness: 0.22,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
  });
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.16, 20, false), material);
  group.add(tube);

  // Round cap at the tail
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 16), material);
  cap.position.copy(points[0]);
  group.add(cap);

  // Cone head at the end, pointing along the tangent
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.62, 28), material);
  const end = points[points.length - 1];
  const tangent = curve.getTangent(1).normalize();
  head.position.copy(end).addScaledVector(tangent, 0.22);
  head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent);
  group.add(head);
  return group;
}

function supportsWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

interface Hero3DProps {
  className?: string;
  /** Rendered instead of the scene when WebGL is unavailable. */
  fallback?: React.ReactNode;
}


/** Give up on the scene after this many context losses in one page view. */
const MAX_CONTEXT_LOSSES = 3;
const TAP_SLOP_PX = 6;
const TAP_TOOLTIP_MS = 2500;

type OrientationPermission = { requestPermission?: () => Promise<"granted" | "denied"> };

export default function Hero3D({ className = "", fallback = null }: Hero3DProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  // Bumped to rebuild the whole scene, e.g. after a WebGL context restore.
  const [generation, setGeneration] = useState(0);
  const [tileCount, setTileCount] = useState(() =>
    typeof window === "undefined" ? 8 : tileCountForWidth(window.innerWidth),
  );
  const contextLosses = useRef(0);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    if (!supportsWebGL()) {
      setFailed(true);
      return;
    }
    const wantedCount = tileCountForWidth(mount.clientWidth || window.innerWidth);
    if (wantedCount !== tileCount) {
      setTileCount(wantedCount);
      return;
    }
    const specs = pickTileSpecs(tileCount);

    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.setAttribute("aria-hidden", "true");
    mount.appendChild(renderer.domElement);
    // Horizontal drags spin the orbit; vertical swipes still scroll the page.
    const prevTouchAction = mount.style.touchAction;
    mount.style.touchAction = "pan-y";

    // ---- Context loss: rebuild when the GPU comes back, else show fallback --
    let contextLost = false;
    const stopContextWatch = watchContextLoss(renderer.domElement, {
      onLost: () => {
        contextLost = true;
        cancelAnimationFrame(raf);
        contextLosses.current += 1;
        if (contextLosses.current > MAX_CONTEXT_LOSSES) setFailed(true);
      },
      onRestored: () => setGeneration((g) => g + 1),
      onGiveUp: () => setFailed(true),
      timeoutMs: 3000,
    });

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;

    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    camera.position.set(0, 0.6, 11);

    // Lights
    scene.add(new THREE.HemisphereLight("#ffffff", "#c7d2fe", 0.9));
    const key = new THREE.DirectionalLight("#ffffff", 1.6);
    key.position.set(4, 6, 8);
    scene.add(key);
    const rim = new THREE.PointLight(BRAND_YELLOW, 18, 20, 2);
    rim.position.set(-4, 2, -3);
    scene.add(rim);

    const world = new THREE.Group();
    scene.add(world);

    // ---- Central swap emblem ----------------------------------------------
    const emblem = new THREE.Group();
    emblem.scale.setScalar(0.82);
    world.add(emblem);

    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 1.55, 0.34, 64),
      new THREE.MeshPhysicalMaterial({
        color: "#ffffff",
        metalness: 0.1,
        roughness: 0.25,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
      }),
    );
    disc.rotation.x = Math.PI / 2;
    emblem.add(disc);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.72, 0.16, 24, 96),
      new THREE.MeshPhysicalMaterial({
        color: BRAND_BLUE_DARK,
        metalness: 0.55,
        roughness: 0.2,
        clearcoat: 1,
      }),
    );
    emblem.add(ring);

    const arrows = new THREE.Group();
    arrows.position.z = 0.28;
    const arrowA = makeArcArrow(1.02, Math.PI * 0.78, BRAND_BLUE);
    arrowA.rotation.z = Math.PI * 0.12;
    const arrowB = makeArcArrow(1.02, Math.PI * 0.78, BRAND_RED);
    arrowB.rotation.z = Math.PI * 1.12;
    arrows.add(arrowA, arrowB);
    emblem.add(arrows);

    // ---- Orbiting shift tiles ---------------------------------------------
    const tileGeometry = new RoundedBoxGeometry(1.5, 0.94, 0.24, 5, 0.12);
    const faceGeometry = new THREE.PlaneGeometry(1.34, 0.84);
    const tiles: {
      group: THREE.Group;
      spec: TileSpec;
      faceTex: THREE.CanvasTexture;
      slot: number;
      from: number;
      to: number;
      bob: number;
    }[] = [];
    const disposables: { dispose: () => void }[] = [tileGeometry, faceGeometry];

    const slotCount = specs.length;
    const orbitRadiusX = 4.6;
    const orbitRadiusZ = 2.3;
    const slotAngle = (slot: number) => (slot / slotCount) * Math.PI * 2;

    specs.forEach((spec, i) => {
      const group = new THREE.Group();
      const bodyMat = new THREE.MeshPhysicalMaterial({
        color: spec.color,
        roughness: 0.32,
        metalness: 0.05,
        clearcoat: 0.9,
        clearcoatRoughness: 0.15,
      });
      const body = new THREE.Mesh(tileGeometry, bodyMat);
      group.add(body);
      const faceTex = makeTileFaceTexture(spec);
      const faceMat = new THREE.MeshBasicMaterial({ map: faceTex, transparent: true });
      const face = new THREE.Mesh(faceGeometry, faceMat);
      face.position.z = 0.125;
      group.add(face);
      disposables.push(bodyMat, faceMat, faceTex);
      world.add(group);
      tiles.push({ group, spec, faceTex, slot: i, from: i, to: i, bob: Math.random() * Math.PI * 2 });
    });

    // Soft contact shadow under the whole composition
    const shadowTex = makeShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(11, 4.5), shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = -2.25;
    world.add(shadow);
    disposables.push(shadowTex, shadowMat, shadow.geometry);

    // ---- Swap choreography --------------------------------------------------
    const SWAP_EVERY = 2.6; // seconds between trades
    const SWAP_DURATION = 1.3;
    let swapStart = -Infinity;
    let swapPair: [number, number] | null = null;
    let nextSwapAt = 1.2;

    const startSwap = (t: number) => {
      // Trade a working shift for an OFF day when possible, like the app does.
      const offIdx = tiles.findIndex((tile) => tile.spec.label === "OFF" && Math.random() < 0.6);
      const a = offIdx >= 0 ? offIdx : Math.floor(Math.random() * tiles.length);
      let b = Math.floor(Math.random() * tiles.length);
      if (b === a) b = (a + 3) % tiles.length;
      tiles[a].from = tiles[a].slot;
      tiles[a].to = tiles[b].slot;
      tiles[b].from = tiles[b].slot;
      tiles[b].to = tiles[a].slot;
      swapPair = [a, b];
      swapStart = t;
    };

    const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

    const placeTile = (tile: (typeof tiles)[number], spin: number, t: number, lift: number) => {
      let angle: number;
      let progress = 1;
      if (tile.from !== tile.to && swapStart > -Infinity) {
        progress = Math.min(1, (t - swapStart) / SWAP_DURATION);
        const a0 = slotAngle(tile.from);
        let a1 = slotAngle(tile.to);
        // Take the short way around
        while (a1 - a0 > Math.PI) a1 -= Math.PI * 2;
        while (a1 - a0 < -Math.PI) a1 += Math.PI * 2;
        angle = a0 + (a1 - a0) * ease(progress);
      } else {
        angle = slotAngle(tile.slot);
      }
      angle += spin;
      const arcLift = Math.sin(progress * Math.PI) * lift;
      const x = Math.cos(angle) * orbitRadiusX;
      const z = Math.sin(angle) * orbitRadiusZ;
      const y = Math.sin(t * 1.1 + tile.bob) * 0.12 + arcLift + Math.sin(angle * 2) * 0.35;
      tile.group.position.set(x, y, z);
      // Face the camera-ish, with a gentle tilt that follows the orbit
      tile.group.rotation.set(-0.08 + arcLift * 0.15, -Math.cos(angle) * 0.35, Math.sin(t * 0.8 + tile.bob) * 0.05);
      const scale = 0.86 + (z / orbitRadiusZ + 1) * 0.09 + arcLift * 0.08;
      tile.group.scale.setScalar(scale);
    };

    // ---- Render loop (paused when off-screen, tab hidden or context lost) ---
    let visible = true;
    const clock = new THREE.Clock();
    let raf = 0;
    let elapsed = 0;
    const spinCtl = new SpinMomentum();
    const pointer = { x: 0, y: 0 };
    const look = { x: 0, y: 0 };

    const renderFrame = (t: number, dt: number) => {
      if (!reducedMotion) spinCtl.step(dt);
      const spin = (reducedMotion ? 0.35 : t * 0.08) + spinCtl.angle;

      if (!reducedMotion) {
        if (t >= nextSwapAt && !swapPair) startSwap(t);
        if (swapPair && t - swapStart >= SWAP_DURATION) {
          const [a, b] = swapPair;
          tiles[a].slot = tiles[a].to;
          tiles[b].slot = tiles[b].to;
          tiles[a].from = tiles[a].to;
          tiles[b].from = tiles[b].to;
          swapPair = null;
          nextSwapAt = t + SWAP_EVERY;
        }
      }

      tiles.forEach((tile) => placeTile(tile, spin, t, 1.1));

      // Emblem: arrows chase each other, the badge sways
      arrows.rotation.z = reducedMotion ? 0.3 : -t * 0.9;
      emblem.rotation.y = Math.sin(t * 0.6) * 0.35;
      emblem.rotation.x = Math.sin(t * 0.45) * 0.08;
      emblem.position.y = Math.sin(t * 0.9) * 0.08 + 0.1;

      // Parallax toward pointer / tilt
      const k = Math.min(1, dt * 4);
      look.x += (pointer.x - look.x) * k;
      look.y += (pointer.y - look.y) * k;
      world.rotation.y = look.x * 0.28;
      world.rotation.x = 0.12 + look.y * 0.12;

      renderer.render(scene, camera);
    };

    function loop() {
      cancelAnimationFrame(raf);
      if (!visible || document.hidden || contextLost) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      elapsed += dt;
      renderFrame(elapsed, dt);
      raf = requestAnimationFrame(loop);
    }

    // Reduced motion: no loop. Render on demand, at most once per frame.
    const onDemand = rafThrottle(() => {
      if (!visible || document.hidden || contextLost) return;
      renderFrame(1.5, 1);
    });
    const requestRender = () => {
      if (reducedMotion) onDemand.schedule();
    };

    const io = new IntersectionObserver(
      (entries) => {
        visible = entries.some((en) => en.isIntersecting);
        if (!visible) return;
        if (reducedMotion) requestRender();
        else loop();
      },
      { threshold: 0 },
    );
    io.observe(mount);

    const onVisibility = () => {
      if (document.hidden) return;
      clock.getDelta();
      if (reducedMotion) requestRender();
      else loop();
    };
    document.addEventListener("visibilitychange", onVisibility);

    // ---- Labels: redraw once Inter has loaded ------------------------------
    const cancelFontWait = whenFontReady(document.fonts, LABEL_FONT, () => {
      tiles.forEach((tile) => {
        drawTileFace(tile.faceTex.image as HTMLCanvasElement, tile.spec);
        tile.faceTex.needsUpdate = true;
      });
      requestRender();
    });

    // ---- Tooltips ----------------------------------------------------------
    const tip = tipRef.current;
    let tipTimer: ReturnType<typeof setTimeout> | undefined;
    let tipIndex: number | null = null;
    const hideTip = () => {
      clearTimeout(tipTimer);
      tipIndex = null;
      if (tip) tip.style.opacity = "0";
    };
    const tileAt = (clientX: number, clientY: number) => {
      const rect = mount.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const ndc = {
        x: ((clientX - rect.left) / rect.width) * 2 - 1,
        y: -(((clientY - rect.top) / rect.height) * 2 - 1),
      };
      return pickTile(
        camera,
        ndc,
        tiles.map((tl) => tl.group),
      );
    };
    const showTip = (index: number, clientX: number, clientY: number, autoHideMs?: number) => {
      if (!tip) return;
      const rect = mount.getBoundingClientRect();
      if (index !== tipIndex) tip.textContent = tileTooltip(tiles[index].spec);
      tipIndex = index;
      tip.style.left = `${clientX - rect.left}px`;
      tip.style.top = `${clientY - rect.top}px`;
      tip.style.opacity = "1";
      clearTimeout(tipTimer);
      if (autoHideMs) tipTimer = setTimeout(hideTip, autoHideMs);
    };

    // ---- Interaction: drag-to-spin, hover parallax, tap/hover tooltips ----
    let usingTilt = false;
    let tiltBaseline: number | null = null;
    const onOrientation = (e: DeviceOrientationEvent) => {
      if (tiltBaseline == null && e.beta != null) tiltBaseline = e.beta;
      const tilt = tiltToParallax(e.beta, e.gamma, tiltBaseline ?? 45);
      if (!tilt) return;
      usingTilt = true;
      pointer.x = tilt.x;
      pointer.y = tilt.y;
    };
    const onOrientationChange = () => {
      tiltBaseline = null;
    };
    const coarsePointer =
      typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    const canTilt = !reducedMotion && coarsePointer && typeof window.DeviceOrientationEvent !== "undefined";
    let tiltListening = false;
    const listenForTilt = () => {
      if (tiltListening) return;
      tiltListening = true;
      window.addEventListener("deviceorientation", onOrientation);
      window.addEventListener("orientationchange", onOrientationChange);
    };
    const orientationApi = (window.DeviceOrientationEvent ?? undefined) as unknown as
      | OrientationPermission
      | undefined;
    // iOS asks for motion permission, and only from inside a tap.
    const needsTiltPermission = canTilt && typeof orientationApi?.requestPermission === "function";
    let askedTiltPermission = false;
    if (canTilt && !needsTiltPermission) listenForTilt();

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      spinCtl.grab(e.clientX, e.timeStamp);
      try {
        mount.setPointerCapture(e.pointerId);
      } catch {
        /* pointer already gone */
      }
      mount.style.cursor = "grabbing";
    };
    const onPointerMove = (e: PointerEvent) => {
      if (spinCtl.dragging) {
        spinCtl.drag(e.clientX, e.timeStamp);
        if (spinCtl.dragDistance > TAP_SLOP_PX) hideTip();
        requestRender();
        return;
      }
      if (e.pointerType === "touch") return;
      const p = parallaxFromPointer(mount.getBoundingClientRect(), e.clientX, e.clientY);
      pointer.x = p?.x ?? 0;
      pointer.y = p?.y ?? 0;
      if (e.pointerType === "mouse") {
        const idx = tileAt(e.clientX, e.clientY);
        if (idx == null) hideTip();
        else showTip(idx, e.clientX, e.clientY);
      }
      requestRender();
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!spinCtl.dragging) return;
      const wasTap = spinCtl.dragDistance <= TAP_SLOP_PX;
      spinCtl.release(e.timeStamp, { momentum: !reducedMotion });
      mount.style.cursor = "";
      if (e.type === "pointerup" && wasTap && e.pointerType !== "mouse") {
        const idx = tileAt(e.clientX, e.clientY);
        if (idx == null) hideTip();
        else showTip(idx, e.clientX, e.clientY, TAP_TOOLTIP_MS);
      }
      if (e.type === "pointerup" && needsTiltPermission && !askedTiltPermission) {
        askedTiltPermission = true;
        orientationApi!
          .requestPermission!()
          .then((state) => {
            if (state === "granted") listenForTilt();
          })
          .catch(() => {});
      }
      requestRender();
    };
    const onPointerLeave = (e: PointerEvent) => {
      if (spinCtl.dragging) return;
      if (!usingTilt || e.pointerType !== "touch") {
        pointer.x = 0;
        pointer.y = 0;
      }
      if (e.pointerType === "mouse") hideTip();
      requestRender();
    };
    mount.addEventListener("pointerdown", onPointerDown);
    mount.addEventListener("pointermove", onPointerMove, { passive: true });
    mount.addEventListener("pointerup", onPointerUp);
    mount.addEventListener("pointercancel", onPointerUp);
    mount.addEventListener("pointerleave", onPointerLeave);

    // ---- Sizing --------------------------------------------------------------
    const resize = () => {
      const w = mount.clientWidth || 1;
      const h = mount.clientHeight || 1;
      if (tileCountForWidth(w) !== tileCount) {
        setTileCount(tileCountForWidth(w));
        return;
      }
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // Pull back on narrow screens so the whole orbit stays in frame
      camera.position.z = camera.aspect < 1 ? 17.5 : camera.aspect < 1.4 ? 14 : 12.5;
      camera.updateProjectionMatrix();
      requestRender();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(mount);
    resize();

    if (reducedMotion) renderFrame(1.5, 1);
    else loop();

    return () => {
      cancelAnimationFrame(raf);
      onDemand.cancel();
      cancelFontWait();
      clearTimeout(tipTimer);
      stopContextWatch();
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      mount.removeEventListener("pointerdown", onPointerDown);
      mount.removeEventListener("pointermove", onPointerMove);
      mount.removeEventListener("pointerup", onPointerUp);
      mount.removeEventListener("pointercancel", onPointerUp);
      mount.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("deviceorientation", onOrientation);
      window.removeEventListener("orientationchange", onOrientationChange);
      mount.style.cursor = "";
      mount.style.touchAction = prevTouchAction;
      if (tip) tip.style.opacity = "0";
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.geometry?.dispose();
          const mat = mesh.material as THREE.Material | THREE.Material[];
          (Array.isArray(mat) ? mat : [mat]).forEach((m) => m.dispose());
        }
      });
      disposables.forEach((d) => d.dispose());
      envTexture.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
    };
  }, [generation, tileCount]);

  if (failed) return <>{fallback}</>;

  return (
    <div
      ref={mountRef}
      className={className}
      role="img"
      aria-label="Animated 3D illustration of shift tiles trading places around the Shift Trading Optimizer emblem. Drag to spin."
    >
      <div
        ref={tipRef}
        aria-hidden="true"
        className="pointer-events-none absolute z-10 whitespace-nowrap rounded-full border border-white bg-white/90 px-3 py-1 text-[12px] font-bold text-swa-blue-dark shadow-md backdrop-blur-sm transition-opacity duration-150"
        style={{ opacity: 0, transform: "translate(-50%, calc(-100% - 14px))", left: 0, top: 0 }}
      />
    </div>
  );
}
