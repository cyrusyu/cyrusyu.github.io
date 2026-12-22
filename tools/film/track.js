import * as THREE from "three";
/**
 * The film's motion. The site's own camera and car are replayed stop to stop in fine steps, then re-timed so
 * the picture always moves at an even, unhurried pace (the live camera whips round at 400 degrees a second).
 * The flight has its own shot. A segment is { steps: [{ p, q, fov, car, carQ, roll, trip, flown, burn }], frames }.
 */
export const FPS = 30, SUB = 4, STEP = 1 / (FPS * SUB);
export const SECONDS = { hero: 5, drive: 4.2, flight: 9.6, tail: 3.6 };
export const FLIGHT = { ignite: 1.5, land: 8.3 }; // seconds into the flight segment
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, softer = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * t * (t * (6 * t - 15) + 10); };
const mix = (a, b, f) => ({ p: a.p.clone().lerp(b.p, f), q: a.q.clone().slerp(b.q, f), fov: a.fov + (b.fov - a.fov) * f, car: a.car.clone().lerp(b.car, f), carQ: a.carQ.clone().slerp(b.carQ, f), roll: a.roll + (b.roll - a.roll) * f, trip: a.trip + (b.trip - a.trip) * f, flown: a.flown + (b.flown - a.flown) * f });
/** The state between fine steps, for motion blur. */
export const at = (steps, i) => { const x = clamp(i, 0, steps.length - 1), k = Math.min(steps.length - 2, Math.floor(x)); return { ...mix(steps[k], steps[k + 1], x - k), step: x }; };

/** Even pace: rolls up to speed over the first part, holds it, eases out. */
const pace = (x) => { const r = 0.36, area = 1 - r; const up = (t) => t * t * t * (1 - t / 2); /* integral of smoothstep */ if (x < r) return r * up(x / r) / area; if (x > 1 - r) return 1 - r * up((1 - x) / r) / area; return (r / 2 + x - r) / area; };
/** Gaussian smoothing of a path whose ends stay exactly where they are. */
function polish(steps, seconds) {
  const s = seconds / STEP, n = Math.ceil(s * 2.6), last = steps.length - 1, w = Array.from({ length: n + 1 }, (_, k) => Math.exp(-k * k / (2 * s * s)));
  return steps.map((o, i) => {
    const reach = Math.min(n, i, last - i); if (reach < 1) return o; const p = new THREE.Vector3(), q = [0, 0, 0, 0]; let W = 0, fov = 0;
    for (let k = -reach; k <= reach; k++) { const e = steps[i + k], g = w[Math.abs(k)] * (1 - (Math.abs(k) / (reach + 1)) ** 2); W += g; p.addScaledVector(e.p, g); fov += e.fov * g; const sign = e.q.dot(o.q) < 0 ? -g : g; q[0] += e.q.x * sign; q[1] += e.q.y * sign; q[2] += e.q.z * sign; q[3] += e.q.w * sign; }
    return { ...o, p: p.multiplyScalar(1 / W), q: new THREE.Quaternion(...q).normalize(), fov: fov / W };
  });
}
function retime(raw, seconds) {
  // How much the picture changes from one step to the next, in radians seen.
  const effort = [0]; for (let i = 1; i < raw.length; i++) { const a = raw[i - 1], b = raw[i], d = Math.max(45, Math.min(a.p.distanceTo(a.car), b.p.distanceTo(b.car))); effort.push(effort[i - 1] + a.q.angleTo(b.q) + 0.5 * a.p.distanceTo(b.p) / d + 0.25 * a.car.distanceTo(b.car) / d + Math.abs(a.fov - b.fov) / 40 + 2e-5); }
  const total = effort[effort.length - 1], n = Math.round(seconds / STEP); let k = 0;
  return Array.from({ length: n + 1 }, (_, i) => { const e = pace(i / n) * total; while (k < effort.length - 2 && effort[k + 1] < e) k++; return mix(raw[k], raw[k + 1], clamp((e - effort[k]) / (effort[k + 1] - effort[k] || 1))); });
}

export function simulate({ world, drive, rests, reset, wheels, clearance, portrait }) {
  reset();
  const cam = world.internals.camera, car = world.internals.car.object, segments = [], n = world.stations.length;
  const take = () => ({ p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov, car: car.position.clone(), carQ: car.quaternion.clone(), roll: wheels(), flown: world.shownFlight(), trip: world.shownTrip() });
  for (let i = 0; i < 240; i += 1) drive(rests[0], STEP);
  for (let s = 0; s < rests.length - 1; s += 1) {
    const raw = [take()], from = rests[s], to = rests[s + 1], isFlight = world.hasFlight && s === n; let still = 0;
    for (let i = 1; i < 120 * (s > n ? 5 : 20) && still < 12; i += 1) {
      const x = Math.min(1, i * STEP / 0.9); drive(from + (to - from) * x * x * (3 - 2 * x), STEP); raw.push(take());
      const a = raw[raw.length - 1], b = raw[raw.length - 2];
      still = x >= 1 && a.p.distanceTo(b.p) < 0.004 + 1e-5 * a.p.distanceTo(a.car) && a.car.distanceTo(b.car) < 0.002 ? still + 1 : 0;
    }
    if (segments.length) raw[0] = segments[segments.length - 1].at(-1);
    segments.push(isFlight ? fly(world, raw[0], raw.at(-1), clearance, portrait) : s > n + 1 ? polish(retime(raw, SECONDS.tail), 0.16) : drone(raw, s === 0 ? "hero" : s > n ? "tail" : "drive", clearance, portrait));
  }
  return segments;
}

/**
 * One unbroken drone move between two resting shots. The camera is described from the car: bearing, height angle and
 * distance, plus where the lens points as a share of that distance. It draws back midway so the mountain shows, and
 * rises just enough (as one smooth swell) for the car to stay in sight.
 */
function drone(raw, kind, clearance, portrait) {
  const A = raw[0], B = raw.at(-1), n = Math.round(SECONDS[kind] / STEP), up = new THREE.Vector3(0, 1, 0), m = new THREE.Matrix4();
  const polar = (o) => { const v = o.p.clone().sub(o.car), D = v.length(), dir = new THREE.Vector3(0, 0, -1).applyQuaternion(o.q); return { D, az: Math.atan2(v.x, v.z), el: Math.asin(v.y / D), aim: dir.multiplyScalar(D).add(v).divideScalar(D) }; };
  const a = polar(A), b = polar(B), turn = Math.atan2(Math.sin(b.az - a.az), Math.cos(b.az - a.az));
  // The car's own drive: along the road at an even pace, the wheels following.
  const road = [0]; for (let i = 1; i < raw.length; i++) road.push(road[i - 1] + raw[i].car.distanceTo(raw[i - 1].car)); const R = road.at(-1);
  let k = 0; const cars = Array.from({ length: n + 1 }, (_, i) => { const x = i / n, d = pace(clamp((x - 0.02) / 0.9)) * R; while (k < raw.length - 2 && road[k + 1] < d) k++; return R < 1 ? B : mix(raw[k], raw[k + 1], clamp((d - road[k]) / (road[k + 1] - road[k] || 1))); });
  const wide = kind === "drive" ? (portrait ? 260 : 200) : 0;
  const plan = (sweep) => {
    const pos = cars.map((c, i) => {
      const x = i / n, e = pace(x), swell = Math.sin(Math.PI * softer(0, 1, x)) ** 2, D = Math.exp(Math.log(a.D) + (Math.log(b.D) - Math.log(a.D)) * e) + wide * swell, el = a.el + (b.el - a.el) * e + 0.16 * swell * (wide ? 1 : 0.4), az = a.az + sweep * e;
      return { D, az, el, e, swell, x };
    });
    const place = (o, c, el) => new THREE.Vector3(Math.sin(o.az) * Math.cos(el), Math.sin(el), Math.cos(o.az) * Math.cos(el)).multiplyScalar(o.D).add(c.car);
    // Height angle each moment needs to clear the ground and see the car.
    const need = pos.map((o, i) => { if (i % 6) return 0; const ends = Math.min(o.x, 1 - o.x), slack = 2.2 * (1 - smooth(0.04, 0.2, ends)); let extra = 0; for (; extra < 1.25; extra += 0.015) { const p = place(o, cars[i], Math.min(1.45, o.el + extra)); let ok = clearance(p.x, p.z) < p.y - Math.min(320, o.D * 0.06) + slack * 2; for (let j = 1; ok && o.D < 2500 && j < 26; j++) { const f = (j / 26) ** 1.5, qx = cars[i].car.x + (p.x - cars[i].car.x) * f, qz = cars[i].car.z + (p.z - cars[i].car.z) * f, qy = cars[i].car.y + 3 + (p.y - cars[i].car.y - 3) * f; if (clearance(qx, qz) > qy - 10 * smooth(0.06, 0.25, ends) * Math.min(1, f * 5) + 1.2 + slack) ok = false; } if (ok) break; } return extra; });
    for (let i = 0; i <= n; i++) if (i % 6) need[i] = Math.max(need[i - (i % 6)], need[Math.min(n, i - (i % 6) + 6)] ?? 0);
    // One smooth swell over all of them: the widest reach first, then softened.
    const reach = Math.round(0.35 / STEP), top = need.map((_, i) => { let v = 0; for (let j = Math.max(0, i - reach); j <= Math.min(n, i + reach); j++) v = Math.max(v, need[j]); return v; }); let soft = top; for (let pass = 0; pass < 3; pass++) { const src = soft, w = Math.round(0.16 / STEP), sum = [0]; for (const v of src) sum.push(sum.at(-1) + v); soft = src.map((_, i) => { const lo = Math.max(0, i - w), hi = Math.min(n, i + w); return (sum[hi + 1] - sum[lo]) / (hi - lo + 1); }); }
    const lift = soft.map((v, i) => v * smooth(0, 0.22, i / n) * smooth(0, 0.22, 1 - i / n));
    return { pos, place, lift, cost: Math.abs(sweep) + 2.2 * Math.max(...lift) };
  };
  const other = turn > 0 ? turn - Math.PI * 2 : turn + Math.PI * 2, ways = [plan(turn)]; if (kind === "drive" && Math.abs(turn) > 1.9) ways.push(plan(other)); const best = ways.sort((p, q) => p.cost - q.cost)[0];
  const track = cars.map((c, i) => {
    const o = best.pos[i], p = best.place(o, c, Math.min(1.45, o.el + best.lift[i])), aim = a.aim.clone().lerp(b.aim, o.e).multiplyScalar(1 - 0.55 * o.swell * (wide ? 1 : 0)), look = c.car.clone().addScaledVector(aim, o.D);
    p.y = Math.max(p.y, clearance(p.x, p.z) + Math.min(6, o.D * 0.05)); m.lookAt(p, look, up); const fov = a.fov ?? 0; void fov;
    return { ...c, p, q: new THREE.Quaternion().setFromRotationMatrix(m), fov: A.fov + (B.fov - A.fov) * o.e + (wide ? 5 * o.swell : 0) };
  });
  Object.assign(track[0], { p: A.p, q: A.q, fov: A.fov, car: A.car, carQ: A.carQ }); Object.assign(track[n], { p: B.p, q: B.q, fov: B.fov, car: B.car, carQ: B.carQ });
  return polish(track, 0.12);
}

/** Ignition held on the pad, a heavy climb-out, a close run beside the car through its roll, then down to the stop. */
function fly(world, start, end, clearance, portrait) {
  const { ignite, land } = FLIGHT, n = Math.round(SECONDS.flight / STEP), up = new THREE.Vector3(0, 1, 0);
  const flat = end.car.clone().sub(start.car).setY(0).normalize(), side = new THREE.Vector3().crossVectors(flat, up); if (side.dot(start.p.clone().sub(start.car)) < 0) side.negate();
  const sight = (s) => s.p.clone().addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(s.q), s.p.distanceTo(s.car)), look0 = sight(start), look1 = sight(end), m = new THREE.Matrix4(), out = [];
  // Distance along the arc, so the speed on screen is the one written here rather than the curve's own.
  const pose = (f) => { world.state.flight = f; world.state.trip = 1; world.update(1e-4, { instant: true }); return { car: world.internals.car.object.position.clone(), carQ: world.internals.car.object.quaternion.clone(), f }; };
  const arc = Array.from({ length: 901 }, (_, i) => pose(i / 900)), run = [0]; for (let i = 1; i < arc.length; i++) run.push(run[i - 1] + arc[i].car.distanceTo(arc[i - 1].car)); const L = run[900];
  const along = (d) => { let lo = 0, hi = 900; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (run[mid] < d) lo = mid; else hi = mid; } const g = clamp((d - run[lo]) / (run[hi] - run[lo] || 1)); return { car: arc[lo].car.clone().lerp(arc[hi].car, g), carQ: arc[lo].carQ.clone().slerp(arc[hi].carQ, g), f: arc[lo].f + (arc[hi].f - arc[lo].f) * g }; };
  const x01 = (t) => clamp((t - ignite) / (land - ignite)), travel = (x) => { const a = x * x * (3 - 2 * x); return a * (0.72 + 0.28 * a); }; // slow off the pad, quickest just past the middle
  const near = portrait ? 1.25 : 1;
  for (let i = 0; i <= n; i++) {
    const t = i * STEP, x = x01(t), c = along(travel(x) * L), lead = along(Math.min(L, (travel(x) + (portrait ? 0.0008 : 0.004)) * L)).car;
    const run_ = smooth(0.12, 0.78, x), off = new THREE.Vector3().addScaledVector(side, (52 + 26 * Math.sin(Math.PI * run_)) * near).addScaledVector(flat, (-58 + 96 * run_) * near).addScaledVector(up, (7 + 15 * run_) * near);
    const push = start.p.clone().lerp(start.car, 0.10 * softer(0, ignite + 1.2, t)); // creeping in while the engines light
    const w1 = softer(ignite - 0.1, ignite + 1.9, t), w2 = softer(land - 1.5, land + 0.9, t), p = push.lerp(c.car.clone().add(off), w1).lerp(end.p, w2);
    const l1 = smooth(ignite - 0.2, ignite + 0.9, t), l2 = softer(land - 1.7, land + 0.4, t), look = c.car.clone().add(look0.clone().sub(start.car).lerp(lead.clone().sub(c.car).addScaledVector(up, 1.5), l1).lerp(look1.clone().sub(end.car), l2));
    p.y = Math.max(p.y, clearance(p.x, p.z) + 9); m.lookAt(p, look, up);
    const wide = portrait ? 46 : 37; let fov = start.fov + (wide - start.fov) * softer(ignite, ignite + 1.6, t); fov += (end.fov - fov) * softer(land - 2.2, land + 0.8, t);
    out.push({ p, q: new THREE.Quaternion().setFromRotationMatrix(m), fov, car: c.car, carQ: c.carQ, roll: start.roll + 0.02 * i, trip: 1, flown: t < ignite ? 1e-6 : clamp(c.f, 1e-6, 1), t });
  }
  Object.assign(out[0], { p: start.p, q: start.q, fov: start.fov, car: start.car, carQ: start.carQ }); Object.assign(out[n], { p: end.p, q: end.q, fov: end.fov, car: end.car, carQ: end.carQ, flown: 1 });
  pose(1); const track = polish(out, 0.13);
  // The rumble of the engines and the touchdown, added after smoothing.
  const wob = (t, a, b) => Math.sin(t * a) * 0.6 + Math.sin(t * b + 1.7) * 0.4;
  for (const s of track) { const near_ = clamp(90 / s.p.distanceTo(s.car), 0, 1), lit = smooth(0.35, ignite, s.t) * (1 - smooth(ignite + 0.9, ignite + 3, s.t)), hit = s.t > land - 0.35 ? Math.exp(-(s.t - land + 0.35) * 3.2) * smooth(land - 0.45, land - 0.3, s.t) : 0, amp = (0.0022 * lit + 0.0034 * hit + 0.0006 * smooth(ignite, ignite + 1, s.t) * (1 - smooth(land - 1, land, s.t))) * (0.4 + near_) * (1 - smooth(SECONDS.flight - 0.4, SECONDS.flight, s.t));
    s.q = s.q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(wob(s.t, 41, 67) * amp, wob(s.t + 9, 37, 59) * amp, wob(s.t + 4, 31, 53) * amp * 0.7))); }
  return track;
}
