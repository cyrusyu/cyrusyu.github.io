import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";
import { stillness } from "./quiet.js";
import { createBenchy, createCoinRoll, createEgg } from "./robot-arm-props.js";

/**
 * The robotic arm project, live: the real CAD assembly, rigged at its servo horns and
 * driven by inverse kinematics. The claw follows the pointer; a click on the egg, the
 * Benchy, the coin roll or a platform picks it up and the next click sets it down. Left
 * alone, it sorts the three objects between the platforms on either side of the mat.
 *
 * Geometry in robot-arm.glb is in assembly coordinates (metres, y up). At rest the arm
 * reaches along -x, its joints pitch about z, and the claw hangs straight down.
 */

// Joint pivots in the rest pose, read off the servo horns in the CAD.
const SHOULDER = new THREE.Vector3(-0.01, 0.066, 0);
const ELBOW = new THREE.Vector3(-0.152, 0.199, 0);
const WRIST = new THREE.Vector3(-0.339, 0.154, 0);
const CLAW = { x: -0.341, z: -0.074, tip: -0.05 }; // claw centre line, and its finger tips at rest
// Each finger hinges on a pin and opens by tipping outward about it.
const FINGER_PINS = [
  new THREE.Vector3(-0.305, 0.032, -0.066),
  new THREE.Vector3(-0.351, 0.032, -0.109),
  new THREE.Vector3(-0.365, 0.032, -0.048),
];
const MAT_Y = -0.062;

// Planar geometry of the arm, as (reach from the base axis, height).
const S = { u: -SHOULDER.x, v: SHOULDER.y };
const L1 = Math.hypot(ELBOW.x - SHOULDER.x, ELBOW.y - SHOULDER.y);
const L2 = Math.hypot(WRIST.x - ELBOW.x, WRIST.y - ELBOW.y);
const REST1 = Math.atan2(ELBOW.y - SHOULDER.y, -(ELBOW.x - SHOULDER.x));
const REST2 = Math.atan2(WRIST.y - ELBOW.y, -(WRIST.x - ELBOW.x));
const TOOL = { du: -(CLAW.x - WRIST.x), dv: CLAW.tip - WRIST.y, side: CLAW.z }; // wrist -> finger tips
const REACH = { min: 0.22, max: 0.36 };
const ANGLE_LIMIT = 2.15; // keeps the arm clear of the camera post behind it
const SAFE_Y = 0.07; // claw height that clears the tallest stack (an object on the tall platform)
const SWING_REACH = 0.29; // swings round the base at this reach, where it can still lift that high
const TIP_CLEARANCE = 0.004; // finger tips stop this far above the surface an object stands on
const OPEN = 0.3;
const CABLE_R = 0.0016;

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const toPolar = (x, z) => ({ angle: Math.atan2(z, -x), reach: Math.hypot(x, z) });

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ url: string, reducedMotion?: boolean, paused?: () => boolean, onHint?: (text: string) => void }} options
 */
export async function createRobotArm(canvas, { url, reducedMotion = false, paused = () => false, onHint = () => {} }) {
  const phone = window.matchMedia("(pointer: coarse)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !phone, powerPreference: "low-power" });
  renderer.debug.checkShaderErrors = false; // see world.js: avoids a blocking driver call on first draw
  await stillness(); // the page waits for the graphics card at each of these steps, so it takes them one at a time
  // It draws beside the full scene: capped, and 1x on integrated graphics (app.js sets .low-power).
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, document.documentElement.classList.contains("low-power") ? 1 : 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  let lost = false;
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    lost = true;
  });
  canvas.addEventListener("webglcontextrestored", () => {
    lost = false;
    wake();
  });

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#eef4ff", "#bdb59f", 1.7));
  const sun = new THREE.DirectionalLight("#fff4e4", 2.4);
  sun.position.set(-0.4, 1, 0.7);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(30, 4 / 3, 0.05, 5);
  camera.position.set(-0.98, 0.74, -0.25);
  camera.lookAt(-0.03, 0, 0);

  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
  await stillness(); // the build is long, so it is done in pieces, and only while nothing is moving
  const parts = Object.fromEntries(gltf.scene.children.map((node) => [node.name, node]));
  const root = new THREE.Group();
  scene.add(root);
  root.add(parts.static);

  // ---------- Rig ----------
  // Each link hangs from a pivot at its joint; its mesh is offset back so the assembly
  // coordinates still line up at rest.
  const pivot = (parent, at, from = new THREE.Vector3()) => {
    const group = new THREE.Group();
    group.position.copy(at).sub(from);
    parent.add(group);
    return group;
  };
  const hang = (group, node, at) => {
    const offset = new THREE.Group();
    offset.position.copy(at).negate();
    offset.add(node);
    group.add(offset);
  };
  const yaw = pivot(root, new THREE.Vector3());
  hang(yaw, parts.yaw, new THREE.Vector3());
  const shoulder = pivot(yaw, SHOULDER);
  hang(shoulder, parts.upper, SHOULDER);
  const elbow = pivot(shoulder, ELBOW, SHOULDER);
  hang(elbow, parts.fore, ELBOW);
  const wrist = pivot(elbow, WRIST, ELBOW);
  hang(wrist, parts.grip, WRIST);
  const up = new THREE.Vector3(0, 1, 0);
  const fingers = FINGER_PINS.map((pin, i) => {
    const group = pivot(wrist, pin, WRIST);
    hang(group, parts[`finger${i}`], pin);
    const outward = new THREE.Vector3(pin.x - CLAW.x, 0, pin.z - CLAW.z).normalize();
    group.userData.axis = new THREE.Vector3().crossVectors(outward, up).normalize();
    return group;
  });
  scene.updateMatrixWorld(true);

  /** Every vertex of a node, in rest-pose world (= assembly) coordinates. */
  const verticesOf = (node) => {
    const out = [];
    node.traverse((o) => {
      if (!o.isMesh) return;
      const position = o.geometry.attributes.position;
      for (let i = 0; i < position.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(o.matrixWorld));
    });
    return out;
  };

  /** Points spread evenly over a node's surfaces (about `density` per mm²), in `space`'s coordinates. */
  function surfacePoints(node, density, space = null) {
    const out = [];
    const toSpace = space ? space.matrixWorld.clone().invert() : new THREE.Matrix4();
    node.traverse((o) => {
      if (!o.isMesh) return;
      const sampler = new MeshSurfaceSampler(o).build();
      const matrix = new THREE.Matrix4().multiplyMatrices(toSpace, o.matrixWorld);
      const scale = new THREE.Vector3().setFromMatrixScale(o.matrixWorld);
      const area = sampler.distribution.at(-1) * scale.x * scale.y * 1e6; // mm², roughly
      const count = Math.min(20000, Math.max(200, Math.round(area * density)));
      for (let i = 0; i < count; i++) {
        const p = new THREE.Vector3();
        sampler.sample(p);
        out.push(p.applyMatrix4(matrix));
      }
    });
    return out;
  }

  /**
   * An object's true outline, sampled from its surface: for each 1 mm of height and each 5°
   * round its centre line, how far out the surface reaches. Replaces hand-made outlines, so
   * the fingers stop on the real shape (the Benchy's bow, a platform's corners).
   */
  function outlineOf(obj) {
    const ANGLES = 72;
    const rows = Math.ceil(obj.height / 0.001) + 1;
    const table = new Float32Array(rows * ANGLES);
    obj.group.updateMatrixWorld(true);
    for (const p of surfacePoints(obj.group, 0.8, obj.group)) {
      const row = Math.min(rows - 1, Math.max(0, Math.round(p.y / 0.001)));
      const col = (Math.round(((Math.atan2(p.z, p.x) + Math.PI) / (2 * Math.PI)) * ANGLES) + ANGLES) % ANGLES;
      const r = Math.hypot(p.x, p.z);
      if (r > table[row * ANGLES + col]) table[row * ANGLES + col] = r;
    }
    return (dx, dz, h) => {
      const row = Math.round(h / 0.001);
      const col = (Math.round(((Math.atan2(dz, dx) + Math.PI) / (2 * Math.PI)) * ANGLES) + ANGLES) % ANGLES;
      let r = 0;
      for (let dr = -1; dr <= 1; dr++) {
        const rr = row + dr;
        if (rr < 0 || rr >= rows) continue;
        for (let dc = -1; dc <= 1; dc++) r = Math.max(r, table[rr * ANGLES + ((col + dc + ANGLES) % ANGLES)]);
      }
      return r;
    };
  }

  // ---------- Grip: close the fingers until they touch ----------
  // The claw is one worm-driven mechanism, so all three fingers turn together; it stops at
  // the first angle where any finger's surface meets the object's.
  const fingerPoints = [];
  for (const [i, pin] of FINGER_PINS.entries()) {
    await stillness();
    // Only the inner face of each finger can touch what it holds: per 2 mm of height, keep
    // the points within 5 mm of the innermost one.
    const all = surfacePoints(parts[`finger${i}`], 0.3).map((v) => ({ v, r: Math.hypot(v.x - CLAW.x, v.z - CLAW.z), band: Math.round(v.y / 0.002) }));
    const inner = new Map();
    for (const p of all) inner.set(p.band, Math.min(inner.get(p.band) ?? Infinity, p.r));
    fingerPoints.push({
      pin,
      axis: fingers[i].userData.axis,
      points: all.filter((p) => p.r < inner.get(p.band) + 0.005).map((p) => p.v.sub(pin)),
    });
  }
  const spin = new THREE.Quaternion();
  const probe = new THREE.Vector3();
  // Which way each finger closes from, round the claw's centre line.
  const fingerDirs = FINGER_PINS.map((pin) => new THREE.Vector2(pin.x - CLAW.x, pin.z - CLAW.z).normalize());
  /** Whether one finger at angle theta cuts into the object (centred `ox, oz` off the claw's line). */
  function touches(finger, obj, theta, g) {
    spin.setFromAxisAngle(finger.axis, theta);
    for (const p of finger.points) {
      probe.copy(p).applyQuaternion(spin).add(finger.pin);
      const h = probe.y - CLAW.tip + g.below;
      if (h < 0 || h > obj.height) continue;
      const dx = probe.x - CLAW.x - g.ox;
      const dz = probe.z - CLAW.z - g.oz;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < 1e-6 || d < obj.extent((dx * g.c + dz * g.s) / d, (-dx * g.s + dz * g.c) / d, h)) return true;
    }
    return false;
  }
  /**
   * The angle at which one finger first touches: coarse steps, then bisection to ~0.1 mm.
   * Yields after every surface test, so the caller can spread the work across frames.
   */
  function* fingerContact(finger, obj, g) {
    let free = 0.45;
    while (free > -0.7) {
      const touching = touches(finger, obj, free - 0.03, g);
      yield;
      if (touching) break;
      free -= 0.03;
    }
    if (free <= -0.7) return -0.7;
    let hit = free - 0.03;
    while (free - hit > 0.001) {
      const mid = (free + hit) / 2;
      if (touches(finger, obj, mid, g)) hit = mid;
      else free = mid;
      yield;
    }
    return free;
  }
  /**
   * How the claw ends up holding an object. The fingers close together, so on anything that
   * isn't round one touches first and pushes the object across until the others meet it
   * too: this finds that settled offset and the angle where all three are in contact.
   * @param below how far the object's base is below the finger tips
   * @param turn  the object's yaw relative to the claw
   * @returns {{ theta: number, ox: number, oz: number }} offset in the claw's rest frame
   */
  function* settleGrip(obj, below, turn) {
    const g = { below, c: Math.cos(turn), s: Math.sin(turn), ox: 0, oz: 0 };
    // Yields between surface tests so the work spreads over frames while the arm travels.
    const angles = function* () {
      const out = [];
      for (const f of fingerPoints) out.push(yield* fingerContact(f, obj, g));
      return out;
    };
    let thetas = yield* angles();
    let step = 0.004;
    for (let i = 0; i < 10 && step > 0.0004; i++) {
      const first = thetas.indexOf(Math.max(...thetas));
      if (Math.max(...thetas) - Math.min(...thetas) < 0.006) break;
      // The first finger to touch pushes the object away from it.
      const before = { ox: g.ox, oz: g.oz, worst: Math.max(...thetas) };
      g.ox -= fingerDirs[first].x * step;
      g.oz -= fingerDirs[first].y * step;
      const next = yield* angles();
      if (Math.max(...next) > before.worst - 0.001) {
        Object.assign(g, { ox: before.ox, oz: before.oz });
        step /= 2;
      } else thetas = next;
    }
    return { theta: Math.max(...thetas), ox: g.ox, oz: g.oz };
  }
  /** A claw-frame offset turned into world axes, with the arm's base at `yawAngle`. */
  const offsetToWorld = (ox, oz, yawAngle) => new THREE.Vector3(ox * Math.cos(yawAngle) + oz * Math.sin(yawAngle), 0, -ox * Math.sin(yawAngle) + oz * Math.cos(yawAngle));
  let grip = OPEN;
  let gripGoal = OPEN;
  function setFingers() {
    for (const finger of fingers) finger.setRotationFromAxisAngle(finger.userData.axis, grip);
  }

  // ---------- Objects: three platforms a side, and the things that sit on them ----------
  const objects = [];
  const byGroup = new Map();
  const add = (obj) => {
    objects.push(obj);
    byGroup.set(obj.group, obj);
    return obj;
  };
  for (const name of Object.keys(parts).filter((n) => n.startsWith("block"))) {
    // Re-based so the origin is the centre of the platform's footprint, on the mat.
    const node = parts[name];
    const box = new THREE.Box3().setFromObject(node);
    const base = new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
    const group = new THREE.Group();
    group.position.copy(base);
    node.position.sub(base);
    group.add(node);
    root.add(group);
    const height = box.max.y - box.min.y;
    const half = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
    add({
      kind: "platform",
      type: height > 0.045 ? "tall" : height > 0.02 ? "mid" : "low",
      group,
      height,
      seat: 0,
      footprint: half * 1.2,
    });
  }
  const platforms = objects.filter((o) => o.kind === "platform");
  const worldBase = (obj) => obj.group.getWorldPosition(new THREE.Vector3());
  const worldYaw = (group) => new THREE.Euler().setFromQuaternion(group.getWorldQuaternion(new THREE.Quaternion()), "YXZ").y;
  const loadOf = (platform) => objects.find((o) => o.group.parent === platform.group);
  const supportOf = (obj) => byGroup.get(obj.group.parent) ?? null;
  const topOf = (platform) => worldBase(platform).y + platform.height;
  const restsOnMat = (obj) => obj.group.parent === root;

  // The objects start on the platforms on the +z side; the -z side is where they get sorted to.
  const homes = { egg: "low", benchy: "mid", coins: "tall" };
  for (const make of [createEgg, createBenchy, createCoinRoll]) {
    await stillness();
    const item = add({ kind: "item", ...make() });
    item.home = homes[item.name];
    const platform = platforms.find((p) => p.type === item.home && worldBase(p).z > 0);
    platform.group.add(item.group);
    item.group.position.set(0, platform.height - item.seat, 0);
    item.group.rotation.y = item.name === "benchy" ? 0.5 : 0;
  }
  for (const obj of objects) {
    await stillness();
    obj.extent = outlineOf(obj);
  }

  // ---------- Inverse kinematics ----------
  // The tool point is the centre between the finger tips. The claw always hangs straight
  // down, so the wrist goes a fixed offset above it and only base, shoulder and elbow solve.
  const tool = { angle: 1.15, reach: 0.3, y: SAFE_Y }; // cylindrical: round the base, out, up
  const planarReach = (reach) => Math.sqrt(Math.max(reach * reach - TOOL.side * TOOL.side, 1e-6));
  const yawFor = (angle, reach) => angle - Math.atan2(TOOL.side, planarReach(reach));
  function solve() {
    // The claw sits off the arm's plane by TOOL.side, so the base turns a little past the target.
    const r = planarReach(tool.reach);
    yaw.rotation.y = yawFor(tool.angle, tool.reach);
    const wu = r - TOOL.du - S.u;
    const wv = tool.y - TOOL.dv - S.v;
    const d = Math.min(Math.max(Math.hypot(wu, wv), Math.abs(L1 - L2) + 0.01), L1 + L2 - 0.002);
    const a = Math.acos(Math.min(1, Math.max(-1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
    const t1 = Math.atan2(wv, wu) + a; // elbow up
    const t2 = Math.atan2(wv - L1 * Math.sin(t1), wu - L1 * Math.cos(t1));
    shoulder.rotation.z = -(t1 - REST1);
    elbow.rotation.z = -(t2 - REST2) + (t1 - REST1);
    wrist.rotation.z = -(shoulder.rotation.z + elbow.rotation.z);
  }
  /** The highest the claw can go at a given reach (the arm fully stretched). */
  function maxY(reach) {
    const u = planarReach(reach) - TOOL.du - S.u;
    const span = L1 + L2 - 0.006;
    return S.v + Math.sqrt(Math.max(span * span - u * u, 0)) + TOOL.dv;
  }
  const liftY = (reach) => Math.min(SAFE_Y, maxY(reach));

  // Keeps a target on the mat inside the arm's reach and clear of the base and camera post.
  function clampTarget(x, z) {
    const { angle, reach } = toPolar(x, z);
    return { angle: Math.max(-ANGLE_LIMIT, Math.min(ANGLE_LIMIT, angle)), reach: Math.max(REACH.min, Math.min(REACH.max, reach)) };
  }

  // ---------- Motion ----------
  let job = 0; // bumped to cancel a running routine
  let tween = null;
  const waits = [];
  const cancelled = (id) => id !== job;
  /** Moves the claw in cylindrical coordinates, so it swings round the base, never through it. */
  function moveTo(goal, id, speed = 0.4) {
    const dist = Math.hypot((goal.angle - tool.angle) * Math.max(tool.reach, goal.reach), goal.reach - tool.reach, goal.y - tool.y);
    if (dist < 0.001) return Promise.resolve();
    return new Promise((resolve, reject) => {
      tween = { from: { ...tool }, goal, t: 0, duration: Math.max(0.2, dist / speed), resolve, reject, id };
    });
  }
  function wait(seconds, id) {
    return new Promise((resolve, reject) => {
      let left = seconds;
      waits.push({ step: (dt) => (left -= dt) <= 0, resolve, reject, id });
    });
  }
  function gripTo(value, id, seconds = 0.4) {
    gripGoal = value;
    return wait(seconds, id);
  }
  /** Up to a safe height, round at a reach where that height is possible, then down onto the goal. */
  async function travel(goal, id) {
    await moveTo({ ...tool, y: Math.max(tool.y, liftY(tool.reach)) }, id, 0.25);
    if (Math.abs(goal.angle - tool.angle) > 0.1) {
      const via = Math.min(SWING_REACH, tool.reach);
      await moveTo({ angle: tool.angle, reach: via, y: liftY(via) }, id);
      const over = Math.min(SWING_REACH, goal.reach);
      await moveTo({ angle: goal.angle, reach: over, y: liftY(over) }, id);
    }
    await moveTo({ angle: goal.angle, reach: goal.reach, y: liftY(goal.reach) }, id);
    await moveTo(goal, id, 0.2);
  }

  /** Runs a generator one step per frame; resolves with its return value. */
  const tasks = [];
  const inFrames = (generator) => new Promise((resolve) => tasks.push({ generator, resolve }));
  const slides = [];
  /** Moves an object across its surface by a world-space shift over `seconds`. */
  function slide(obj, shift, seconds) {
    const parent = obj.group.parent;
    const to = parent.worldToLocal(obj.group.getWorldPosition(new THREE.Vector3()).add(shift));
    slides.push({ group: obj.group, from: obj.group.position.clone(), to, t: 0, seconds });
  }
  /** Where the claw must go so the object it holds lands centred on `point`. */
  function aimFor(point, obj) {
    let claw = point.clone();
    for (let i = 0; i < 3; i++) {
      const { angle, reach } = toPolar(claw.x, claw.z);
      claw = point.clone().sub(offsetToWorld(obj.offset.ox, obj.offset.oz, yawFor(angle, reach)));
    }
    return toPolar(claw.x, claw.z);
  }

  let held = null;
  async function pick(obj, id) {
    const base = worldBase(obj);
    const at = toPolar(base.x, base.z);
    const support = supportOf(obj);
    const surface = support ? topOf(support) : MAT_Y;
    const tipY = Math.max(base.y + TIP_CLEARANCE, surface + 0.002);
    obj.below = tipY - base.y;
    // Work out the grip a slice per frame while the arm heads over, open wide meanwhile.
    gripGoal = Math.max(gripGoal, OPEN);
    const solving = inFrames(settleGrip(obj, obj.below, yawFor(at.angle, at.reach) - worldYaw(obj.group)));
    await travel({ ...at, y: Math.max(tipY, liftY(at.reach)) }, id);
    const settled = await solving;
    if (cancelled(id)) throw new Error("cancelled");
    obj.hold = settled.theta;
    obj.offset = settled;
    obj.open = Math.max(OPEN, obj.hold + 0.14);
    gripGoal = obj.open;
    await wait(0.15, id);
    await moveTo({ ...at, y: tipY }, id, 0.2);
    // Close; the object is nudged across as the fingers meet it.
    slide(obj, offsetToWorld(settled.ox, settled.oz, yaw.rotation.y), 0.4);
    await gripTo(obj.hold, id);
    for (const s of slides.splice(0)) s.group.position.copy(s.to); // settled before it's lifted
    held = obj;
    wrist.attach(obj.group);
    hint();
    await moveTo({ ...at, y: liftY(at.reach) }, id, 0.18);
  }
  /** Sets the held object down on a platform, or on the mat at `spot`. */
  async function place(spot, platform, id) {
    const obj = held;
    const bottom = platform ? topOf(platform) - obj.seat : MAT_Y;
    await travel({ ...spot, y: bottom + obj.below }, id);
    if (platform) {
      platform.group.attach(obj.group);
      obj.group.position.set(0, platform.height - obj.seat, 0); // exactly centred, resting on top
    } else {
      root.attach(obj.group);
      obj.group.position.y = MAT_Y;
    }
    held = null;
    hint();
    await gripTo(obj.open, id);
    await moveTo({ ...spot, y: liftY(spot.reach) }, id, 0.18);
  }
  const isFree = (platform) => restsOnMat(platform) && !loadOf(platform);
  /** Nudges a spot on the mat until the object fits there without touching anything. */
  function freeSpot(spot, obj) {
    let { angle, reach } = spot;
    for (let tries = 0; tries < 30; tries++) {
      const x = -reach * Math.cos(angle);
      const z = reach * Math.sin(angle);
      const clash = objects.some((o) => o !== obj && restsOnMat(o) && o.group.position.distanceTo(new THREE.Vector3(x, MAT_Y, z)) < o.footprint + obj.footprint + 0.006);
      if (!clash) return clampTarget(x, z);
      angle += (tries % 2 ? -1 : 1) * 0.05 * (tries + 1);
      if (Math.abs(angle) > ANGLE_LIMIT) angle = Math.sign(angle) * ANGLE_LIMIT;
    }
    return null;
  }

  // ---------- Cables ----------
  // The CAD's leads were frozen stubs, so each servo gets a real cable instead: laid along
  // the top of each link (traced from the link's own geometry), with slack where it crosses
  // a joint so it bends as the arm moves, down the back of the shoulder into the base.
  const cableMaterial = new THREE.MeshStandardMaterial({ color: "#1c1f24", roughness: 0.45 });
  const pivots = { yaw, upper: shoulder, fore: elbow, grip: wrist };
  const inverse = Object.fromEntries(Object.entries(pivots).map(([k, g]) => [k, g.matrixWorld.clone().invert()]));
  const pin = (link, x, y, z) => ({ link, local: new THREE.Vector3(x, y, z).applyMatrix4(inverse[link]) });
  /**
   * Points along the upper face of a link between two joints: rays dropped onto the link's
   * own surface from the outside of the bend, one per step, offset sideways by `side`.
   */
  const surfaceRay = new THREE.Raycaster();
  function crest(link, node, from, to, t0, t1, count, side) {
    const verts = verticesOf(node);
    const axis = new THREE.Vector3().subVectors(to, from).setZ(0).normalize();
    const normal = new THREE.Vector3(-axis.y, axis.x, 0);
    if (normal.y < 0) normal.negate(); // the face that looks up
    const out = [];
    for (let i = 0; i < count; i++) {
      const t = t0 + ((t1 - t0) * i) / (count - 1);
      const along = new THREE.Vector3().lerpVectors(from, to, t);
      // The link's middle (in z) across this slice of it.
      const slice = verts.filter((v) => Math.abs((v.x - along.x) * axis.x + (v.y - along.y) * axis.y) < 0.004);
      if (!slice.length) continue;
      const zs = slice.map((v) => v.z);
      along.z = (Math.min(...zs) + Math.max(...zs)) / 2 + side;
      surfaceRay.set(along.clone().addScaledVector(normal, 0.15), normal.clone().negate());
      const hitPoint = surfaceRay.intersectObject(node, true)[0]?.point;
      if (hitPoint) out.push(hitPoint.addScaledVector(normal, CABLE_R + 0.0004));
    }
    return out.map((p) => pin(link, p.x, p.y, p.z));
  }
  const SLACK = { kind: "slack" };
  const routes = [
    { side: -0.0036, start: [pin("grip", -0.306, 0.124, -0.064), pin("grip", -0.285, 0.13, -0.062), pin("grip", -0.284, 0.162, -0.06)], from: "fore" },
    { side: 0, start: [pin("fore", -0.34, 0.151, -0.088), pin("fore", -0.322, 0.176, -0.078)], from: "fore" },
    { side: 0.0036, start: [pin("upper", -0.121, 0.175, -0.028)], from: "upper" },
  ];
  const cables = routes.map(({ side, start, from }) => {
    const points = [...start];
    // Slack only where the cable crosses from one link to the next.
    const onto = (link) => (points.at(-1).link !== link ? [SLACK] : []);
    if (from === "fore") points.push(...onto("fore"), ...crest("fore", parts.fore, WRIST, ELBOW, 0.2, 0.86, 9, side));
    points.push(...onto("upper"), ...crest("upper", parts.upper, ELBOW, SHOULDER, from === "upper" ? 0.3 : 0.12, 0.86, 9, side));
    points.push(SLACK, pin("yaw", 0.032, 0.078, side), pin("yaw", 0.035, 0.04, side), pin("yaw", 0.024, 0.021, side), pin("yaw", 0.012, 0.012, side));
    return { points, tube: createTube(cableMaterial, 110, 6, CABLE_R) };
  });
  for (const cable of cables) root.add(cable.tube.mesh);
  // The joint a cable crosses before reaching each link.
  const jointBefore = { fore: wrist, upper: elbow, yaw: shoulder };
  const jointPos = new THREE.Vector3();
  const jointAxis = new THREE.Vector3();
  function updateCables() {
    for (const cable of cables) {
      const world = cable.points.map((p) => (p === SLACK ? p : p.local.clone().applyMatrix4(pivots[p.link].matrixWorld)));
      // Slack: a gentle loop just outside the joint, in the plane the joint bends in.
      for (let i = 0; i < world.length; i++) {
        if (world[i] !== SLACK) continue;
        const joint = jointBefore[cable.points[i + 1].link];
        jointPos.setFromMatrixPosition(joint.matrixWorld);
        jointAxis.set(0, 0, 1).transformDirection(joint.matrixWorld);
        const mid = world[i - 1].clone().add(world[i + 1]).multiplyScalar(0.5);
        const out = mid.clone().sub(jointPos);
        out.addScaledVector(jointAxis, -out.dot(jointAxis));
        world[i] = mid.add(out.normalize().multiplyScalar(0.008));
      }
      cable.tube.update(world);
    }
  }

  // ---------- Input ----------
  let mode = "follow"; // follow | busy
  let aim = { ...tool };
  let lastInput = performance.now() - 2500; // first routine starts soon after it appears
  const raycaster = new THREE.Raycaster();
  const matPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -MAT_Y);
  const hit = new THREE.Vector3();
  function pointerRay(event) {
    const rect = canvas.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1), camera);
  }
  /** The most specific object under the pointer (the egg, not the platform it sits on). */
  function objectUnderPointer() {
    const first = raycaster.intersectObjects(objects.filter((o) => o !== held).map((o) => o.group), true)[0];
    for (let node = first?.object; node; node = node.parent) if (byGroup.has(node)) return byGroup.get(node);
    return null;
  }
  const verb = phone ? "Tap" : "Click";
  let note = "";
  const hint = () => {
    if (note) return onHint(note);
    if (!held) return onHint(`${verb} anything to pick it up`);
    onHint(held.kind === "item" ? `${verb} a platform or the mat` : `${verb} the mat to set it down`);
  };
  function flash(text) {
    note = text;
    hint();
    setTimeout(() => {
      note = "";
      hint();
    }, 1600);
  }

  canvas.addEventListener("pointermove", (event) => {
    if (event.pointerType !== "mouse") return;
    lastInput = performance.now();
    stopDemo();
    pointerRay(event);
    if (raycaster.ray.intersectPlane(matPlane, hit)) {
      const target = clampTarget(hit.x, hit.z);
      aim = { ...target, y: liftY(target.reach) };
    }
    wake();
  });
  canvas.addEventListener("click", async (event) => {
    lastInput = performance.now();
    stopDemo();
    if (mode === "busy") return;
    pointerRay(event);
    const target = objectUnderPointer();
    const onMat = !target && raycaster.ray.intersectPlane(matPlane, hit);
    const id = ++job;
    mode = "busy";
    wake();
    try {
      if (!held) {
        if (target) await pick(target, id);
        else if (onMat) {
          const spot = clampTarget(hit.x, hit.z);
          await travel({ ...spot, y: liftY(spot.reach) }, id);
        }
      } else if (target) {
        if (held.kind === "item" && target.kind === "platform" && isFree(target)) {
          const base = worldBase(target);
          await place(aimFor(base, held), target, id);
        } else flash(held.kind === "item" ? "That platform's taken" : "Platforms go on the mat");
      } else if (onMat) {
        const spot = freeSpot(clampTarget(hit.x, hit.z), held);
        if (spot) await place(spot, null, id);
        else flash("No room there");
      }
    } catch {
      // Cancelled.
    }
    if (!cancelled(id)) {
      mode = "follow";
      aim = { ...tool };
    }
    lastInput = performance.now();
  });

  // ---------- Idle routine: sort the objects across the mat ----------
  let demo = false;
  function stopDemo() {
    if (!demo) return;
    demo = false;
    job++;
    tween?.reject(new Error("cancelled"));
    tween = null;
    for (const w of waits.splice(0)) w.reject(new Error("cancelled"));
    mode = "follow";
    aim = { ...tool };
  }
  /** Where an object should go next: a free platform on the other side of the mat, its own kind first. */
  function destinationFor(item) {
    const side = Math.sign(worldBase(item).z) || 1;
    const free = platforms.filter((p) => isFree(p) && Math.sign(worldBase(p).z) !== side);
    return free.find((p) => p.type === item.home) ?? free[0] ?? null;
  }
  async function runDemo() {
    demo = true;
    const id = ++job;
    mode = "busy";
    try {
      while (!cancelled(id)) {
        if (held?.kind === "platform") {
          const base = worldBase(held);
          const spot = freeSpot(clampTarget(base.x, base.z), held);
          if (spot) await place(spot, null, id);
        }
        // Whichever object has waited longest goes next.
        const ready = objects.filter((o) => o.kind === "item" && destinationFor(o)).sort((a, b) => (a.movedAt ?? 0) - (b.movedAt ?? 0));
        const item = held ?? ready[0];
        const platform = item && destinationFor(item);
        if (!platform) {
          await wait(1.5, id);
          continue;
        }
        if (!held) await pick(item, id);
        const base = worldBase(platform);
        await place(aimFor(base, held ?? item), platform, id);
        item.movedAt = performance.now();
        await wait(0.7, id);
      }
    } catch {
      // Cancelled by the visitor.
    }
  }

  // ---------- Loop ----------
  let visible = false;
  let frame = 0;
  let last = 0;
  let pose = "";
  let ready = false; // its shaders are built: drawing before that would make the page wait for them
  function update(dt) {
    if (tween) {
      tween.t = Math.min(1, tween.t + dt / tween.duration);
      const k = ease(tween.t);
      for (const key of ["angle", "reach", "y"]) tool[key] = tween.from[key] + (tween.goal[key] - tween.from[key]) * k;
      if (tween.t >= 1) {
        const done = tween;
        tween = null;
        done.resolve();
      }
    } else if (mode === "follow") {
      const k = 1 - Math.exp(-dt * 6);
      for (const key of ["angle", "reach", "y"]) tool[key] += (aim[key] - tool[key]) * k;
    }
    // Background work (the grip solver) gets a few milliseconds a frame, never a long stall.
    const budget = performance.now() + 4;
    while (tasks.length && performance.now() < budget) {
      const step = tasks[0].generator.next();
      if (step.done) tasks.shift().resolve(step.value);
    }
    for (let i = slides.length - 1; i >= 0; i--) {
      const s = slides[i];
      s.t = Math.min(1, s.t + dt / s.seconds);
      s.group.position.lerpVectors(s.from, s.to, ease(s.t));
      if (s.t >= 1) slides.splice(i, 1);
    }
    for (let i = waits.length - 1; i >= 0; i--) {
      if (waits[i].step(dt)) waits.splice(i, 1)[0].resolve();
    }
    grip += (gripGoal - grip) * (1 - Math.exp(-dt * 10));
    solve();
    setFingers();
    scene.updateMatrixWorld();
    if (!reducedMotion && !demo && mode === "follow" && performance.now() - lastInput > 4000) runDemo();
  }
  function draw(now) {
    frame = 0;
    if (!ready || !visible || document.hidden || paused() || lost) return;
    frame = requestAnimationFrame(draw);
    if (last && now - last < 12) return; // a fast screen: 60 to 72 pictures a second are plenty for a small view
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    update(dt);
    // Between two moves the last picture can stay.
    const now3d = slides.length ? "" : [yaw.rotation.y, shoulder.rotation.z, elbow.rotation.z, grip].map((v) => v.toFixed(5)).join(" ");
    if (now3d && now3d === pose) return;
    pose = now3d;
    render();
  }
  function render() {
    updateCables();
    renderer.render(scene, camera);
  }
  function wake() {
    pose = "";
    if (lost || frame || !visible) return;
    last = 0;
    frame = requestAnimationFrame(draw);
  }
  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    pose = "";
    if (ready && !frame && visible) render();
  }
  new IntersectionObserver((entries) => {
    visible = entries.some((entry) => entry.isIntersecting);
    if (visible) wake();
  }).observe(canvas);
  document.addEventListener("visibilitychange", () => !document.hidden && wake());
  // Resume after a photo viewer closes (close events don't bubble, so listen while capturing)
  // or the game ends.
  document.addEventListener("close", () => wake(), true);
  new MutationObserver(() => wake()).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  new ResizeObserver(resize).observe(canvas);
  await stillness();
  resize();
  update(0);
  // Build the shaders off the main thread before the first draw, so it never stalls a scroll.
  await stillness();
  await renderer.compileAsync(scene, camera);
  await stillness();
  ready = true;
  render();
  wake();
  hint();

  return {
    wake,
    /** For local tuning under ?debug. */
    debug: {
      camera,
      tool,
      objects,
      scene,
      settleGrip,
      render,
      get held() {
        return held;
      },
      /** Holds the claw at a pose (cylindrical), stopping input and the routine. */
      freeze(pose) {
        stopDemo();
        job++;
        mode = "busy";
        tween = null;
        Object.assign(tool, pose);
      },
    },
  };
}

/** A round cable whose shape is rewritten in place each frame (no per-frame allocation of buffers). */
function createTube(material, segments, radial, radius) {
  const rings = segments + 1;
  const stride = radial + 1;
  const positions = new Float32Array(rings * stride * 3);
  const normals = new Float32Array(rings * stride * 3);
  const index = [];
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(index);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const curve = new THREE.CatmullRomCurve3([], false, "centripetal");
  // The curve is looked up once at each of these points; rings, directions and normals all come from them.
  const FINE = Math.round(segments * 1.5);
  const fine = Array.from({ length: FINE + 1 }, () => new THREE.Vector3());
  const along = new Float32Array(FINE + 1);
  const centre = Array.from({ length: rings }, () => new THREE.Vector3());
  const tangent = new THREE.Vector3();
  const before = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const N = new THREE.Vector3();
  const B = new THREE.Vector3();
  const circle = Array.from({ length: stride }, (_, j) => [Math.cos((j / radial) * Math.PI * 2), Math.sin((j / radial) * Math.PI * 2)]);
  return {
    mesh,
    update(points) {
      curve.points = points;
      for (let i = 0; i <= FINE; i++) {
        curve.getPoint(i / FINE, fine[i]);
        along[i] = i ? along[i - 1] + fine[i].distanceTo(fine[i - 1]) : 0;
      }
      // Rings at even distances.
      for (let i = 0, k = 1; i < rings; i++) {
        const at = (i / segments) * along[FINE];
        while (k < FINE && along[k] < at) k += 1;
        centre[i].lerpVectors(fine[k - 1], fine[k], Math.min(1, (at - along[k - 1]) / (along[k] - along[k - 1] || 1)));
      }
      for (let i = 0; i < rings; i++) {
        tangent.subVectors(centre[Math.min(segments, i + 1)], centre[Math.max(0, i - 1)]).normalize();
        if (i === 0) {
          // Any direction square to the cable will do to start from; each ring then turns only as much as the cable bends.
          const [x, y, z] = [Math.abs(tangent.x), Math.abs(tangent.y), Math.abs(tangent.z)];
          axis.set(x <= y && x <= z ? 1 : 0, y < x && y <= z ? 1 : 0, z < x && z < y ? 1 : 0);
          N.crossVectors(tangent, axis).normalize();
        } else {
          axis.crossVectors(before, tangent);
          const bend = axis.length();
          if (bend > 1e-6) N.applyAxisAngle(axis.divideScalar(bend), Math.asin(Math.min(1, bend)));
          N.addScaledVector(tangent, -N.dot(tangent)).normalize();
        }
        before.copy(tangent);
        B.crossVectors(tangent, N);
        for (let j = 0; j < stride; j++) {
          const [c, s] = circle[j];
          const k = (i * stride + j) * 3;
          positions[k] = centre[i].x + (normals[k] = N.x * c + B.x * s) * radius;
          positions[k + 1] = centre[i].y + (normals[k + 1] = N.y * c + B.y * s) * radius;
          positions[k + 2] = centre[i].z + (normals[k + 2] = N.z * c + B.z * s) * radius;
        }
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.normal.needsUpdate = true;
    },
  };
}
