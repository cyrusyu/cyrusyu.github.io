import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * A level base for a cameo, cut into the mountain: a flat top with a snow lip, and a
 * faceted rock wall whose foot is traced down the slope until it meets the actual
 * terrain facets (and tucks under them), so there is never a gap. Around it: a few
 * boulders at the foot and frosted pines behind. Units are metres, y up.
 */

const WALL_SLOPE = 1.8; // metres of drop per metre outward (~61 degrees)
const BURY = 1.2; // the wall's foot sits this far under the terrain
const RING = 32; // points around the outline

const COLOURS = {
  snow: { top: "#eef3f8", lip: "#e2ebf5", wall: ["#5d6774", "#6b7582", "#535c68"] },
  pad: { top: "#a7adb4", lip: "#8f969e", wall: ["#7d838a", "#8a9097", "#71777e"] },
};

/** Deterministic noise in [0, 1), so every visit builds the same base. */
function hash(a, b) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function contactShadowTexture() {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, "rgba(0,0,0,1)");
  gradient.addColorStop(0.55, "rgba(0,0,0,0.75)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}
let shadowTexture = null;

/**
 * Soft dark ellipse under a cameo: the sun's shadow map is far too coarse (metres per
 * texel) to ground a single vehicle, so without this they look like they float.
 */
export function createContactShadow(width, length, opacity = 0.5) {
  shadowTexture ??= contactShadowTexture();
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: shadowTexture, color: 0x0b1a2a, transparent: true, opacity, depthWrite: false }),
  );
  mesh.position.y = 0.06;
  mesh.renderOrder = 1;
  return mesh;
}

/** A frosted low-poly pine, about 1 m tall (scaled per tree). */
function pineGeometry() {
  const parts = [];
  const paint = (geometry, hex) => {
    const g = geometry.toNonIndexed();
    const c = new THREE.Color(hex);
    const colours = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colours.length; i += 3) colours.set([c.r, c.g, c.b], i);
    g.setAttribute("color", new THREE.BufferAttribute(colours, 3));
    g.deleteAttribute("uv");
    return g;
  };
  parts.push(paint(new THREE.CylinderGeometry(0.04, 0.05, 0.2, 5).translate(0, 0.1, 0), "#5b4636"));
  const tiers = [[0.42, 0.42, 0.18], [0.33, 0.34, 0.42], [0.22, 0.3, 0.64]];
  tiers.forEach(([radius, height, y], k) => {
    parts.push(paint(new THREE.ConeGeometry(radius, height, 7).translate(0, y + height / 2, 0), k % 2 ? "#2f5244" : "#2c4a3d"));
    // A cap of snow on each tier.
    parts.push(paint(new THREE.ConeGeometry(radius * 0.55, height * 0.42, 7).translate(0, y + height * 0.79, 0), "#f4f8fc"));
  });
  return mergeGeometries(parts);
}
let pineShape = null;

/**
 * @param {Object} options
 * @param {(x: number, z: number) => number} options.ground  Terrain height at x/z.
 * @param {THREE.Vector3} options.centre  Footprint centre (x/z used).
 * @param {THREE.Vector3} options.axis  Flat unit vector along the footprint's length.
 * @param {number} options.halfWidth
 * @param {number} options.halfLength
 * @param {THREE.Vector3} options.view  Flat unit vector from the base toward the camera.
 * @param {(x: number, z: number, radius: number) => boolean} options.isClear  Free of the road?
 * @param {"snow" | "pad"} [options.style]
 * @param {boolean} [options.trees]
 * @returns {{ object: THREE.Group, top: number, footprint: { x: number, z: number }[], trees: { x: number, z: number }[] }}
 *   `top` is the world height of the flat top; `footprint` outlines the wall's foot.
 */
export function createBase({ ground, centre, axis, halfWidth, halfLength, view, isClear, style = "snow", trees = true }) {
  const colours = COLOURS[style];
  const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), axis).normalize();
  const seed = centre.x * 0.37 + centre.z * 0.11;
  const toWorld = (x, z) => ({ x: centre.x + side.x * x + axis.x * z, z: centre.z + side.z * x + axis.z * z });

  // Level with the highest ground under the footprint, so no facet pokes through the top.
  let top = -Infinity;
  for (let a = -1; a <= 1; a += 0.25) for (let b = -1; b <= 1; b += 0.25) {
    const p = toWorld(a * halfWidth, b * halfLength);
    top = Math.max(top, ground(p.x, p.z));
  }
  top += 0.3;

  // Outline: a rounded rectangle with a little jitter, in the base's own x (side) / z (axis).
  const outline = [];
  for (let k = 0; k < RING; k += 1) {
    const angle = (k / RING) * Math.PI * 2;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const squircle = (v) => Math.sign(v) * Math.abs(v) ** 0.5;
    const wobble = 1 + (hash(seed, k) - 0.5) * 0.06;
    const x = halfWidth * squircle(c) * wobble;
    const z = halfLength * squircle(s) * wobble;
    const normal = new THREE.Vector2(x / (halfWidth * halfWidth), z / (halfLength * halfLength)).normalize();
    outline.push({ x, z, normal });
  }

  // For each outline point: the lip, a mid-wall point and the foot, all in local coordinates
  // (relative to centre, y relative to top), found by marching outward down the wall's slope.
  const rings = outline.map(({ x, z, normal }, k) => {
    const lipOut = 0.5;
    const lip = { x: x + normal.x * lipOut, y: -0.35, z: z + normal.y * lipOut };
    let foot = null;
    for (let t = 0; t <= 90; t += 0.4) {
      const px = lip.x + normal.x * t;
      const pz = lip.z + normal.y * t;
      const p = toWorld(px, pz);
      const g = ground(p.x, p.z) - top;
      const line = lip.y - t * WALL_SLOPE;
      if (line <= g) {
        foot = { x: px, y: Math.min(g - BURY, lip.y - 0.2), z: pz, run: t };
        break;
      }
    }
    foot ??= { x: lip.x + normal.x * 90, y: lip.y - 90 * WALL_SLOPE, z: lip.z + normal.y * 90, run: 90 };
    const bulge = (hash(seed + 3, k) - 0.3) * 0.9;
    const mid = {
      x: (lip.x + foot.x) / 2 + normal.x * bulge,
      y: (lip.y + foot.y) / 2 + (hash(seed + 7, k) - 0.5) * 0.6,
      z: (lip.z + foot.z) / 2 + normal.y * bulge,
    };
    return { edge: { x, y: 0, z }, lip, mid, foot, normal };
  });

  // Build one flat-shaded, vertex-coloured mesh: top fan, lip band, two wall bands.
  const positions = [];
  const vertexColours = [];
  const colour = new THREE.Color();
  const local = (p) => {
    const w = toWorld(p.x, p.z);
    return [w.x - centre.x, p.y, w.z - centre.z];
  };
  const face = (a, b, c, hex, shade = 0) => {
    positions.push(...local(a), ...local(b), ...local(c));
    colour.set(hex).multiplyScalar(1 + shade);
    for (let i = 0; i < 3; i += 1) vertexColours.push(colour.r, colour.g, colour.b);
  };
  const middle = { x: 0, y: 0, z: 0 };
  for (let k = 0; k < RING; k += 1) {
    const a = rings[k];
    const b = rings[(k + 1) % RING];
    // Winding: counter-clockwise seen from outside/above (outline runs anticlockwise in x/z).
    face(middle, b.edge, a.edge, colours.top);
    face(a.edge, b.edge, b.lip, colours.lip);
    face(a.edge, b.lip, a.lip, colours.lip);
    const shadeA = (hash(seed + 11, k) - 0.5) * 0.12;
    const shadeB = (hash(seed + 13, k) - 0.5) * 0.12;
    face(a.lip, b.lip, b.mid, colours.wall[k % 3], shadeA);
    face(a.lip, b.mid, a.mid, colours.wall[(k + 1) % 3], shadeB);
    face(a.mid, b.mid, b.foot, colours.wall[(k + 2) % 3], shadeB);
    face(a.mid, b.foot, a.foot, colours.wall[k % 3], shadeA);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(vertexColours, 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 });
  const shell = new THREE.Mesh(geometry, material);
  shell.castShadow = shell.receiveShadow = true;

  const object = new THREE.Group();
  object.position.set(centre.x, top, centre.z);
  object.add(shell);

  // Boulders where the wall meets the slope on the open (downhill) side.
  const rockSpots = rings.filter((r, k) => r.foot.run > 1.5 && k % 3 === 0);
  if (rockSpots.length) {
    const rocks = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: colours.wall[1], flatShading: true, roughness: 0.95 }),
      rockSpots.length,
    );
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    rockSpots.forEach((r, k) => {
      const out = 0.6 + hash(seed + 17, k) * 1.4;
      const p = toWorld(r.foot.x + r.normal.x * out, r.foot.z + r.normal.y * out);
      const size = 0.7 + hash(seed + 19, k) * 1.1;
      q.setFromEuler(new THREE.Euler(hash(seed, k + 40) * 3, hash(seed, k + 41) * 3, 0));
      s.set(size * 1.3, size * 0.8, size);
      m.compose(new THREE.Vector3(p.x - centre.x, ground(p.x, p.z) - top + size * 0.25, p.z - centre.z), q, s);
      rocks.setMatrixAt(k, m);
    });
    rocks.castShadow = rocks.receiveShadow = true;
    object.add(rocks);
  }

  // Frosted pines on the far side, away from the camera, never on the road.
  const treeSpots = [];
  if (trees) {
    pineShape ??= pineGeometry();
    const spots = [];
    rings.forEach((r, k) => {
      const n = toWorld(r.normal.x, r.normal.y);
      const facing = (n.x - centre.x) * view.x + (n.z - centre.z) * view.z;
      if (facing > -0.35 || hash(seed + 23, k) < 0.55) return;
      const out = 2.5 + hash(seed + 29, k) * 4;
      const p = toWorld(r.foot.x + r.normal.x * out, r.foot.z + r.normal.y * out);
      if (spots.length < 4 && isClear(p.x, p.z, 3)) spots.push(p);
    });
    if (spots.length) {
      const pines = new THREE.InstancedMesh(
        pineShape,
        new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 }),
        spots.length,
      );
      const m = new THREE.Matrix4();
      spots.forEach((p, k) => {
        const height = 7 + hash(seed + 31, k) * 3;
        m.compose(
          new THREE.Vector3(p.x - centre.x, ground(p.x, p.z) - top - 0.3, p.z - centre.z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash(seed + 37, k) * 6),
          new THREE.Vector3(height, height, height),
        );
        pines.setMatrixAt(k, m);
      });
      pines.castShadow = pines.receiveShadow = true;
      object.add(pines);
      treeSpots.push(...spots);
    }
  }

  // What the base takes up on the ground (its wall's foot, and the trees), for keeping a road clear of it.
  const footprint = rings.map((r) => toWorld(r.foot.x, r.foot.z));
  return { object, top, footprint, trees: treeSpots };
}

/** True when x/z falls inside the polygon (a list of { x, z }). */
export function insidePolygon(polygon, x, z) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i];
    const b = polygon[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
