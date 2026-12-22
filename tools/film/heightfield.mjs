// Turns the site's 512 px heightmap into a 4096 px one with real mountain detail:
// smooth upsampling, ridged rock detail, then water erosion for gullies.
// node heightfield.mjs <terrain.png> <out.f32>
import { readPng } from "./png.mjs";
import { writeFileSync } from "node:fs";
const [input, output] = process.argv.slice(2);
const { data, width: W, channels: C } = readPng(input);
const SIZE = (W - 1) * 22.93;
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const src = new Float32Array(W * W);
for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x, h = (W - 1) / 2;
  const e = data[i * C] * 256 + data[i * C + 1] + data[i * C + 2] / 256 - 32768;
  const f = ss(0.8, 1.02, Math.hypot(x - h, y - h) / h); // same edge as js/scene/terrain.js
  src[i] = e * (1 - f) + 980 * f;
}
const cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
function resample(s, n, m) {
  const mid = new Float32Array(n * m), out = new Float32Array(m * m), k = (n - 1) / (m - 1), cl = (v) => Math.min(n - 1, Math.max(0, v));
  for (let x = 0; x < m; x++) { const p = x * k, i = Math.min(n - 2, Math.floor(p)), t = p - i;
    for (let y = 0; y < n; y++) mid[y * m + x] = cr(s[y * n + cl(i - 1)], s[y * n + i], s[y * n + cl(i + 1)], s[y * n + cl(i + 2)], t); }
  for (let y = 0; y < m; y++) { const p = y * k, i = Math.min(n - 2, Math.floor(p)), t = p - i, a = cl(i - 1) * m, b = i * m, c = cl(i + 1) * m, d = cl(i + 2) * m;
    for (let x = 0; x < m; x++) out[y * m + x] = cr(mid[a + x], mid[b + x], mid[c + x], mid[d + x], t); }
  return out;
}
function blur(s, n, r) {
  let a = s;
  for (let pass = 0; pass < 2; pass++) for (const [st, ln] of [[1, n], [n, 1]]) {
    const o = new Float32Array(n * n);
    for (let j = 0; j < n; j++) { let sum = 0; const b = j * ln; const at = (i) => a[b + Math.min(n - 1, Math.max(0, i)) * st];
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < n; i++) { o[b + i * st] = sum / (2 * r + 1); sum += at(i + r + 1) - at(i - r); } }
    a = o;
  }
  return a;
}
// gradient noise
const P = new Uint8Array(512); { let s = 12345; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; const p = [...Array(256).keys()]; for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) P[i] = p[i & 255]; }
const GX = Float32Array.from({ length: 256 }, (_, i) => Math.cos(i * 0.0245437)), GY = Float32Array.from({ length: 256 }, (_, i) => Math.sin(i * 0.0245437));
function noise(x, y) {
  const X = Math.floor(x), Y = Math.floor(y), u = x - X, v = y - Y, a = u * u * u * (u * (u * 6 - 15) + 10), b = v * v * v * (v * (v * 6 - 15) + 10);
  const g = (i, j) => { const h = P[P[(X + i) & 255] + ((Y + j) & 255)]; return GX[h] * (u - i) + GY[h] * (v - j); };
  const p = g(0, 0) + a * (g(1, 0) - g(0, 0)), q = g(0, 1) + a * (g(1, 1) - g(0, 1));
  return (p + b * (q - p)) * 1.5;
}
const slopeOf = (h, n, x, y, cell) => { const l = Math.max(0, x - 1), r = Math.min(n - 1, x + 1), t = Math.max(0, y - 1), b = Math.min(n - 1, y + 1); return Math.hypot(h[y * n + r] - h[y * n + l], h[b * n + x] - h[t * n + x]) / (2 * cell); };

const N = 2048, cell = SIZE / (N - 1);
let h = resample(src, W, N);
{ // ridged detail, strongest on steep ground, none on flats (so the map's edges still meet)
  const base = h.slice();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const s = ss(0.12, 0.95, slopeOf(base, N, x, y, cell)); if (s <= 0) continue;
    const wx = x * cell, wy = y * cell;
    const q1 = noise(wx / 210, wy / 210) * 60, q2 = noise(wx / 210 + 40, wy / 210 + 9) * 60;
    let sum = 0, amp = 52, wl = 420, prev = 1;
    for (let o = 0; o < 6; o++) { const r = 1 - Math.abs(noise((wx + q1) / wl + o * 17.3, (wy + q2) / wl - o * 9.1)); const v = r * r * prev; sum += (v - 0.45) * amp; prev = Math.min(1, v * 1.4); amp *= 0.52; wl *= 0.47; }
    h[y * N + x] += sum * s;
  }
}
{ // droplet erosion
  let seed = 99; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const start = h.slice();
  for (let d = 0; d < 1500000; d++) {
    let x = 2 + rnd() * (N - 5), y = 2 + rnd() * (N - 5), dx = 0, dy = 0, v = 1, water = 1, sed = 0;
    for (let s = 0; s < 56; s++) {
      const X = x | 0, Y = y | 0, u = x - X, w = y - Y, i = Y * N + X;
      const a = h[i], b = h[i + 1], c = h[i + N], e = h[i + N + 1];
      const gx = (b - a) * (1 - w) + (e - c) * w, gy = (c - a) * (1 - u) + (e - b) * u;
      const H = a * (1 - u) * (1 - w) + b * u * (1 - w) + c * (1 - u) * w + e * u * w;
      dx = dx * 0.08 - gx * 0.92; dy = dy * 0.08 - gy * 0.92; const L = Math.hypot(dx, dy); if (L < 1e-5) break; dx /= L; dy /= L;
      x += dx; y += dy; if (x < 2 || y < 2 || x > N - 4 || y > N - 4) break;
      const X2 = x | 0, Y2 = y | 0, u2 = x - X2, w2 = y - Y2, k = Y2 * N + X2;
      const dh = h[k] * (1 - u2) * (1 - w2) + h[k + 1] * u2 * (1 - w2) + h[k + N] * (1 - u2) * w2 + h[k + N + 1] * u2 * w2 - H;
      const cap = Math.min(6, Math.max(-dh / cell, 0.02) * v * water * 5);
      if (sed > cap || dh > 0) { const m = dh > 0 ? Math.min(dh, sed) : (sed - cap) * 0.25; sed -= m; h[i] += m * (1 - u) * (1 - w); h[i + 1] += m * u * (1 - w); h[i + N] += m * (1 - u) * w; h[i + N + 1] += m * u * w; }
      else { const m = Math.min((cap - sed) * 0.28, -dh) * 0.22; sed += m;
        h[i] -= m; h[i + 1] -= m; h[i + N] -= m; h[i + N + 1] -= m; h[i - 1] -= m * 0.45; h[i - N] -= m * 0.45; h[i + 2] -= m * 0.3; h[i + 2 * N] -= m * 0.3; }
      v = Math.sqrt(Math.max(0.05, v * v - dh * 0.12)); if (v > 4) v = 4; water *= 0.975;
    }
  }
  // Keep the real mountain's shape: erosion may only carve or fill so much at any one point.
  for (let i = 0; i < h.length; i++) { const c = h[i] - start[i]; h[i] = start[i] + 15 * Math.tanh(c / 24); }
  let most = 0; for (let i = 0; i < h.length; i++) most = Math.max(most, Math.abs(h[i] - start[i])); console.log("largest erosion change (m)", most.toFixed(1));
}
{ // snow settles: gentle ground is smoothed over, steep rock keeps its edges
  const soft = blur(h, N, 2);
  const o = h.slice();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x; h[i] = o[i] + (soft[i] - o[i]) * (1 - 0.75 * ss(0.45, 0.95, slopeOf(soft, N, x, y, cell))); }
}
const M = 4096, fine = resample(h, N, M), c2 = SIZE / (M - 1);
for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) { // rock texture down to a few metres
  const s = ss(0.55, 1.2, slopeOf(fine, M, x, y, c2)); if (s <= 0) continue;
  const wx = x * c2, wy = y * c2; fine[y * M + x] += s * ((0.5 - Math.abs(noise(wx / 26, wy / 26))) * 5 + (0.5 - Math.abs(noise(wx / 11 + 5, wy / 11))) * 2.2);
}
writeFileSync(output, Buffer.from(fine.buffer));
let hi = 0; for (let i = 0; i < fine.length; i++) if (fine[i] > fine[hi]) hi = i;
console.log("summit", fine[hi].toFixed(0), "at", ((hi % M) * c2 - SIZE / 2).toFixed(0), (Math.floor(hi / M) * c2 - SIZE / 2).toFixed(0));
let so = 0; for (let i = 0; i < src.length; i++) if (src[i] > src[so]) so = i; console.log("source summit", src[so].toFixed(0), so % W, Math.floor(so / W));
