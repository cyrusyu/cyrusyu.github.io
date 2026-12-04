import * as THREE from "three";
import { fetchTop, submitScore, qualifies, checkName, preloadFilter, LIMIT } from "./leaderboard.js";

/**
 * Summit Run: race the Miata up the mountain road against a Lexus LFA and a Tesla Model 3.
 *
 * Runs inside the page's 3D world (same renderer, terrain and car), so starting it costs
 * only this module. The track follows the route the page's tour drives. Throttle is
 * automatic; the player steers, brakes for hairpins (too fast and the car slides wide
 * into the snowbank), dodges boulders, collects boost orbs and fires the thrusters.
 *
 * World units are metres at the car's exaggerated scale (CAR_SCALE), so speeds shown to
 * the player are divided by it.
 */

const STEP = 4; // metres between track samples
const ROAD_HALF = 13; // drivable half-width where nothing narrows it
const ROAD_LIFT = 0.45; // road surface above the terrain facets
const CAR_HALF_WIDTH = 2.6;
const CAR_HALF_LENGTH = 6;
const START = 40; // metres along the route
const FINISH_MARGIN = 25; // the finish line sits this far before the summit point

const TUNING = {
  topSpeed: 96, // m/s, world scale
  boostSpeed: 142,
  accel: 24,
  boostAccel: 55,
  brake: 70,
  steer: 20, // lateral m/s at full lock
  grip: 62, // lateral m/s² before the car starts to slide wide
  slide: 0.32, // how fast the excess pushes the car outward
  boostTime: 2.2,
  boostCost: 1 / 3,
  orbValue: 0.2,
};

/** Both rivals race every time. */
export const RIVALS = {
  lfa: { name: "Lexus LFA", short: "LFA", top: 96, grip: 1.04, flip: false }, // quick and planted through the bends
  model3: { name: "Tesla Model 3", short: "Model 3", top: 88, grip: 0.96, flip: true, ludicrous: true }, // slower in turns; its model faces -Z
};

const css = (href) => new Promise((resolve) => {
  if (document.querySelector(`link[href="${href}"]`)) return resolve();
  const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href });
  link.onload = link.onerror = resolve;
  document.head.append(link);
});

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const formatTime = (seconds) => {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
};

/** Small seeded random, so the course is the same every run (it can be learned). */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Samples the route every STEP metres: centre, heading, signed curvature (left
 * positive), and how far the road may reach each side before a cameo's base.
 */
function buildTrack(play) {
  const { route, elevation, keepOut } = play;
  const length = route.length;
  const n = Math.floor(length / STEP) + 1;
  const x = new Float32Array(n);
  const z = new Float32Array(n);
  const hx = new Float32Array(n);
  const hz = new Float32Array(n);
  const curve = new Float32Array(n);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const p = new THREE.Vector3();
  for (let i = 0; i < n; i += 1) {
    route.pointAt((i * STEP) / length, p);
    x[i] = p.x;
    z[i] = p.z;
  }
  for (let i = 0; i < n; i += 1) {
    const a = Math.max(0, i - 2);
    const b = Math.min(n - 1, i + 2);
    const dx = x[b] - x[a];
    const dz = z[b] - z[a];
    const d = Math.hypot(dx, dz) || 1;
    hx[i] = dx / d;
    hz[i] = dz / d;
  }
  // Curvature from the heading change over ~40 m, then smoothed.
  const w = 5;
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const a = Math.max(0, i - w);
    const b = Math.min(n - 1, i + w);
    if (b === a) continue;
    // Left of heading (hx, hz) is (hz, -hx)... in three's x/z with y up, cross(up, h) = (hz, 0, -hx).
    const turn = Math.atan2(hx[a] * hz[b] - hz[a] * hx[b], hx[a] * hx[b] + hz[a] * hz[b]);
    raw[i] = -turn / ((b - a) * STEP);
  }
  for (let i = 0; i < n; i += 1) {
    let sum = 0;
    let count = 0;
    for (let k = -3; k <= 3; k += 1) {
      const j = i + k;
      if (j < 0 || j >= n) continue;
      sum += raw[j];
      count += 1;
    }
    curve[i] = sum / count;
  }
  // How far the road may reach each side: up to ROAD_HALF, stopping 3 m short of a base.
  for (let i = 0; i < n; i += 1) {
    const sx = hz[i];
    const sz = -hx[i];
    for (const [side, out] of [[1, left], [-1, right]]) {
      let reach = ROAD_HALF;
      for (let d = 1; d <= ROAD_HALF + 3; d += 1) {
        if (keepOut(x[i] + sx * side * d, z[i] + sz * side * d)) {
          reach = Math.min(ROAD_HALF, d - 3);
          break;
        }
      }
      out[i] = Math.max(4.5, reach);
    }
  }
  // Ease the edges in and out over ~40 m so the road narrows smoothly past a base.
  for (const edge of [left, right]) {
    const copy = Float32Array.from(edge);
    for (let i = 0; i < n; i += 1) {
      let m = copy[i];
      for (let k = -10; k <= 10; k += 1) {
        const j = i + k;
        if (j >= 0 && j < n) m = Math.min(m, copy[j] + Math.abs(k) * 0.9);
      }
      edge[i] = m;
    }
  }

  const sample = (s, out) => {
    const f = Math.min(n - 1.001, Math.max(0, s / STEP));
    const i = Math.floor(f);
    const t = f - i;
    out.x = x[i] + (x[i + 1] - x[i]) * t;
    out.z = z[i] + (z[i + 1] - z[i]) * t;
    let dx = hx[i] + (hx[i + 1] - hx[i]) * t;
    let dz = hz[i] + (hz[i + 1] - hz[i]) * t;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d;
    dz /= d;
    out.hx = dx;
    out.hz = dz;
    out.sx = dz; // left of the heading
    out.sz = -dx;
    out.curve = curve[i] + (curve[i + 1] - curve[i]) * t;
    out.left = left[i] + (left[i + 1] - left[i]) * t;
    out.right = right[i] + (right[i + 1] - right[i]) * t;
    return out;
  };
  /** The tightest curve (absolute) over the next `ahead` metres. */
  const tightest = (s, ahead) => {
    let m = 0;
    for (let d = 0; d <= ahead; d += STEP) {
      const i = Math.min(n - 1, Math.floor((s + d) / STEP));
      m = Math.max(m, Math.abs(curve[i]));
    }
    return m;
  };
  return { length, n, x, z, hx, hz, curve, left, right, sample, tightest, elevation };
}

/** The road surface: packed snow with darker wheel tracks and white snowbanks, following the facets. */
function buildRoad(track) {
  const { n, x, z, hx, hz, left, right, elevation } = track;
  // Columns across the road (negative = right of the heading), with height above the ground.
  const columns = (l, r) => [
    [-(r + 2.8), 0.05, "#e9eff6"],
    [-(r + 1.2), 1.4, "#f4f8fc"],
    [-r, ROAD_LIFT, "#aebdcc"],
    [-r * 0.5, ROAD_LIFT, "#c3cfdb"],
    [-r * 0.25, ROAD_LIFT, "#b3c1cf"],
    [0, ROAD_LIFT, "#c9d4df"],
    [l * 0.25, ROAD_LIFT, "#b3c1cf"],
    [l * 0.5, ROAD_LIFT, "#c3cfdb"],
    [l, ROAD_LIFT, "#aebdcc"],
    [l + 1.2, 1.4, "#f4f8fc"],
    [l + 2.8, 0.05, "#e9eff6"],
  ];
  const cols = 11;
  const positions = new Float32Array(n * cols * 3);
  const colours = new Float32Array(n * cols * 3);
  const c = new THREE.Color();
  for (let i = 0; i < n; i += 1) {
    const sx = hz[i];
    const sz = -hx[i];
    columns(left[i], right[i]).forEach(([offset, lift, hex], k) => {
      const px = x[i] + sx * offset;
      const pz = z[i] + sz * offset;
      const o = (i * cols + k) * 3;
      positions[o] = px;
      positions[o + 1] = elevation(px, pz) + lift;
      positions[o + 2] = pz;
      c.set(hex);
      colours[o] = c.r;
      colours[o + 1] = c.g;
      colours[o + 2] = c.b;
    });
  }
  const index = [];
  for (let i = 0; i < n - 1; i += 1) {
    for (let k = 0; k < cols - 1; k += 1) {
      const a = i * cols + k;
      const b = a + cols;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }));
  mesh.receiveShadow = true;
  return mesh;
}

/** Boulders, boost orbs and orange snow poles along the road, laid out from a fixed seed. */
function buildCourse(track) {
  const random = seeded(7);
  const rocks = [];
  const orbs = [];
  const probe = {};
  for (let s = 380; s < track.length - 300; s += 140 + random() * 120) {
    track.sample(s, probe);
    if (probe.left < 9 || probe.right < 9) continue; // keep the squeezes past the bases clear
    const span = Math.min(probe.left, probe.right) - 4;
    const count = random() < 0.25 ? 2 : 1;
    for (let k = 0; k < count; k += 1) {
      rocks.push({ s: s + k * 26, x: (random() * 2 - 1) * span, r: 2.6 + random() * 1.2 });
    }
  }
  for (let s = 260; s < track.length - 200; s += 190 + random() * 110) {
    track.sample(s, probe);
    const span = Math.min(probe.left, probe.right) - 3;
    const start = (random() * 2 - 1) * span;
    const end = (random() * 2 - 1) * span;
    for (let k = 0; k < 5; k += 1) {
      const os = s + k * 14;
      if (rocks.some((r) => Math.abs(r.s - os) < 14)) continue;
      orbs.push({ s: os, x: start + ((end - start) * k) / 4, taken: false });
    }
  }
  return { rocks, orbs };
}

/**
 * Starts the game. Returns when the player leaves it.
 * @param {Object} options
 * @param {ReturnType<import("../scene/world.js").createWorld> extends Promise<infer W> ? W : never} options.world
 * @param {{ stop(): void, start(): void } | null} options.lenis
 * @param {{ company: string }[]} options.stops  The road stops, in order (checkpoints).
 * @param {{ lfa: Object, model3: Object }} options.models  Cameo entries from data/jobs.js for the rivals.
 * @param {HTMLElement} [options.returnFocus]
 */
export async function startGame({ world, lenis, stops, models, returnFocus }) {
  const play = world.play;
  const { scene, camera, car, thrusters, carScale } = play;
  const touch = window.matchMedia("(pointer: coarse)").matches;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  await css(`css/game.css${new URL(import.meta.url).search}`); // same release version as this module

  // ---------- Track, road and course ----------
  const track = buildTrack(play);
  const road = buildRoad(track);
  const { rocks, orbs } = buildCourse(track);
  const finish = track.length - FINISH_MARGIN;
  const course = new THREE.Group();
  course.add(road);

  const pose = {};
  const rockMesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ color: "#5d6774", flatShading: true, roughness: 0.95 }),
    rocks.length,
  );
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v3 = new THREE.Vector3();
  const scale = new THREE.Vector3();
  rocks.forEach((rock, k) => {
    track.sample(rock.s, pose);
    const px = pose.x + pose.sx * rock.x;
    const pz = pose.z + pose.sz * rock.x;
    q.setFromEuler(new THREE.Euler(k * 1.7, k * 2.3, k * 0.9));
    m4.compose(v3.set(px, track.elevation(px, pz) + ROAD_LIFT + rock.r * 0.55, pz), q, scale.set(rock.r * 1.15, rock.r * 0.9, rock.r));
    rockMesh.setMatrixAt(k, m4);
  });
  rockMesh.castShadow = true;
  course.add(rockMesh);

  const orbMesh = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(1.3, 0),
    new THREE.MeshStandardMaterial({ color: "#ffb347", emissive: "#ff5a1f", emissiveIntensity: 1.6, flatShading: true }),
    orbs.length,
  );
  orbs.forEach((orb) => {
    track.sample(orb.s, pose);
    orb.px = pose.x + pose.sx * orb.x;
    orb.pz = pose.z + pose.sz * orb.x;
    orb.py = track.elevation(orb.px, orb.pz) + ROAD_LIFT + 3.2;
  });
  course.add(orbMesh);

  // Orange snow poles along both edges, for a sense of speed.
  const poles = [];
  for (let s = 0; s < track.length; s += 45) {
    track.sample(s, pose);
    for (const side of [1, -1]) {
      const reach = (side > 0 ? pose.left : pose.right) + 2;
      const px = pose.x + pose.sx * side * reach;
      const pz = pose.z + pose.sz * side * reach;
      if (play.keepOut(px, pz)) continue;
      poles.push([px, track.elevation(px, pz), pz]);
    }
  }
  const poleMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.22, 0.22, 5, 6).translate(0, 2.5, 0),
    new THREE.MeshStandardMaterial({ color: "#ff5a1f", roughness: 0.6 }),
    poles.length,
  );
  poles.forEach(([px, py, pz], k) => poleMesh.setMatrixAt(k, m4.makeTranslation(px, py, pz)));
  course.add(poleMesh);

  // Start and finish lines: a checkered strip across the road; a banner over the finish.
  const checker = (() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 128, height: 16 });
    const g = canvas.getContext("2d");
    for (let i = 0; i < 16; i += 1) for (let j = 0; j < 2; j += 1) {
      g.fillStyle = (i + j) % 2 ? "#0b1a2a" : "#ffffff";
      g.fillRect(i * 8, j * 8, 8, 8);
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  })();
  const line = (s) => {
    track.sample(s, pose);
    const width = pose.left + pose.right;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, 3),
      new THREE.MeshBasicMaterial({ map: checker, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    const mid = (pose.left - pose.right) / 2;
    const px = pose.x + pose.sx * mid;
    const pz = pose.z + pose.sz * mid;
    mesh.position.set(px, track.elevation(px, pz) + ROAD_LIFT + 0.08, pz);
    mesh.rotation.set(-Math.PI / 2, 0, Math.atan2(pose.hx, pose.hz));
    return mesh;
  };
  course.add(line(START + 14), line(finish));
  {
    track.sample(finish, pose);
    const banner = new THREE.Group();
    const postMaterial = new THREE.MeshStandardMaterial({ color: "#3b3f44", roughness: 0.6 });
    for (const [side, reach] of [[1, pose.left + 1.5], [-1, pose.right + 1.5]]) {
      const px = pose.x + pose.sx * side * reach;
      const pz = pose.z + pose.sz * side * reach;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 12, 8).translate(0, 6, 0), postMaterial);
      post.position.set(px, track.elevation(px, pz), pz);
      banner.add(post);
    }
    const width = pose.left + pose.right + 3;
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(width, 2.4), new THREE.MeshBasicMaterial({ map: checker, side: THREE.DoubleSide }));
    const mid = (pose.left - pose.right) / 2;
    const px = pose.x + pose.sx * mid;
    const pz = pose.z + pose.sz * mid;
    cloth.position.set(px, track.elevation(px, pz) + 10.5, pz);
    cloth.rotation.y = Math.atan2(pose.sx, pose.sz) + Math.PI / 2;
    banner.add(cloth);
    course.add(banner);
  }
  scene.add(course);

  // ---------- HUD and screens ----------
  const root = el("div", "game");
  root.setAttribute("role", "application");
  root.setAttribute("aria-label", "Summit Run, a racing game");
  const hud = el("div", "game__hud");
  const place = el("div", "game__place", "1st");
  const clock = el("div", "game__clock", "0:00.00");
  const progress = el("div", "game__progress");
  const meYou = el("span", "game__dot game__dot--you");
  const rivalDots = Object.fromEntries(Object.keys(RIVALS).map((key) => [key, el("span", `game__dot game__dot--${key}`)]));
  progress.append(...Object.values(rivalDots), meYou);
  stops.forEach((_, i) => {
    const tick = el("span", "game__tick");
    tick.style.left = `${(play.stations[i] * track.length / finish) * 100}%`;
    progress.append(tick);
  });
  const speed = el("div", "game__speed");
  const speedValue = el("strong", "", "0");
  speed.append(speedValue, el("span", "", "km/h"));
  const boostBar = el("div", "game__boost");
  const boostFill = el("span", "game__boost-fill");
  boostBar.append(boostFill, el("span", "game__boost-label", "Boost"));
  const pause = el("button", "game__pause", "❚❚");
  pause.type = "button";
  pause.setAttribute("aria-label", "Pause");
  const toast = el("div", "game__toast");
  toast.setAttribute("aria-live", "polite");
  const count = el("div", "game__count");
  hud.append(place, clock, progress, pause, speed, boostBar, toast, count);

  const controls = el("div", "game__controls");
  const button = (label, key, className) => {
    const b = el("button", `game__btn ${className}`, label);
    b.type = "button";
    b.dataset.key = key;
    return b;
  };
  const steerLeft = button("◀", "left", "game__btn--left");
  const steerRight = button("▶", "right", "game__btn--right");
  steerLeft.setAttribute("aria-label", "Steer left");
  steerRight.setAttribute("aria-label", "Steer right");
  const brakeButton = button("Brake", "brake", "game__btn--brake");
  const boostButton = button("Boost", "boost", "game__btn--boost");
  controls.append(steerLeft, steerRight, brakeButton, boostButton);

  const panel = el("div", "game__panel glass");
  root.append(hud, controls, panel);
  document.body.append(root);
  root.classList.toggle("is-touch", touch);

  // ---------- Input ----------
  const input = { left: false, right: false, brake: false, boost: false };
  const keys = {
    ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
    ArrowDown: "brake", KeyS: "brake", ShiftLeft: "brake", ShiftRight: "brake",
    Space: "boost", ArrowUp: "boost", KeyW: "boost",
  };
  const onKey = (down) => (event) => {
    if (event.code === "Escape" && down) {
      if (state === "racing") setPaused(true);
      else if (state === "paused") setPaused(false);
      return;
    }
    const primary = panel.hidden ? null : panel.querySelector("[data-primary]");
    if (event.code === "Enter" && down && primary && !(document.activeElement instanceof HTMLButtonElement)) {
      primary.click();
      event.preventDefault();
      return;
    }
    const action = keys[event.code];
    if (!action || (state !== "racing" && state !== "countdown")) return;
    event.preventDefault();
    input[action] = down;
  };
  const keyDown = onKey(true);
  const keyUp = onKey(false);
  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  for (const b of [steerLeft, steerRight, brakeButton, boostButton]) {
    const set = (down) => (event) => {
      event.preventDefault();
      input[b.dataset.key] = down;
      b.classList.toggle("is-down", down);
    };
    b.addEventListener("pointerdown", (event) => {
      b.setPointerCapture?.(event.pointerId);
      set(true)(event);
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(type, set(false));
    b.addEventListener("contextmenu", (event) => event.preventDefault());
  }
  pause.addEventListener("click", () => setPaused(true));
  const onVisibility = () => {
    if (document.hidden && state === "racing") setPaused(true);
  };
  document.addEventListener("visibilitychange", onVisibility);

  // ---------- Lock the page ----------
  const html = document.documentElement;
  html.classList.add("is-playing");
  lenis?.stop();

  // ---------- Race state ----------
  let state = "menu"; // menu | countdown | racing | paused | finished
  let time = 0;
  let countdown = 0;
  let shake = 0;
  let toastTime = 0;
  let nextCheckpoint = 0;
  let puff = 0;
  let playerFinish = null;
  let recordChecked = false;
  let board = null; // this race's leaderboard block, kept across results() redraws
  let newRecord = false;
  // The grid: both rivals start a car length ahead, so the race opens with a chase.
  const GRID = { you: { s: START, x: 0 }, lfa: { s: START + 16, x: -6.5 }, model3: { s: START + 16, x: 6.5 } };
  const you = { s: START, x: 0, v: 0, vx: 0, boost: 0, boosting: 0, hit: 0, slide: 0 };
  const rivals = Object.entries(RIVALS).map(([key, info]) => ({
    key, info, object: null, size: new THREE.Vector3(5, 4, 13),
    s: 0, x: 0, v: 0, boosting: 0, ludicrousIn: 0, lane: 0, finish: null,
  }));
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  const look = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const nozzle = new THREE.Vector3();
  const puffDir = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let cameraReady = false;

  const BEST_KEY = "summit-run:best";
  const best = () => {
    try {
      return Number(localStorage.getItem(BEST_KEY)) || null;
    } catch {
      return null;
    }
  };
  const saveBest = (value) => {
    try {
      localStorage.setItem(BEST_KEY, String(value));
    } catch {
      /* private mode: no saved times */
    }
  };

  function showToast(text) {
    toast.textContent = text;
    toast.classList.add("is-on");
    toastTime = 1.8;
  }

  let rivalsLoaded = null;
  /** Borrows both rivals' models from the page's cameos (shared geometry, nothing new to download). */
  const loadRivals = () => (rivalsLoaded ??= Promise.all(rivals.map(async (rival) => {
    rival.object = await play.vehicle(models[rival.key]);
    if (rival.object.userData.size) rival.size.copy(rival.object.userData.size);
    course.add(rival.object);
  })));

  function reset() {
    Object.assign(you, { ...GRID.you, v: 0, vx: 0, boost: 0, boosting: 0, hit: 0, slide: 0 });
    for (const rival of rivals) {
      Object.assign(rival, { ...GRID[rival.key], v: 0, boosting: 0, ludicrousIn: 6 + Math.random() * 4, finish: null });
      rival.lane = rival.x;
    }
    for (const orb of orbs) orb.taken = false;
    time = 0;
    nextCheckpoint = 0;
    playerFinish = null;
    recordChecked = false;
    board = null;
    newRecord = false;
    cameraReady = false;
  }
  reset();

  // ---------- Screens ----------
  function menu() {
    preloadFilter(); // the name check is ready by the finish line
    state = "menu";
    panel.replaceChildren();
    panel.hidden = false;
    hud.classList.remove("is-on");
    controls.classList.remove("is-on");
    panel.append(el("p", "kicker", "Arcade · Route 01"), el("h2", "game__title", "Summit Run"));
    panel.append(el("p", "game__lede", "Race the Miata from the trailhead to the summit, past every stop on the trail. Brake for the hairpins, dodge the boulders, grab orange orbs to charge the thrusters."));
    const record = best();
    if (record) panel.append(el("p", "game__record", `Your best: ${formatTime(record)}`));
    panel.append(el("p", "game__keys", touch
      ? "Hold ◀ ▶ to steer · Brake for hairpins · Boost when charged"
      : "← → or A D to steer · ↓ or S to brake · Space to boost · Esc to pause"));
    const actions = el("div", "game__actions");
    const go = el("button", "game__primary", "Start race");
    go.type = "button";
    go.dataset.primary = "";
    go.addEventListener("click", async () => {
      go.disabled = true;
      await loadRivals();
      begin();
    });
    const leave = el("button", "game__secondary", "Back to site");
    leave.type = "button";
    leave.addEventListener("click", exit);
    actions.append(go, leave);
    panel.append(actions);
    go.focus({ preventScroll: true });
  }

  function begin() {
    reset();
    panel.hidden = true;
    hud.classList.add("is-on");
    controls.classList.add("is-on");
    state = "countdown";
    countdown = 3.2;
  }

  function setPaused(on) {
    if (on && state === "racing") {
      state = "paused";
      for (const k in input) input[k] = false;
      panel.replaceChildren(el("h2", "game__title", "Paused"));
      const actions = el("div", "game__actions");
      const resume = el("button", "game__primary", "Resume");
      resume.type = "button";
      resume.dataset.primary = "";
      resume.addEventListener("click", () => setPaused(false));
      const restart = el("button", "game__secondary", "Restart");
      restart.type = "button";
      restart.addEventListener("click", begin);
      const leave = el("button", "game__secondary", "Back to site");
      leave.type = "button";
      leave.addEventListener("click", exit);
      actions.append(resume, restart, leave);
      panel.append(actions);
      panel.hidden = false;
      resume.focus({ preventScroll: true });
    } else if (!on && state === "paused") {
      panel.hidden = true;
      state = "racing";
    }
  }

  const ORDINALS = ["1st", "2nd", "3rd"];
  /** Your position: rivals that finished before you, or (while racing) are further up the road. */
  function rank() {
    return 1 + rivals.filter((r) => (playerFinish !== null
      ? r.finish !== null && r.finish < playerFinish
      : r.finish !== null || r.s > you.s)).length;
  }

  function results() {
    state = "finished";
    const position = rank();
    if (!recordChecked) {
      const previous = best();
      newRecord = !previous || playerFinish < previous;
      if (newRecord) saveBest(playerFinish);
      recordChecked = true;
    }
    const winner = position === 1 ? null : rivals.filter((r) => r.finish !== null).sort((a, b) => a.finish - b.finish)[0];
    panel.replaceChildren();
    panel.append(el("p", "kicker", winner ? `The ${winner.info.short} got there first` : "Summit reached first"));
    panel.append(el("h2", "game__title", position === 1 ? "You win!" : `${ORDINALS[position - 1]} place`));
    // Finishing order: finished cars by time, then anyone still climbing by distance.
    const field = [{ name: "You (Miata)", finish: playerFinish, s: finish, you: true }, ...rivals.map((r) => ({ name: r.info.name, finish: r.finish, s: r.s }))]
      .sort((a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || b.s - a.s);
    const standings = el("ol", "game__standings");
    for (const car of field) {
      const item = el("li", car.you ? "is-you" : "");
      item.append(el("span", "", car.name), el("span", "game__time", car.finish !== null ? formatTime(car.finish) : "still climbing"));
      standings.append(item);
    }
    panel.append(standings);
    panel.append(el("p", "game__record", newRecord ? `New best: ${formatTime(playerFinish)}` : `Your best: ${formatTime(best())}`));
    // Rivals finishing redraw this screen: keep the board (and anything typed) as it is.
    const typing = board?.contains(document.activeElement) ? document.activeElement : null;
    board ??= leaderboardBlock(Math.round(playerFinish * 100) * 10); // hundredths, as shown
    panel.append(board);
    const actions = el("div", "game__actions");
    const again = el("button", "game__primary", "Race again");
    again.type = "button";
    again.dataset.primary = "";
    again.addEventListener("click", begin);
    const leave = el("button", "game__secondary", "Back to site");
    leave.type = "button";
    leave.addEventListener("click", exit);
    actions.append(again, leave);
    panel.append(actions);
    panel.hidden = false;
    controls.classList.remove("is-on");
    (typing ?? again).focus({ preventScroll: true });
  }

  /** The all-time top 5, with a name box when this run makes the cut. */
  function leaderboardBlock(timeMs) {
    const block = el("section", "game__board");
    block.setAttribute("aria-label", "Leaderboard");
    const list = el("ol", "game__standings game__top");
    const status = el("p", "game__board-status", "Loading leaderboard…");
    status.setAttribute("aria-live", "polite");
    block.append(el("p", "kicker", `Leaderboard · Top ${LIMIT} ever`), list, status);
    const show = (top, mine = null) => {
      list.replaceChildren(...top.map((entry) => {
        const item = el("li", mine && entry.name === mine.name && entry.time_ms === mine.time_ms ? "is-you" : "");
        item.append(el("span", "", entry.name), el("span", "game__time", formatTime(entry.time_ms / 1000)));
        return item;
      }));
    };
    fetchTop().then((top) => {
      show(top);
      status.textContent = "";
      if (!qualifies(top, timeMs)) return;
      status.textContent = `${formatTime(timeMs / 1000)} makes the top ${LIMIT}! Add your name:`;
      const form = el("form", "game__name");
      const input = el("input", "game__name-input");
      Object.assign(input, { type: "text", maxLength: 16, placeholder: "Your name", autocomplete: "nickname", spellcheck: false });
      input.setAttribute("aria-label", "Your name for the leaderboard");
      // Typing must not reach the game's keys (Enter would start another race).
      input.addEventListener("keydown", (event) => event.stopPropagation());
      input.addEventListener("keyup", (event) => event.stopPropagation());
      const save = el("button", "game__primary", "Save");
      save.type = "submit";
      form.append(input, save);
      block.append(form);
      input.focus({ preventScroll: true });
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        save.disabled = input.disabled = true;
        const name = input.value.trim().replace(/\s+/g, " ");
        const problem = await checkName(name);
        if (problem) {
          status.textContent = problem;
          save.disabled = input.disabled = false;
          input.focus({ preventScroll: true });
          return;
        }
        try {
          show(await submitScore(name, timeMs), { name, time_ms: timeMs });
          form.remove();
          status.textContent = "Saved. You're on the board!";
        } catch (error) {
          status.textContent = error.message;
          save.disabled = input.disabled = false;
        }
      });
    }).catch(() => {
      status.textContent = "Leaderboard unavailable right now.";
    });
    return block;
  }

  // ---------- Simulation ----------
  function drive(dt) {
    track.sample(you.s, pose);
    const top = you.boosting > 0 ? TUNING.boostSpeed : TUNING.topSpeed;
    if (input.brake) you.v = Math.max(18, you.v - TUNING.brake * dt);
    else if (you.v < top) you.v = Math.min(top, you.v + (you.boosting > 0 ? TUNING.boostAccel : TUNING.accel) * dt);
    else you.v = Math.max(top, you.v - 30 * dt);
    if (input.boost && you.boosting <= 0 && you.boost >= TUNING.boostCost - 1e-6) {
      you.boost -= TUNING.boostCost;
      you.boosting = TUNING.boostTime;
      showToast("Thrusters!");
    }
    you.boosting = Math.max(0, you.boosting - dt);

    // Steering, and sliding wide when the corner asks for more grip than the tyres have.
    const steer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    you.vx += (steer * TUNING.steer - you.vx) * Math.min(1, dt * 9);
    const excess = you.v * you.v * Math.abs(pose.curve) - TUNING.grip;
    you.slide = Math.max(0, excess);
    const drift = excess > 0 ? -Math.sign(pose.curve) * excess * TUNING.slide : 0;
    you.x += (you.vx + drift) * dt;

    // Snowbanks: the edge of the road scrubs speed off.
    const maxLeft = pose.left - CAR_HALF_WIDTH;
    const maxRight = pose.right - CAR_HALF_WIDTH;
    let scraping = false;
    if (you.x > maxLeft || you.x < -maxRight) {
      you.x = Math.min(maxLeft, Math.max(-maxRight, you.x));
      you.v = Math.max(22, you.v * (1 - 1.6 * dt));
      scraping = true;
    }
    you.s += you.v * dt;
    you.hit = Math.max(0, you.hit - dt);

    // Boulders.
    if (you.hit <= 0) {
      for (const rock of rocks) {
        if (Math.abs(rock.s - you.s) > rock.r + CAR_HALF_LENGTH) continue;
        if (Math.abs(rock.x - you.x) < rock.r + CAR_HALF_WIDTH - 0.6) {
          you.v *= 0.38;
          you.hit = 0.9;
          shake = 0.5;
          showToast("Boulder!");
          if (navigator.vibrate && navigator.userActivation?.hasBeenActive && touch) navigator.vibrate(40);
          break;
        }
      }
    }
    // Orbs.
    for (const orb of orbs) {
      if (orb.taken || Math.abs(orb.s - you.s) > 6 || Math.abs(orb.x - you.x) > 4) continue;
      orb.taken = true;
      you.boost = Math.min(1, you.boost + TUNING.orbValue);
    }
    return { scraping };
  }

  function rivalDrive(rival, dt) {
    const { info } = rival;
    track.sample(rival.s, pose);
    // Corner speed: what the grip allows on the tightest bend ahead.
    const bend = track.tightest(rival.s, Math.max(40, rival.v * 1.2));
    const cornerLimit = bend > 1e-4 ? Math.sqrt((TUNING.grip * info.grip) / bend) * 0.97 : Infinity;
    // Stay in the race: a little faster when far behind you, a little slower when far ahead.
    const gap = you.s - rival.s;
    const pace = Math.min(1.18, Math.max(0.9, 1 + gap / 1600));
    rival.boosting = Math.max(0, rival.boosting - dt);
    if (info.ludicrous) {
      rival.ludicrousIn -= dt;
      if (rival.ludicrousIn <= 0 && bend < 0.004) {
        rival.boosting = 1.6;
        rival.ludicrousIn = 12 + Math.random() * 8;
        if (Math.abs(gap) < 250 && state === "racing") showToast("Ludicrous mode!");
      }
    }
    const top = (rival.boosting > 0 ? 128 : info.top) * pace;
    const target = Math.min(top, cornerLimit);
    rival.v += Math.max(-60 * dt, Math.min(22 * dt, target - rival.v));
    rival.s += rival.v * dt;
    // Lane: dodge boulders in the next stretch, otherwise hold its line.
    let lane = rival.lane;
    const blockers = rocks.filter((r) => r.s > rival.s - 4 && r.s < rival.s + 90);
    if (blockers.length) {
      const options = [-7, -3.5, 0, 3.5, 7].filter((x) => x < pose.left - CAR_HALF_WIDTH && x > -(pose.right - CAR_HALF_WIDTH));
      let bestCost = Infinity;
      for (const x of options) {
        const cost = blockers.reduce((c, r) => c + (Math.abs(r.x - x) < r.r + CAR_HALF_WIDTH + 1 ? 100 : 0), 0) + Math.abs(x - rival.x) * 0.3;
        if (cost < bestCost) [bestCost, lane] = [cost, x];
      }
    }
    const clampLane = Math.min(pose.left - CAR_HALF_WIDTH, Math.max(-(pose.right - CAR_HALF_WIDTH), lane));
    rival.x += Math.max(-14 * dt, Math.min(14 * dt, clampLane - rival.x));
  }

  /** Bumping: push two cars apart sideways; the one that ran into the other loses a little speed. */
  function bump(a, b) {
    const ds = a.s - b.s;
    const dx = a.x - b.x;
    if (Math.abs(ds) < CAR_HALF_LENGTH * 2 - 1 && Math.abs(dx) < CAR_HALF_WIDTH * 2) {
      const push = (CAR_HALF_WIDTH * 2 - Math.abs(dx)) / 2;
      const side = dx >= 0 ? 1 : -1;
      a.x += side * push;
      b.x -= side * push;
      if (ds < 0) a.v *= 0.97;
      else b.v *= 0.97;
    }
  }
  function contact() {
    const cars = [you, ...rivals];
    for (let i = 0; i < cars.length; i += 1) for (let j = i + 1; j < cars.length; j += 1) bump(cars[i], cars[j]);
  }

  // ---------- Drawing ----------
  function placeVehicle(object, s, x, yaw, halfWheelbase, halfTrack, flip) {
    track.sample(s, pose);
    const px = pose.x + pose.sx * x;
    const pz = pose.z + pose.sz * x;
    const c = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const dirX = pose.hx * c + pose.sx * sn;
    const dirZ = pose.hz * c + pose.sz * sn;
    play.seat(object, px, pz, flip ? -dirX : dirX, flip ? -dirZ : dirZ, halfWheelbase, halfTrack, ROAD_LIFT);
    return object.position;
  }

  function draw(dt, scraping) {
    // The Miata: nose into the slide when it drifts wide.
    const yaw = Math.atan2(you.vx, Math.max(20, you.v)) * 0.9 + Math.sign(track.sample(you.s, pose).curve) * Math.min(0.35, you.slide * 0.004);
    const carAt = placeVehicle(car.object, you.s, you.x, yaw, 1.14 * carScale, 0.72 * carScale, false);
    car.roll((you.v * dt) / carScale);
    for (const rival of rivals) {
      if (rival.object) placeVehicle(rival.object, rival.s, rival.x, 0, rival.size.z * 0.32, rival.size.x * 0.4, rival.info.flip);
    }

    // Thruster puffs while boosting, snow spray while sliding or scraping.
    puff += dt;
    if (puff > 0.04 && state === "racing" && !reducedMotion) {
      puff = 0;
      forward.set(0, 0, 1).applyQuaternion(car.object.quaternion);
      if (you.boosting > 0) {
        nozzle.copy(carAt).addScaledVector(forward, -1.9 * carScale).addScaledVector(up, 1.2);
        puffDir.copy(forward).negate().addScaledVector(up, 0.1);
        thrusters.emit(nozzle, puffDir, { count: 3, speed: 40, size: 6, life: 0.6 });
      }
      if (scraping || you.slide > 20 || you.hit > 0.6) {
        nozzle.copy(carAt).addScaledVector(forward, -1.4 * carScale).addScaledVector(up, 0.6);
        puffDir.set(0, 1, 0).addScaledVector(forward, -0.6);
        thrusters.emit(nozzle, puffDir, { count: 2, speed: 14, spread: 0.7, size: 5, life: 0.8 });
      }
    }

    // Orbs spin and bob; taken ones vanish.
    const t = performance.now() / 1000;
    orbs.forEach((orb, k) => {
      if (orb.taken) m4.makeScale(0, 0, 0);
      else {
        q.setFromAxisAngle(up, t * 2 + k);
        m4.compose(v3.set(orb.px, orb.py + Math.sin(t * 3 + k) * 0.6, orb.pz), q, scale.set(1, 1.4, 1));
      }
      orbMesh.setMatrixAt(k, m4);
    });
    orbMesh.instanceMatrix.needsUpdate = true;

    // Chase camera: behind and above, looking down the road ahead.
    track.sample(you.s, pose);
    const back = 30;
    look.set(carAt.x - pose.hx * back, carAt.y + 12, carAt.z - pose.hz * back);
    const ground = track.elevation(look.x, look.z);
    look.y = Math.max(look.y, ground + 4);
    track.sample(you.s + 34, pose);
    camLook.set(pose.x + pose.sx * you.x * 0.5, carAt.y + 3, pose.z + pose.sz * you.x * 0.5);
    camLook.y = Math.max(camLook.y, track.elevation(camLook.x, camLook.z) + 2);
    play.clearView(look, camLook);
    if (!cameraReady) {
      camPos.copy(look);
      cameraReady = true;
    } else {
      camPos.lerp(look, 1 - Math.exp(-dt * 6));
    }
    camera.position.copy(camPos);
    if (shake > 0 && !reducedMotion) {
      shake = Math.max(0, shake - dt);
      const amount = shake * 1.6;
      camera.position.x += Math.sin(t * 61) * amount;
      camera.position.y += Math.sin(t * 47) * amount * 0.6;
    }
    camera.lookAt(camLook);
    if (camera.view?.enabled) camera.clearViewOffset();
    const fov = (play.portrait() ? 74 : 58) + (you.boosting > 0 ? 8 : 0) + Math.min(6, you.v / 30);
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 4);
      camera.updateProjectionMatrix();
    }
  }

  function updateHud() {
    clock.textContent = formatTime(playerFinish ?? time);
    speedValue.textContent = String(Math.round((you.v / carScale) * 3.6));
    boostFill.style.transform = `scaleX(${you.boost})`;
    boostBar.classList.toggle("is-ready", you.boost >= TUNING.boostCost - 1e-6);
    boostBar.classList.toggle("is-firing", you.boosting > 0);
    pause.hidden = state !== "racing";
    const position = rank();
    place.textContent = ORDINALS[position - 1];
    place.classList.toggle("is-behind", position > 1);
    meYou.style.left = `${Math.min(1, you.s / finish) * 100}%`;
    for (const rival of rivals) rivalDots[rival.key].style.left = `${Math.min(1, rival.s / finish) * 100}%`;
  }

  // ---------- Frame ----------
  const game = {
    update(dt) {
      let scraping = false;
      if (state === "countdown") {
        countdown -= dt;
        const n = Math.ceil(countdown - 0.2);
        count.textContent = n > 0 ? String(n) : "GO!";
        count.classList.toggle("is-on", countdown > -0.6);
        if (countdown <= 0.2) state = "racing";
      }
      if (state === "racing") {
        if (countdown > -0.6) {
          countdown -= dt;
          count.classList.toggle("is-on", countdown > -0.6);
        }
        time += dt;
        ({ scraping } = drive(dt));
        for (const rival of rivals) if (rival.finish === null) rivalDrive(rival, dt);
        contact();
        // Checkpoints: the stops on the trail.
        while (nextCheckpoint < stops.length && you.s >= play.stations[nextCheckpoint] * track.length) {
          showToast(`Checkpoint ${nextCheckpoint + 1}/${stops.length} · ${stops[nextCheckpoint].company}`);
          nextCheckpoint += 1;
        }
        for (const rival of rivals) {
          if (rival.finish !== null || rival.s < finish) continue;
          rival.finish = time;
          showToast(`The ${rival.info.short} reached the summit!`);
        }
        if (you.s >= finish) {
          playerFinish = time;
          you.s = finish;
          results();
        }
      } else if (state === "finished") {
        // Coast to a stop past the line; the rivals keep going until they finish too.
        you.v = Math.max(0, you.v - 40 * dt);
        you.s = Math.min(track.length - 4, you.s + you.v * dt);
        if (rivals.some((r) => r.finish === null)) time += dt;
        for (const rival of rivals) {
          if (rival.finish === null) {
            rivalDrive(rival, dt);
            if (rival.s >= finish) {
              rival.finish = time;
              results(); // fill in its time
            }
          } else {
            rival.v = Math.max(0, rival.v - 40 * dt);
            rival.s += rival.v * dt;
          }
          rival.s = Math.min(track.length - 4, rival.s);
        }
      }
      if (toastTime > 0) {
        toastTime -= dt;
        if (toastTime <= 0) toast.classList.remove("is-on");
      }
      draw(dt, scraping);
      if (state !== "menu") updateHud();
    },
  };

  // ---------- Leave ----------
  let resolveExit;
  const exited = new Promise((resolve) => (resolveExit = resolve));
  function exit() {
    play.stop();
    scene.remove(course);
    road.geometry.dispose();
    road.material.dispose();
    for (const mesh of [rockMesh, orbMesh, poleMesh]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    checker.dispose();
    window.removeEventListener("keydown", keyDown);
    window.removeEventListener("keyup", keyUp);
    document.removeEventListener("visibilitychange", onVisibility);
    root.remove();
    html.classList.remove("is-playing");
    lenis?.start();
    returnFocus?.focus({ preventScroll: true });
    resolveExit();
  }

  play.start(game);
  menu();
  loadRivals(); // onto the grid behind the menu
  // ?debug: expose the race for scripted test drives, like window.__world.
  if (new URLSearchParams(location.search).has("debug")) {
    window.__race = { you, rivals, input, track, rocks, TUNING, state: () => state, finish, times: () => ({ playerFinish, rivals: rivals.map((r) => r.finish) }) };
  }
  return exited;
}
