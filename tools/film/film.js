import * as THREE from "three";
import { jobs } from "/data/jobs.js";
import { monthIndex } from "/js/dates.js";
import { createWorld } from "/js/scene/world.js";
import { createStudio } from "./studio.js";
import { seeded } from "./kit.js";
import { miata, standIn, vehicle } from "./fleet.js";
import { loadProp } from "/js/scene/props.js";
import { lookAt } from "./looks.js";
import { at, FPS as RATE, simulate, STEP, SUB } from "./track.js";
import { createBells, throttle } from "./burn.js";

/** Directs the film: replays the site's own scroll logic, one stop to the next, at a fixed 30 frames a second. */
export const FPS = 30;
const DRIVE_SHARE = 0.6, FLIGHT_SHARE = 0.7; // as in js/app.js
const climb = [...jobs].sort((a, b) => monthIndex(a.start) - monthIndex(b.start));
const last = climb[climb.length - 1];
let returnTo = -1; for (let i = climb.length - 2; i >= 0; i -= 1) if (climb[i].company === last.company) { returnTo = i; break; }
const roadStops = returnTo >= 0 ? climb.length - 1 : climb.length;
const smooth = (t) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);

// Everything in the film stands at its real size next to the car (an Electron is 18 m tall, four and a half Miatas).
const trueSize = (cameo) => (window.live || !cameo ? {} : { scale: 1 });
let studio, world, canvas = document.getElementById("c"), W, H, sim;
window.setup = async (w, h) => {
  W = w; H = h; canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
  Math.random = seeded(4242);
  const heights = new Float32Array(await (await fetch("/.film-cache/height.f32")).arrayBuffer());
  if (!window.live) studio = createStudio({ canvas, heights, width: w, height: h });
  const portrait = w < h;
  if (window.live) studio = null; else Object.assign(studio, { car: miata, prop: (o) => (standIn(o.url) ? vehicle(standIn(o.url), { length: o.length * o.scale }) : loadProp(o)) });
  if (studio) studio.plan = await (await fetch("/tools/film/plan.json")).json();
  world = await createWorld({
    canvas, studio, stopCount: roadStops, returnTo,
    cameos: climb.slice(0, roadStops).map((j) => ({ model: j.cameo && { ...j.cameo, ...trueSize(j.cameo) }, logo: j.logo })),
    returnCameo: returnTo >= 0 ? { ...last.cameo, ...trueSize(last.cameo) } : null,
    // What the page covers at a stop, measured on the real site.
    frameCover: () => (portrait ? { top: 0.09, left: 0, bottom: 0.64 } : { top: 0.094, left: 0.343, bottom: 0.849 }),
    quality: { segments: window.live ? 320 : 8, // the live desktop mesh when exporting its plan
      shadowSize: 16, pixelRatio: 1, snow: 1 },
  });
  await world.cameosReady;
  if (window.live) { const plan = {}; for (const p of world.internals.placed) plan[plan[p.station] ? "return" : p.station] = { name: p.name, angle: p.angle, distance: p.distance, centre: p.spot, top: p.top, axis: p.axis }; return plan; }
  const clearings = world.stationPoints.flatMap((p, i) => { park(i); const a = world.internals.camera.position.clone(), ahead = world.internals.carDir.clone().setY(0).normalize().multiplyScalar(6), nose = world.internals.carPos.clone().add(ahead), tail = world.internals.carPos.clone().sub(ahead), subjects = [world.internals.carPos.clone(), nose.setY(studio.field(nose.x, nose.z)), tail.setY(studio.field(tail.x, tail.z)), ...world.internals.anchors.map((o) => o.position).filter((q) => q.distanceTo(p) < 120)]; return subjects.map((q, n) => ({ a, b: q.clone().setY(q.y + 1.5), r: 14, wide: n < 3 && i !== 1 && i !== 6 ? 4 : 19 /* stops 2 and 7 look along the slope and need the room */ })); });
  reset();
  bells = createBells(); world.internals.car.object.add(bells);
  await studio.attach(world, clearings);
  return { stops: roadStops, returnTo, stations: world.stationPoints.map((p) => Math.round(p.y)), length: Math.round(world.routeLength), sizes: [W, H] };
};

/** Jumps the world straight to a resting point (0 landing, 1..n road stops, then flight, roles, projects, contact). */
function park(stop) {
  const s = world.state, n = roadStops;
  Object.assign(s, { hero: 1, trip: world.stations[stop], flight: 0, focus: 1, summit: 0, overview: 0, projects: 0, contact: 0 });
  for (let i = 0; i < 90; i += 1) world.update(1 / 30, { instant: true });
  void n;
}
/** Scroll position (in chapters) of each resting point, and what the world should be doing at any scroll. */
const REST = [0, ...Array.from({ length: roadStops }, (_, i) => 1 + i + DRIVE_SHARE + 0.2), ...(returnTo >= 0 ? [1 + roadStops + FLIGHT_SHARE + 0.15] : [])];
const EXTRA = REST.length; // roles, projects, contact follow
function drive(scroll, dt) {
  // 0..1 hero, then one chapter per unit; past the last rest: roles, projects, contact, one unit each.
  const end = REST[EXTRA - 1], over = Math.max(0, scroll - end), units = Math.min(scroll, end) - 1, n = roadStops;
  const hero = Math.min(1, scroll / 0.85), chapter = Math.min(n - 1, Math.max(0, Math.floor(units)));
  const from = chapter === 0 ? 0 : world.stations[chapter - 1], to = world.stations[chapter];
  const trip = units >= n ? 1 : units <= 0 ? 0 : from + (to - from) * ease(Math.min(1, (units - chapter) / DRIVE_SHARE));
  const flight = world.hasFlight ? ease(Math.min(1, Math.max(0, (units - n) / FLIGHT_SHARE))) : 0;
  const roles = Math.min(1, over), projects = Math.min(1, Math.max(0, over - 1)), contact = Math.min(1, Math.max(0, over - 2));
  // Closeness follows the car itself, exactly as followCar does on the page.
  const shown = world.shownTrip(), flown = world.shownFlight(); let k = world.stations.findIndex((t) => shown <= t + 1e-4); if (k === -1) k = n - 1;
  const a = k === 0 ? 0 : world.stations[k - 1], f = Math.min(1, Math.max(0, (shown - a) / (world.stations[k] - a || 1)));
  const atSummit = false; // the film rests still at the summit, where the live page would orbit
  sim.summit += ((atSummit ? 1 : 0) - sim.summit) * Math.min(1, dt * 1.5);
  Object.assign(world.state, { hero, trip, flight, focus: flown > 0 ? 1 : 1 - 0.92 * Math.sin(Math.PI * f), summit: sim.summit, overview: roles * (1 - projects), projects, contact });
  world.update(dt, { driveDt: dt });
}
function reset() { sim = { summit: 0 }; const s = world.state; Object.assign(s, { hero: 0, trip: 0, flight: 0, focus: 0, summit: 0, overview: 0, projects: 0, contact: 0 }); for (let i = 0; i < 120; i += 1) world.update(1 / 30, { instant: true }); }
const shot = () => { const c = world.internals.camera; return { p: c.position.toArray(), q: c.quaternion.toArray(), fov: c.fov }; };

/** A still of resting point `stop`, for checking the look. */
window.still = (stop, samples, over = {}) => {
  sim = { summit: 0 }; const n = roadStops;
  if (stop === 0) reset(); else if (stop <= n) park(stop - 1);
  else { Object.assign(world.state, { hero: 1, trip: 1, focus: 1, flight: stop > n ? 1 : 0, summit: 0, overview: stop === n + 2 ? 1 : 0, projects: stop === n + 3 ? 1 : 0, contact: stop === n + 4 ? 1 : 0 }); for (let i = 0; i < 120; i += 1) world.update(1 / 30, { instant: true }); }
  const c = world.internals.camera, look = { ...lookAt(stop), ...over };
  c.near = 1; c.far = 120000; c.userData.shift = W < H ? 0.15 : 0; c.updateProjectionMatrix();
  const info = studio.render(c, look, samples);
  return { info: { ...info, cam: c.position.toArray().map(Math.round), fov: +c.fov.toFixed(1), car: world.internals.carPos.toArray().map(Math.round) }, url: canvas.toDataURL("image/jpeg", 0.92) };
};
/** Which sun bearings and heights light each road stop, with the bearing from the car to the camera. */
window.suns = () => world.stationPoints.map((p, i) => { park(i); const at = world.internals.carPos.clone(); at.y += 4; const c = world.internals.camera.position, rows = {}; for (const el of [11, 16, 22, 28]) { let line = ""; for (let az = 0; az < 360; az += 15) { const e = el * Math.PI / 180, a = az * Math.PI / 180, d = new THREE.Vector3(...studio.sunVector(el, az)); void e; void a; line += studio.sunReaches(at, d) ? "#" : "."; } rows[el] = line; } const f = c.clone().sub(at); return { stop: i + 1, camera: [0, 90, 180, 270].map((az) => +new THREE.Vector3(...studio.sunVector(0, az)).dot(f.setY(0).normalize()).toFixed(2)), rows }; });
/** Ground along the line from camera to car at each stop: [site's terrain, film terrain, sightline]. */
window.sight = () => world.stationPoints.map((p, i) => { park(i); const c = world.internals.camera.position, a = world.internals.carPos, rows = []; for (let k = 0; k <= 10; k++) { const f = k / 10, x = c.x + (a.x - c.x) * f, z = c.z + (a.z - c.z) * f; rows.push([studio.original(x, z), studio.field(x, z), c.y + (a.y + 3 - c.y) * f].map((v) => Math.round(v))); } return { stop: i + 1, distance: Math.round(c.distanceTo(a)), rows }; });
/** How the car stands at each stop: metres of air under each wheel, its pitch, and the companion's ledge above and beside it. */
window.seats = () => world.stationPoints.map((p, i) => { park(i); const o = world.internals.car.object, at = world.internals.carPos; o.updateMatrixWorld(true);
  const wheels = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([x, z]) => { const v = new THREE.Vector3(x * 0.71, 0, z * 1.14).applyMatrix4(o.matrixWorld); return +(v.y - studio.field(v.x, v.z)).toFixed(2); });
  const f = new THREE.Vector3(0, 0, 1).applyQuaternion(o.quaternion), near = world.internals.placed.filter((q) => q.station === i || q.spot?.distanceTo?.(at) < 120).map((q) => ({ name: q.name, up: +((q.top ?? 0) - at.y).toFixed(1), away: Math.round(Math.hypot(q.spot.x - at.x, q.spot.z - at.z)) }));
  return { stop: i + 1, wheels, pitch: Math.round(Math.asin(f.y) * 57.3), near }; });
/** Every resting point's scroll position, recap, projects and contact included. */
const rests = () => [...REST, REST[EXTRA - 1] + 1, REST[EXTRA - 1] + 2, REST[EXTRA - 1] + 3];
let track = null, bells = null;
window.paths = () => (track ??= simulate({ world, drive, reset, rests: rests(), wheels: () => world.internals.car.wheels?.[0]?.rotation.x ?? 0, clearance: (x, z) => studio.field(x, z), portrait: W < H }));
/** Where frame i of the whole film falls: its segment and how far into it. The last frame of one segment is the first of the next. */
const lengths = () => paths().map((s) => (s.length - 1) / SUB);
window.cut = () => { let from = 0; return lengths().map((n) => { const o = { from, frames: n }; from += n; return o; }); };
const locate = (i) => { const c = cut(); let s = 0; while (s < c.length - 1 && i >= c[s].from + c[s].frames) s++; return { s, k: i - c[s].from, n: c[s].frames }; };
/** Draws frame i, with the shutter open for half the frame. */
window.shoot = (i, samples, over = {}) => {
  const { s, k, n } = locate(i), steps = paths()[s], flight = world.hasFlight ? roadStops : -1, cam = world.internals.camera, car = world.internals.car, wash = (seconds) => { const p = at(steps, seconds); return p; };
  const still = (k === 0 && s === 0) || k === n, base = wash(k * SUB); // resting frames are perfectly sharp
  const run = (j, p) => { Math.random = seeded(1 + (j * 7919) % 2147483000); studio.shot = { clock: j / RATE, trip: p.trip, flown: p.flown }; };
  cam.position.copy(base.p); if (i !== lastShot + 1) { for (let j = Math.max(0, i - 90); j < i; j++) { run(j, base); world.update(1 / RATE); } } run(i, base); world.update(1 / RATE); lastShot = i;
  const mid = paths()[flight]?.length / SUB / RATE, second = s === flight ? k / RATE : s === flight + 1 ? (cut()[flight].frames + k) / RATE : null; void mid;
  const look = { ...lookAt(s + softly(k / n)), ...over }, rest = (at_) => { const o = (i_) => i_.position.distanceToSquared(cam.position) < 1800 ** 2; for (const a of world.internals.anchors) a.visible = o(a); void at_; };
  cam.near = 1; cam.far = 120000; cam.userData.shift = W < H ? 0.15 : 0;
  // Fast pans get more moments per frame, so the blur is a smear and not a row of ghosts.
  const p0 = at(steps, k * SUB - 0.09 * SUB / 2), p1 = at(steps, k * SUB + 0.09 * SUB / 2), px = still ? 0 : H * (p0.q.angleTo(p1.q) + p0.p.distanceTo(p1.p) / Math.max(150, 2.2 * base.p.distanceTo(base.car))) / (base.fov * Math.PI / 180); samples = Math.max(samples, Math.min(samples * 2, Math.round(px / 1.5)));
  const info = studio.render(cam, look, samples, (x) => {
    const edge = still ? 0 : Math.min(1, k / 3, (n - k) / 3), dt = (x - 0.5) * 0.09 * SUB * edge, p = at(steps, k * SUB + dt);
    cam.position.copy(p.p); cam.quaternion.copy(p.q); cam.fov = p.fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); rest();
    car.object.position.copy(p.car); car.object.quaternion.copy(p.carQ); for (const w of car.wheels ?? []) w.rotation.x = p.roll; world.internals.carPos.copy(p.car);
    const t = second === null ? null : second + dt * STEP; bells.userData.set(t, t === null ? 0 : throttle(t).main);
    return studio.burn.set(t === null ? null : paths()[flight], t ?? 0, studio.field);
  });
  studio.shot = null; return { ...info, samples };
};
/**
 * How every part of the picture moves from frame i to frame i + 1, on a coarse grid: pairs of 16-bit numbers, in
 * 1/16384ths of the picture's size, then a byte for each cell that rides with the car (its body and its flames).
 * It is worked out from depth and the two cameras, not guessed from pixels. Call it straight after shoot(i).
 */
window.motion = (i, gw, gh) => {
  const { s, k } = locate(i), a = at(paths()[s], k * SUB), n = locate(i + 1), last = i + 1 > cut().reduce((x, c) => x + c.frames, 0), b = last ? a : at(paths()[n.s], n.k * SUB), z = studio.readDepth(gw, gh), out = new Uint8Array(gw * gh * 5), vec = new Int16Array(out.buffer, 0, gw * gh * 2), rider = new Uint8Array(out.buffer, gw * gh * 4);
  const lens = (o) => { const c = new THREE.PerspectiveCamera(o.fov, W / H, 1, 120000); if (W < H) c.setViewOffset(W, H, 0, 0.15 * H, W, H); c.position.copy(o.p); c.quaternion.copy(o.q); c.updateProjectionMatrix(); c.updateMatrixWorld(); return c; };
  const ca = lens(a), cb = lens(b), size = new THREE.Vector3(3, 3, 3), was = new THREE.Matrix4().compose(a.car, a.carQ, size).invert(), now = new THREE.Matrix4().compose(b.car, b.carQ, size), v = new THREE.Vector3(), l = new THREE.Vector3(), flight = world.hasFlight ? roadStops : -1;
  // Fire rides with the car; the smoke behind it hangs in the air. Both are lines in space with a width.
  const px = (p, r) => r * H / (2 * Math.tan(a.fov * Math.PI / 360) * Math.max(1, p.distanceTo(a.p))), lines = [], u = s === flight || (s === flight + 1 && k < 60) ? studio.burn.material.uniforms : null;
  const line = (p0, p1, r0, r1, rides) => { const q0 = p0.clone().project(ca), q1 = p1.clone().project(ca); if (q0.z > 1 || q1.z > 1) return; lines.push({ p0: p0.clone(), p1: p1.clone(), x0: q0.x * W / 2, y0: q0.y * H / 2, x1: q1.x * W / 2, y1: q1.y * H / 2, r0: px(p0, r0), r1: px(p1, r1), rides }); };
  if (u) { for (let f = 0; f < 4; f++) { const o = u.flame.value[f], t = u.thrust.value[f]; if (t.w > 0.03) line(new THREE.Vector3(o.x, o.y, o.z), new THREE.Vector3(o.x, o.y, o.z).addScaledVector(new THREE.Vector3(t.x, t.y, t.z), o.w * (f < 2 ? 44 : 24) * (0.35 + 0.65 * t.w)), o.w * 1.8, o.w * 2.2, true); }
    if (u.smokeLeft.value > 0.02) { const N = u.node.value, wide = (g) => 0.9 + 12.5 * (1 - Math.exp(-g * 2.1)) + 1.8 * g; for (let f = 0; f < N.length - 1; f++) line(new THREE.Vector3(N[f].x, N[f].y, N[f].z), new THREE.Vector3(N[f + 1].x, N[f + 1].y, N[f + 1].z), wide(N[f].w) * 0.8, wide(N[f + 1].w) * 0.8, false); } }
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const q = (y * gw + x) * 4, c = (x + 0.5) / gw * 2 - 1, w = (y + 0.5) / gh * 2 - 1; v.set(c, w, Math.min(0.9999999, z[q]) * 2 - 1).unproject(ca); l.copy(v).applyMatrix4(was); let rides = Math.abs(l.x) < 1.15 && l.y > -0.02 && l.y < 1.6 && Math.abs(l.z) < 2.5;
    if (!rides) { v.set(c, w, Math.min(0.9999999, z[q + 1]) * 2 - 1).unproject(ca); let far = v.distanceTo(a.p), best = null, bf = 0, soft = 1; const back = v.clone();
      for (const o of lines) { const ax = o.x1 - o.x0, ay = o.y1 - o.y0, qx = c * W / 2 - o.x0, qy = w * H / 2 - o.y0, f = Math.min(1, Math.max(0, (qx * ax + qy * ay) / (ax * ax + ay * ay || 1))); const over = (Math.hypot(qx - ax * f, qy - ay * f) - o.r0 - (o.r1 - o.r0) * f) * gh / H; /* cells beyond its edge */ if (over > (o.rides ? 2 : 6)) continue; if (best?.rides && !o.rides) continue; const d = l.copy(o.p0).lerp(o.p1, f).distanceTo(a.p); if (d < far + 6 || (o.rides && !best?.rides)) { far = d; best = o; bf = f; soft = o.rides ? 1 : 1 - smooth((over - 2) / 4); } }
      if (best) { v.copy(best.p0).lerp(best.p1, bf); rides = best.rides; if (soft < 1) { const p = v.clone().project(cb), q0 = v.clone().project(ca), g = back.clone().project(cb), mx = (p.x - q0.x) * soft + (g.x - c) * (1 - soft), my = (p.y - q0.y) * soft + (g.y - w) * (1 - soft); vec[(y * gw + x) * 2] = Math.max(-32767, Math.min(32767, Math.round(mx / 4 * 32768))); vec[(y * gw + x) * 2 + 1] = Math.max(-32767, Math.min(32767, Math.round(my / 4 * 32768))); continue; } } }
    const from = v.clone().project(ca); if (rides) { v.applyMatrix4(was).applyMatrix4(now); rider[y * gw + x] = 1; } v.project(cb);
    vec[(y * gw + x) * 2] = Math.max(-32767, Math.min(32767, Math.round((v.x - from.x) / 4 * 32768))); vec[(y * gw + x) * 2 + 1] = Math.max(-32767, Math.min(32767, Math.round((v.y - from.y) / 4 * 32768)));
  }
  // In the air the outline takes in one more cell all round, so no sliver of the car is left behind.
  if (s === flight) { const own = rider.slice(); for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const at_ = y * gw + x; if (own[at_]) continue; let n_ = 0, mx = 0, my = 0; for (let j = -1; j < 2; j++) for (let i_ = -1; i_ < 2; i_++) { const X = x + i_, Y = y + j; if (X < 0 || Y < 0 || X >= gw || Y >= gh || !own[Y * gw + X]) continue; n_++; mx += vec[(Y * gw + X) * 2]; my += vec[(Y * gw + X) * 2 + 1]; } if (n_) { rider[at_] = 1; vec[at_ * 2] = mx / n_; vec[at_ * 2 + 1] = my / n_; } } }
  return out;
};
/** Where each stop's marker and the Projects flag fall in every frame, in 1/10000ths of the picture; null when behind the camera. */
window.pins = () => { const c = cut(), total = c.at(-1).from + c.at(-1).frames, points = [...world.stationPoints, world.projectsPeak], v = new THREE.Vector3(), lens = new THREE.PerspectiveCamera(40, W / H, 1, 120000); if (W < H) lens.setViewOffset(W, H, 0, 0.15 * H, W, H);
  return Array.from({ length: total + 1 }, (_, i) => { const { s, k } = locate(i), o = at(paths()[s], k * SUB); lens.fov = o.fov; lens.position.copy(o.p); lens.quaternion.copy(o.q); lens.updateProjectionMatrix(); lens.updateMatrixWorld(); return points.map((p) => { v.copy(p).project(lens); return v.z > 1 || Math.abs(v.x) > 1.6 || Math.abs(v.y) > 1.6 ? null : [Math.round((v.x + 1) * 5000), Math.round((1 - v.y) * 5000)]; }); }); };
/** The middle of the car and its companion at each resting point, as shares of the picture from its top left; null where there is no one subject. */
window.focus = () => { const c = cut(), ends = [0, ...c.map((o) => o.from + o.frames)], lens = new THREE.PerspectiveCamera(40, W / H, 1, 120000), v = new THREE.Vector3(); if (W < H) lens.setViewOffset(W, H, 0, 0.15 * H, W, H);
  return ends.map((i, n) => { if (n === 0 || n > roadStops + (returnTo >= 0 ? 1 : 0)) return null; const o = at(paths()[n - 1], (i - c[n - 1].from) * SUB); lens.fov = o.fov; lens.position.copy(o.p); lens.quaternion.copy(o.q); lens.updateProjectionMatrix(); lens.updateMatrixWorld();
    const box = new THREE.Box3(new THREE.Vector3(-2, 0, -2).add(o.car), new THREE.Vector3(2, 1.4, 2).add(o.car)), boxes = [box, ...world.internals.anchors.filter((a) => a.position.distanceTo(o.car) < 90).map((a) => new THREE.Box3().setFromObject(a))]; let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (const b of boxes) for (let k = 0; k < 8; k++) { v.set(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z).project(lens); if (v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) continue; x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); }
    return [(x0 + x1) / 4 + 0.5, 0.5 - (y0 + y1) / 4, (x1 - x0) / 2, (y1 - y0) / 2].map((q) => +q.toFixed(3)); }); };
let lastShot = -9; const softly = (x) => x * x * (3 - 2 * x);
window.frame = (i, samples, over) => { const info = shoot(i, samples, over); return { info, url: canvas.toDataURL("image/jpeg", 0.92) }; };
window.film = { get world() { return world; }, get studio() { return studio; }, drive, reset, shot, REST, EXTRA, smooth, THREE };
window.ready = true;
