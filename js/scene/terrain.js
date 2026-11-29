import * as THREE from "three";

/**
 * Terrain from a Terrarium-encoded heightmap (RGB-packed elevation). One pixel
 * is ~22.9 m on the ground, so the 512 px map covers ~11.7 km. World units are
 * metres, y is elevation, x points east and z points south.
 *
 * The mountain is drawn as stylised low-poly facets: flat-shaded triangles with
 * one colour each, so the data's resolution reads as a deliberate style.
 */

export const METRES_PER_PIXEL = 22.93;
const EDGE_START = 0.8; // radius (0..1) where the map starts easing into the valley floor
const VALLEY_ELEVATION = 980;

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Cheap deterministic value noise in [-1, 1]. */
function hash(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return (s - Math.floor(s)) * 2 - 1;
}
function noise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz);
  const b = hash(ix + 1, iz);
  const c = hash(ix, iz + 1);
  const d = hash(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Decodes a Terrarium PNG into a Float32Array of elevations (metres). */
export async function loadHeightmap(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Heightmap ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: "none",
    premultiplyAlpha: "none",
  });
  const { width, height } = bitmap;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0);
  const pixels = context.getImageData(0, 0, width, height).data;
  const elevations = new Float32Array(width * height);
  for (let i = 0; i < width * height; i += 1) {
    const r = pixels[i * 4];
    const g = pixels[i * 4 + 1];
    const b = pixels[i * 4 + 2];
    elevations[i] = r * 256 + g + b / 256 - 32768;
  }

  // Ease the square map's edges down into a valley floor so it sits in an endless snowfield.
  const half = (width - 1) / 2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const r = Math.hypot(x - half, y - half) / half;
      const fade = smoothstep(EDGE_START, 1.02, r);
      const i = y * width + x;
      elevations[i] = elevations[i] * (1 - fade) + VALLEY_ELEVATION * fade;
    }
  }
  return { width, height, elevations };
}

/**
 * Wraps a heightmap with helpers for sampling elevation in world space.
 * @param {{ width: number, height: number, elevations: Float32Array }} map
 */
export function createSampler(map) {
  const { width, height, elevations } = map;
  const size = (width - 1) * METRES_PER_PIXEL;
  const halfSize = size / 2;

  function atPixel(px, py) {
    const x = Math.min(width - 1, Math.max(0, px));
    const y = Math.min(height - 1, Math.max(0, py));
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.min(width - 1, x0 + 1);
    const y1 = Math.min(height - 1, y0 + 1);
    const fx = x - x0;
    const fy = y - y0;
    const top = elevations[y0 * width + x0] * (1 - fx) + elevations[y0 * width + x1] * fx;
    const bottom = elevations[y1 * width + x0] * (1 - fx) + elevations[y1 * width + x1] * fx;
    return top * (1 - fy) + bottom * fy;
  }

  return {
    map,
    size,
    toWorld(px, py) {
      return { x: px * METRES_PER_PIXEL - halfSize, z: py * METRES_PER_PIXEL - halfSize };
    },
    toPixel(x, z) {
      return { px: (x + halfSize) / METRES_PER_PIXEL, py: (z + halfSize) / METRES_PER_PIXEL };
    },
    /** Elevation in metres at world x/z. */
    elevation(x, z) {
      return atPixel((x + halfSize) / METRES_PER_PIXEL, (z + halfSize) / METRES_PER_PIXEL);
    },
    atPixel,
    /** Highest point on the map. */
    summit() {
      let best = 0;
      for (let i = 1; i < elevations.length; i += 1) if (elevations[i] > elevations[best]) best = i;
      const px = best % width;
      const py = Math.floor(best / width);
      return { px, py, elevation: elevations[best] };
    },
  };
}

const SNOW = new THREE.Color("#f4f8fc");
const SNOW_COOL = new THREE.Color("#e2ebf5");
const ROCK = new THREE.Color("#46505e");
const ROCK_LIGHT = new THREE.Color("#66717f");
const FOREST = new THREE.Color("#2c4a3d");
const FOREST_FROST = new THREE.Color("#8fa8a0");

/**
 * Builds the faceted terrain mesh and a matching surface sampler.
 * `surface.elevation(x, z)` returns the height of the actual triangles, so
 * anything placed on it (the car, the route) sits exactly on the visible ground.
 * @param {ReturnType<typeof createSampler>} sampler
 * @param {number} segments  Facets per side.
 */
export function createTerrain(sampler, segments) {
  const size = sampler.size;
  const half = size / 2;
  const cell = size / segments;
  const n = segments + 1;
  const heights = new Float32Array(n * n);
  for (let iz = 0; iz < n; iz += 1) {
    for (let ix = 0; ix < n; ix += 1) heights[iz * n + ix] = sampler.elevation(ix * cell - half, iz * cell - half);
  }

  // Same triangulation as three's PlaneGeometry: (a, b, d) and (b, c, d) per cell.
  function elevation(x, z) {
    const gx = Math.min(segments - 1e-6, Math.max(0, (x + half) / cell));
    const gz = Math.min(segments - 1e-6, Math.max(0, (z + half) / cell));
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const fx = gx - ix;
    const fz = gz - iz;
    const ha = heights[iz * n + ix];
    const hb = heights[(iz + 1) * n + ix];
    const hc = heights[(iz + 1) * n + ix + 1];
    const hd = heights[iz * n + ix + 1];
    if (fx + fz <= 1) return ha + (hd - ha) * fx + (hb - ha) * fz;
    return hc + (hb - hc) * (1 - fx) + (hd - hc) * (1 - fz);
  }

  const indexed = new THREE.PlaneGeometry(size, size, segments, segments);
  indexed.rotateX(-Math.PI / 2);
  const ip = indexed.attributes.position;
  for (let i = 0; i < ip.count; i += 1) ip.setY(i, heights[i]);
  const geometry = indexed.toNonIndexed();
  indexed.dispose();
  geometry.computeVertexNormals(); // non-indexed, so normals are per face

  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const colors = new Float32Array(position.count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < position.count; i += 3) {
    const x = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3;
    const z = (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2)) / 3;
    const h = (position.getY(i) + position.getY(i + 1) + position.getY(i + 2)) / 3;
    const slope = 1 - normal.getY(i);
    const nz = noise(x / 260, z / 260);
    const jitter = (hash(x, z) * 0.5 + 0.5) * 0.06 - 0.03;

    const alpine = smoothstep(1800, 3300, h);
    const holdLimit = 0.24 + alpine * 0.16 + nz * 0.04;
    const treeline = 1750 + nz * 150;
    // Forest grows in patches on gentler ground below the treeline; the rest stays snowy.
    if (h < treeline && slope < 0.35 && h > VALLEY_ELEVATION + 60 && nz > -0.1) {
      color.copy(slope < 0.18 ? FOREST_FROST : FOREST); // frosted forest
    } else if (slope > holdLimit) {
      color.copy(slope > holdLimit + 0.18 ? ROCK : ROCK_LIGHT);
    } else {
      color.copy(slope > holdLimit - 0.1 ? SNOW_COOL : SNOW);
    }
    color.multiplyScalar(1 + jitter);
    for (let k = 0; k < 3; k += 1) colors.set([color.r, color.g, color.b], (i + k) * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const material = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  mesh.name = "terrain";
  return { mesh, surface: { elevation, size } };
}

/** Flat snow under everything, hidden at the horizon by the distant ranges and fog. */
export function createSnowfield() {
  const geometry = new THREE.CircleGeometry(120000, 64);
  geometry.rotateX(-Math.PI / 2);
  const material = new THREE.MeshStandardMaterial({ color: SNOW_COOL, roughness: 0.95 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = VALLEY_ELEVATION - 4;
  mesh.receiveShadow = true;
  return mesh;
}