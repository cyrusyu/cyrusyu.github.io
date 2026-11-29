import * as THREE from "three";

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeNoise(rand) {
  const SIZE = 256;
  const MASK = SIZE - 1;
  const perm = new Uint8Array(SIZE * 2);
  const vals = new Float32Array(SIZE);
  for (let i = 0; i < SIZE; i++) {
    perm[i] = i;
    vals[i] = rand();
  }
  for (let i = SIZE - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = perm[i];
    perm[i] = perm[j];
    perm[j] = t;
  }
  for (let i = 0; i < SIZE; i++) perm[i + SIZE] = perm[i];

  // Smooth 2D value noise in [0, 1]
  return function noise(x, y) {
    const xf = Math.floor(x);
    const yf = Math.floor(y);
    const fx = x - xf;
    const fy = y - yf;
    const xi = xf & MASK;
    const yi = yf & MASK;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = vals[perm[perm[xi] + yi]];
    const b = vals[perm[perm[xi + 1] + yi]];
    const c = vals[perm[perm[xi] + yi + 1]];
    const d = vals[perm[perm[xi + 1] + yi + 1]];
    const top = a + (b - a) * u;
    const bot = c + (d - c) * u;
    return top + (bot - top) * v;
  };
}

function smoothstep(e0, e1, x) {
  let t = (x - e0) / (e1 - e0);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
}

export function createRanges({
  centre,
  innerRadius = 6400,
  outerRadius = 60000,
  baseY = 980,
  seed = 7,
  angularSegments = 220,
  radialSegments = 34,
}) {
  const rand = mulberry32(seed >>> 0);
  const noise = makeNoise(rand);
  const cx = centre.x;
  const cz = centre.z;
  const A = angularSegments;
  const R = radialSegments;
  const span = outerRadius - innerRadius;

  // A few tall, distinct summits
  const summitCount = 7;
  const sx = new Float32Array(summitCount);
  const sz = new Float32Array(summitCount);
  const sh = new Float32Array(summitCount);
  const sw = new Float32Array(summitCount);
  for (let i = 0; i < summitCount; i++) {
    const ang = rand() * Math.PI * 2;
    const rad = innerRadius + 6000 + rand() * Math.min(span * 0.6, 30000);
    sx[i] = cx + Math.cos(ang) * rad;
    sz[i] = cz + Math.sin(ang) * rad;
    sh[i] = 900 + rand() * 900;
    sw[i] = 2500 + rand() * 2500;
  }

  const cosA = new Float32Array(A);
  const sinA = new Float32Array(A);
  for (let j = 0; j < A; j++) {
    const a = (j / A) * Math.PI * 2;
    cosA[j] = Math.cos(a);
    sinA[j] = Math.sin(a);
  }

  const ox = rand() * 1000;
  const oz = rand() * 1000;
  const baseFreq = 1 / 11000;
  const OCT = 5;

  // Vertex grid (R+1 rings x A columns, wrapped)
  const gx = new Float32Array((R + 1) * A);
  const gy = new Float32Array((R + 1) * A);
  const gz = new Float32Array((R + 1) * A);

  for (let i = 0; i <= R; i++) {
    const t = i / R;
    const r = innerRadius + span * Math.pow(t, 1.6);
    const ramp = smoothstep(0, 1, (r - innerRadius) / 2500);
    const amp = 1500 + 1500 * Math.pow(t, 0.8);
    for (let j = 0; j < A; j++) {
      const x = cx + cosA[j] * r;
      const z = cz + sinA[j] * r;
      const nx = x + ox;
      const nz = z + oz;

      // Ridged multifractal
      let f = baseFreq;
      let a = 1;
      let weight = 1;
      let sum = 0;
      let norm = 0;
      for (let o = 0; o < OCT; o++) {
        let n = noise(nx * f, nz * f);
        n = 1 - Math.abs(n * 2 - 1);
        n *= n;
        n *= weight;
        weight = Math.min(1, Math.max(0, n * 1.8));
        sum += n * a;
        norm += a;
        f *= 2.05;
        a *= 0.5;
      }
      let ridge = sum / norm;
      // Large-scale mask so the range has valleys and massifs
      const mask = 0.45 + 0.55 * noise(nx * baseFreq * 0.35 + 50, nz * baseFreq * 0.35 + 50);
      ridge = Math.pow(ridge, 1.15) * mask * 1.6;
      if (ridge > 1) ridge = 1;

      let h = ridge * amp;
      for (let s = 0; s < summitCount; s++) {
        const dx = x - sx[s];
        const dz = z - sz[s];
        const d = Math.sqrt(dx * dx + dz * dz) / sw[s];
        if (d < 3) h += sh[s] * Math.exp(-d * d * 1.2) * (0.85 + 0.3 * noise(nx * 0.0005, nz * 0.0005));
      }

      const k = i * A + j;
      gx[k] = x;
      gy[k] = baseY + h * ramp;
      gz[k] = z;
    }
  }

  const triCount = R * A * 2;
  const positions = new Float32Array(triCount * 9);
  const colors = new Float32Array(triCount * 9);
  let p = 0;

  function pushTri(k0, k1, k2) {
    positions[p++] = gx[k0]; positions[p++] = gy[k0]; positions[p++] = gz[k0];
    positions[p++] = gx[k1]; positions[p++] = gy[k1]; positions[p++] = gz[k1];
    positions[p++] = gx[k2]; positions[p++] = gy[k2]; positions[p++] = gz[k2];
  }

  for (let i = 0; i < R; i++) {
    for (let j = 0; j < A; j++) {
      const j1 = (j + 1) % A;
      const a = i * A + j;
      const b = (i + 1) * A + j;
      const c = i * A + j1;
      const d = (i + 1) * A + j1;
      pushTri(a, c, b);
      pushTri(b, c, d);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.computeVertexNormals(); // non-indexed => faceted normals
  const normals = geometry.getAttribute("normal").array;

  const snow = new THREE.Color("#f2f6fb");
  const lowSnow = new THREE.Color("#e3ecf6");
  const rockA = new THREE.Color("#4a5564");
  const rockB = new THREE.Color("#5d6876");
  const col = new THREE.Color();
  const colRand = mulberry32((seed * 2654435761) >>> 0);

  for (let f = 0; f < triCount; f++) {
    const o = f * 9;
    const ny = normals[o + 1];
    const cy = (positions[o + 1] + positions[o + 4] + positions[o + 7]) / 3;
    const hAbove = cy - baseY;
    const jitter = 1 + (colRand() * 2 - 1) * 0.03;

    if (ny < 0.72) {
      col.copy(rockA).lerp(rockB, Math.min(1, Math.max(0, colRand() * 0.6 + hAbove / 6000)));
    } else if (hAbove < 200) {
      col.copy(lowSnow);
    } else if (hAbove < 450) {
      col.copy(lowSnow).lerp(snow, (hAbove - 200) / 250);
    } else {
      col.copy(snow);
    }
    const r = col.r * jitter;
    const g = col.g * jitter;
    const b = col.b * jitter;
    for (let v = 0; v < 3; v++) {
      const q = o + v * 3;
      colors[q] = r;
      colors[q + 1] = g;
      colors[q + 2] = b;
    }
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.95,
    metalness: 0,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "ranges";
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}
