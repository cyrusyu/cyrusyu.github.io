// Packs a part's exported meshes (binary STL, one per body, listed in parts.json) into the one small file its
// project card loads: node tools/parts/pack.mjs <folder with parts.json> <out.bin> [crease angle]
//
// The file is deflated: a length, a JSON header, then each mesh's 16-bit positions, 8-bit normals and indices, stored
// as differences so they pack tightly. js/parts/shaper.js unpacks it. Copies of one mesh are stored once.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { deflateRawSync } from "node:zlib";

const [from, out, angle = "32"] = process.argv.slice(2);
const crease = Math.cos((+angle * Math.PI) / 180);
const list = JSON.parse(readFileSync(join(from, "parts.json"), "utf8"));

function readStl(file) {
  const b = readFileSync(file);
  const count = b.readUInt32LE(80);
  if (b.length !== 84 + count * 50) throw new Error(`${file}: not a binary STL`);
  const p = new Float32Array(count * 9);
  for (let i = 0; i < count; i += 1) for (let k = 0; k < 9; k += 1) p[i * 9 + k] = b.readFloatLE(84 + i * 50 + 12 + k * 4);
  return p;
}

/** Shares vertices, and smooths across every edge flatter than the crease angle. */
function weld(p) {
  const ids = new Map();
  const at = [];
  const corner = new Uint32Array(p.length / 3);
  for (let i = 0; i < corner.length; i += 1) {
    const key = `${Math.round(p[i * 3] * 2000)},${Math.round(p[i * 3 + 1] * 2000)},${Math.round(p[i * 3 + 2] * 2000)}`;
    if (!ids.has(key)) { ids.set(key, at.length); at.push([p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]); }
    corner[i] = ids.get(key);
  }
  const faces = [];
  const around = at.map(() => []);
  for (let i = 0; i < corner.length; i += 3) {
    const v = [corner[i], corner[i + 1], corner[i + 2]];
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
    const [a, b, c] = v.map((k) => at[k]);
    const u = b.map((x, k) => x - a[k]);
    const w = c.map((x, k) => x - a[k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const size = Math.hypot(...n);
    if (size < 1e-9) continue;
    const face = { v, n: n.map((x) => x / size), w: [] };
    for (let k = 0; k < 3; k += 1) {
      const [o, q, r] = [at[v[k]], at[v[(k + 1) % 3]], at[v[(k + 2) % 3]]];
      const d = q.map((x, j) => x - o[j]);
      const e = r.map((x, j) => x - o[j]);
      face.w[k] = Math.acos(Math.max(-1, Math.min(1, (d[0] * e[0] + d[1] * e[1] + d[2] * e[2]) / (Math.hypot(...d) * Math.hypot(...e) || 1))));
      around[v[k]].push([face, k]);
    }
    faces.push(face);
  }
  const points = [];
  const normals = [];
  const index = [];
  const seen = new Map();
  for (const face of faces) for (let k = 0; k < 3; k += 1) {
    const n = [0, 0, 0];
    for (const [other, j] of around[face.v[k]]) {
      if (other.n[0] * face.n[0] + other.n[1] * face.n[1] + other.n[2] * face.n[2] < crease) continue;
      for (let c = 0; c < 3; c += 1) n[c] += other.n[c] * other.w[j];
    }
    const size = Math.hypot(...n) || 1;
    const q = n.map((x) => Math.round((x / size) * 127));
    const key = `${face.v[k]},${q}`;
    if (!seen.has(key)) { seen.set(key, points.length); points.push(at[face.v[k]]); normals.push(q); }
    index.push(seen.get(key));
  }
  return { points, normals, index };
}

const zig = (v) => (v << 1) ^ (v >> 31);
const blobs = [];
let size = 0;
const store = (array) => { const b = Buffer.from(array.buffer, array.byteOffset, array.byteLength); blobs.push(b); size += b.length; };
const meshes = [];
const parts = [];
let triangles = 0;
for (const { file, color } of list.parts) {
  const soup = readStl(join(from, file));
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  soup.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); });
  triangles += soup.length / 9;
  // The same body somewhere else?
  let mesh = meshes.findIndex((m) => m.soup.length === soup.length && m.soup.every((v, i) => Math.abs(v - m.min[i % 3] - (soup[i] - min[i % 3])) < 0.002));
  if (mesh < 0) {
    const { points, normals, index } = weld(soup);
    const n = points.length;
    const step = Math.max(...max.map((v, i) => v - min[i])) / 65535 || 1;
    const position = new Uint16Array(n * 3); // all x, then all y, then all z
    const normal = new Uint8Array(n * 3);
    for (let c = 0; c < 3; c += 1) for (let i = 0, last = 0, lastN = 0; i < n; i += 1) {
      const v = Math.round((points[i][c] - min[c]) / step);
      let d = v - last; if (d > 32767) d -= 65536; if (d < -32768) d += 65536;
      position[c * n + i] = zig(d) & 0xffff; last = v;
      normal[c * n + i] = (normals[i][c] - lastN) & 0xff; lastN = normals[i][c];
    }
    const steps = new Uint32Array(index.length); // how far back from the newest vertex
    let top = 0;
    index.forEach((v, i) => { steps[i] = top - v; if (v === top) top += 1; });
    const low = Uint8Array.from({ length: position.length * 2 }, (_, i) => (i < position.length ? position[i] & 0xff : position[i - position.length] >> 8));
    const wide = steps.some((v) => v > 65535) ? 4 : 2;
    const back = new Uint8Array(steps.length * wide);
    steps.forEach((v, i) => { for (let k = 0; k < wide; k += 1) back[k * steps.length + i] = (v >>> (8 * k)) & 0xff; });
    mesh = meshes.push({ soup, min, about: { n, i: index.length, wide, min, step, at: size } }) - 1;
    store(low); store(normal); store(back);
  }
  parts.push({ name: file.replace(/\.stl$/, ""), color, mesh, offset: min.map((v, i) => +(v - meshes[mesh].min[i]).toFixed(4)) });
}
const head = Buffer.from(JSON.stringify({ meshes: meshes.map((m) => m.about), parts }));
const length = Buffer.alloc(4);
length.writeUInt32LE(head.length);
const packed = deflateRawSync(Buffer.concat([length, head, ...blobs]), { level: 9 });
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, packed);
console.log(`${out}: ${parts.length} bodies, ${meshes.length} meshes, ${triangles} triangles, ${(packed.length / 1024).toFixed(0)} KB`);
