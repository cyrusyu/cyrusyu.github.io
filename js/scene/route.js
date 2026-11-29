import * as THREE from "three";

/**
 * Finds a believable hiking route from a valley trailhead to the summit.
 * A* runs on a downsampled grid. Steep moves are penalised hard, so the path
 * picks up switchbacks and ridgelines the way a real route would.
 */

class MinHeap {
  constructor() {
    this.items = [];
    this.scores = [];
  }
  get size() {
    return this.items.length;
  }
  push(item, score) {
    const { items, scores } = this;
    let i = items.length;
    items.push(item);
    scores.push(score);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (scores[parent] <= scores[i]) break;
      [items[i], items[parent]] = [items[parent], items[i]];
      [scores[i], scores[parent]] = [scores[parent], scores[i]];
      i = parent;
    }
  }
  pop() {
    const { items, scores } = this;
    const top = items[0];
    const lastItem = items.pop();
    const lastScore = scores.pop();
    if (items.length) {
      items[0] = lastItem;
      scores[0] = lastScore;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < items.length && scores[l] < scores[m]) m = l;
        if (r < items.length && scores[r] < scores[m]) m = r;
        if (m === i) break;
        [items[i], items[m]] = [items[m], items[i]];
        [scores[i], scores[m]] = [scores[m], scores[i]];
        i = m;
      }
    }
    return top;
  }
}

const NEIGHBOURS = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
  [2, 1], [1, 2], [-2, 1], [-1, 2], [2, -1], [1, -2], [-2, -1], [-1, -2],
];

function moveCost(distance, rise) {
  const grade = Math.abs(rise) / distance;
  return distance * (1 + 18 * grade * grade + 400 * Math.max(0, grade - 0.35) ** 2);
}

/**
 * @param {ReturnType<import("./terrain.js").createSampler>} sampler
 * @param {{ step?: number, surface?: { elevation(x: number, z: number): number } }} [options]
 *   `surface` is the ground the line should hug (the rendered terrain facets).
 */
export function planRoute(sampler, { step = 2, surface = sampler } = {}) {
  const { width } = sampler.map;
  const cells = Math.floor((width - 1) / step) + 1;
  const height = new Float32Array(cells * cells);
  for (let y = 0; y < cells; y += 1) {
    for (let x = 0; x < cells; x += 1) height[y * cells + x] = sampler.atPixel(x * step, y * step);
  }

  const summit = sampler.summit();
  const goal = [Math.round(summit.px / step), Math.round(summit.py / step)];

  // Trailhead: lowest ground south of the peak, inside the detailed part of the map.
  const centre = (cells - 1) / 2;
  let start = null;
  // Try a long approach first; relax the limits if the map can't fit it.
  for (const minReach of [0.3, 0.22, 0.12]) {
    let startHeight = Infinity;
    for (let y = 0; y < cells; y += 1) {
      for (let x = 0; x < cells; x += 1) {
        const r = Math.hypot(x - goal[0], y - goal[1]);
        const fromCentre = Math.hypot(x - centre, y - centre) / centre;
        if (r < cells * minReach || fromCentre > 0.78 || y < goal[1] + cells * 0.06) continue;
        const h = height[y * cells + x] + r * 0.6; // prefer closer valleys at similar depth
        if (h < startHeight) {
          startHeight = h;
          start = [x, y];
        }
      }
    }
    if (start) break;
  }
  if (!start) throw new Error("No trailhead found on this map");

  const cellSize = sampler.size / (cells - 1);
  const index = (x, y) => y * cells + x;
  const goalIndex = index(goal[0], goal[1]);
  const gScore = new Float32Array(cells * cells).fill(Infinity);
  const cameFrom = new Int32Array(cells * cells).fill(-1);
  const closed = new Uint8Array(cells * cells);
  const open = new MinHeap();
  const heuristic = (x, y) => Math.hypot(x - goal[0], y - goal[1]) * cellSize;

  const startIndex = index(start[0], start[1]);
  gScore[startIndex] = 0;
  open.push(startIndex, heuristic(start[0], start[1]));

  while (open.size) {
    const current = open.pop();
    if (current === goalIndex) break;
    if (closed[current]) continue;
    closed[current] = 1;
    const cx = current % cells;
    const cy = (current - cx) / cells;
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= cells || ny >= cells) continue;
      const next = index(nx, ny);
      if (closed[next]) continue;
      const distance = Math.hypot(dx, dy) * cellSize;
      const tentative = gScore[current] + moveCost(distance, height[next] - height[current]);
      if (tentative < gScore[next]) {
        gScore[next] = tentative;
        cameFrom[next] = current;
        open.push(next, tentative + heuristic(nx, ny));
      }
    }
  }

  const cellsPath = [];
  for (let at = goalIndex; at !== -1; at = cameFrom[at]) cellsPath.push(at);
  cellsPath.reverse();

  const points = cellsPath.map((cell) => {
    const x = cell % cells;
    const y = (cell - x) / cells;
    const world = sampler.toWorld(x * step, y * step);
    return new THREE.Vector3(world.x, 0, world.z);
  });
  return buildCurve(surface, points);
}

/** Smooths grid points into a curve that hugs the terrain, sampled evenly by distance. */
function buildCurve(sampler, rough) {
  // Thin out grid steps, then let a centripetal spline round off the corners.
  const sparse = rough.filter((_, i) => i % 3 === 0 || i === rough.length - 1);
  const flat = new THREE.CatmullRomCurve3(sparse, false, "centripetal");
  const samples = 1400;
  const flatPoints = flat.getSpacedPoints(samples);

  const points = flatPoints.map((p) => new THREE.Vector3(p.x, sampler.elevation(p.x, p.z), p.z));
  // Light smoothing of the elevation so the line doesn't jitter on small bumps.
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 1; i < points.length - 1; i += 1) {
      const ground = sampler.elevation(points[i].x, points[i].z);
      const mean = (points[i - 1].y + points[i].y + points[i + 1].y) / 3;
      points[i].y = Math.max(ground, mean);
    }
  }

  const distances = [0];
  for (let i = 1; i < points.length; i += 1) distances.push(distances[i - 1] + points[i].distanceTo(points[i - 1]));
  const length = distances[distances.length - 1];

  /** Position along the route, t in 0..1 by distance. */
  function pointAt(t, target = new THREE.Vector3()) {
    const d = Math.min(1, Math.max(0, t)) * length;
    let lo = 0;
    let hi = distances.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (distances[mid] < d) lo = mid;
      else hi = mid;
    }
    const span = distances[hi] - distances[lo] || 1;
    return target.copy(points[lo]).lerp(points[hi], (d - distances[lo]) / span);
  }

  /** Direction of travel, averaged over a window so the camera stays calm. */
  function tangentAt(t, window = 0.006, target = new THREE.Vector3()) {
    const a = pointAt(t - window);
    const b = pointAt(t + window);
    return target.subVectors(b, a).normalize();
  }

  return { points, distances, length, pointAt, tangentAt };
}
