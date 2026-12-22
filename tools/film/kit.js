import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Seeded random numbers, so every render of the film builds the same things. */
export function seeded(seed) { let s = seed; return () => (s = (s * 48271) % 2147483647) / 2147483647; }
const paint = (g, fn) => { if (g.index) g = g.toNonIndexed(); g.deleteAttribute("uv"); g.computeVertexNormals(); const p = g.attributes.position, n = g.attributes.normal, c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) c.set(fn(p.getX(i), p.getY(i), p.getZ(i), n.getY(i)), i * 3); g.setAttribute("color", new THREE.BufferAttribute(c, 3)); return g; };

/** A detailed snow-laden conifer, 1 m tall: whorls of drooping boughs with side twigs. */
export function conifer(seed, tiers = 30, steps = 6) {
  const r = seeded(seed), pos = [], col = [], nor = [];
  const tri = (a, b, c, ca, cb, cc, up) => { pos.push(...a, ...b, ...c); col.push(...ca, ...cb, ...cc); for (const p of [a, b, c]) { const l = Math.hypot(p[0], p[2]) || 1; const v = [p[0] / l * 0.55, up, p[2] / l * 0.55], m = Math.hypot(...v); nor.push(v[0] / m, v[1] / m, v[2] / m); } };
  const needle = () => { const k = 0.6 + r() * 0.8; return [0.016 * k, 0.034 * k, 0.022 * k]; }, snow = () => { const k = 0.78 + r() * 0.14; return [k * 0.96, k * 0.98, k]; };
  for (let t = 0; t < tiers; t++) {
    const f = t / tiers, y = 0.05 + f * 0.93, R = (0.185 * (1 - f) ** 0.8 + 0.008) * (0.85 + r() * 0.3), n = Math.round(9 - f * 4), turn = r() * 6.28;
    for (let k = 0; k < n; k++) {
      const a = turn + (k / n) * 6.283 + (r() - 0.5) * 0.5, L = R * (0.7 + r() * 0.5), ca = Math.cos(a), sa = Math.sin(a), lift = 0.12 * (1 - f), loaded = r() < 0.8;
      const at = (u, side) => { const d = L * u; return [ca * d - sa * side, y + lift * 0.18 * u - L * 0.62 * u * u, sa * d + ca * side]; };
      for (let s = 0; s < steps; s++) { // twigs either side, herringbone; snow lies along the top of each
        const u = (s + 0.4) / steps, w = L * (2.2 / steps) * (1 - u * 0.75) * (0.8 + r() * 0.4), root = at(u, 0), next = at(Math.min(1, u + 1.56 / steps), 0);
        for (const side of [-1, 1]) {
          const tip = at(Math.min(1.06, u + 0.3), side * w); tip[1] -= w * 0.4;
          const g = needle(); tri(root, side > 0 ? tip : next, side > 0 ? next : tip, g, g, g, 0.35);
          if (loaded && r() < 0.86) { const h = 0.004 + 0.006 * (1 - f), q = 0.72 + r() * 0.2, c = snow(), m = [root[0] + (tip[0] - root[0]) * q, root[1] + (tip[1] - root[1]) * q + h, root[2] + (tip[2] - root[2]) * q], R1 = [root[0], root[1] + h * 1.4, root[2]], N1 = [next[0], next[1] + h * 1.2, next[2]]; tri(R1, side > 0 ? m : N1, side > 0 ? N1 : m, c, c, c, 1); }
        }
      }
    }
  }
  for (let k = 0; k < 6; k++) { const a = k * 1.047, b = a + 1.047, p = (q, w, y) => [Math.cos(q) * w, y, Math.sin(q) * w], c = [0.05, 0.035, 0.025]; tri(p(a, 0.013, -0.03), p(b, 0.013, -0.03), [0, 0.95, 0], c, c, c, 0.1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/** An expedition camp: geodesic dome tent with a porch, cases, duffels, skis and the company's flag. */
export function expeditionCamp({ logoUrl }) {
  const inner = new THREE.Group(), object = new THREE.Group(); object.add(inner);
  const r = seeded(31), cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, side: THREE.DoubleSide });
  const R = 3.7, H = 4.1, RIBS = 8;
  // The fly is stretched over the poles and sags a little between them.
  const shell = (th, ph) => { const rib = Math.abs(Math.sin(th * RIBS / 2)), c = Math.max(0, Math.cos(ph)) ** 0.72, sag = 1 - 0.075 * rib * Math.sin(Math.min(1.5, ph + 0.35)); return [Math.cos(th) * R * c * sag, H * Math.sin(ph) * (1 - 0.03 * rib * Math.sin(ph * 2)), Math.sin(th) * R * c * sag]; };
  const tp = [], tc = [], NU = 192, NV = 48, orange = [0.78, 0.15, 0.025], dark = [0.12, 0.13, 0.15], pale = [0.62, 0.6, 0.56], white = [0.86, 0.89, 0.93];
  for (let v = 0; v < NV; v++) for (let u = 0; u < NU; u++) {
    const q = [[u, v], [u, v + 1], [u + 1, v], [u + 1, v], [u, v + 1], [u + 1, v + 1]];
    for (const [a, b] of q) { const th = a / NU * 6.28318, ph = b / NV * 1.5708, p = shell(th, ph); tp.push(...p); const panel = Math.floor(a / NU * RIBS) % 2; let c = v < 5 ? dark : ph > 0.95 && panel ? pale : orange; const drift = Math.sin(th * 3 + 1) * 0.13 + Math.sin(th * 7) * 0.06 + Math.sin(th * 19 + ph * 9) * 0.05; const s = Math.min(1, Math.max(0, (ph - 1.12 - drift) / 0.12)) * 0.9 + (v < 2 ? 0.8 : 0) * (0.5 + 0.5 * Math.sin(th * 11)); tc.push(...c.map((k, i) => k + (white[i] - k) * Math.min(1, s))); }
  }
  let tent = new THREE.BufferGeometry(); tent.setAttribute("position", new THREE.Float32BufferAttribute(tp, 3)); tent.setAttribute("color", new THREE.Float32BufferAttribute(tc, 3));
  tent.computeVertexNormals();
  inner.add(new THREE.Mesh(tent, cloth));
  const pole = new THREE.MeshStandardMaterial({ color: 0xc9ced4, metalness: 0.9, roughness: 0.32 }), black = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.6 }), cord = new THREE.MeshStandardMaterial({ color: 0xd8dade, roughness: 0.8 });
  const tubes = []; for (let k = 0; k < RIBS; k++) { const th = (k / RIBS) * 6.28318, pts = []; for (let i = 0; i <= 16; i++) { const p = shell(th, i / 16 * 1.5708); pts.push(new THREE.Vector3(p[0] * 1.012, p[1] * 1.008 + 0.01, p[2] * 1.012)); } tubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.045, 6)); }
  inner.add(new THREE.Mesh(mergeGeometries(tubes), black));
  // Porch: a tunnel with the door rolled open and warm light inside.
  const porch = []; { const N = 28, W = 1.45, T = 2.5, z0 = 2.7, z1 = 4.9; const arch = (i, z, k) => { const a = Math.PI * i / N; return [Math.cos(a) * W * k, Math.max(0, Math.sin(a)) ** 0.8 * T * k * (1 - (z - z0) * 0.09), z]; }; for (let j = 0; j < 10; j++) for (let i = 0; i < N; i++) { const a = z0 + (z1 - z0) * j / 10, b = z0 + (z1 - z0) * (j + 1) / 10; porch.push(...arch(i, a, 1), ...arch(i, b, 1), ...arch(i + 1, a, 1), ...arch(i + 1, a, 1), ...arch(i, b, 1), ...arch(i + 1, b, 1)); } }
  const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.Float32BufferAttribute(porch, 3)); inner.add(new THREE.Mesh(paint(pg, (x, y, z, ny) => ny > 0.86 && Math.sin(x * 9 + z * 5) > -0.4 ? white : orange), cloth));
  const doorway = new THREE.Shape(); doorway.moveTo(-1.42, 0); for (let i = 0; i <= 24; i++) { const a = Math.PI - Math.PI * i / 24; doorway.lineTo(Math.cos(a) * 1.42, Math.max(0, Math.sin(a)) ** 0.8 * 2.2); } 
  const glowIn = new THREE.Mesh(new THREE.ShapeGeometry(doorway), new THREE.MeshStandardMaterial({ color: 0x3a2412, emissive: 0xff9a45, emissiveIntensity: 1.1, roughness: 1 })); glowIn.position.z = 3.5; inner.add(glowIn);
  inner.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 21 }, (_, i) => { const a = Math.PI * i / 20; return new THREE.Vector3(Math.cos(a) * 1.46, Math.max(0, Math.sin(a)) ** 0.8 * 2.02, 4.9); })), 40, 0.05, 6), black));
  // Guy lines, pegs and a bank of snow shovelled over the skirt.
  const ropes = []; for (let k = 0; k < RIBS; k++) { const th = ((k + 0.5) / RIBS) * 6.28318; if (Math.abs(Math.atan2(Math.sin(th - 1.571), Math.cos(th - 1.571))) < 0.5) continue; const a = new THREE.Vector3(...shell(th - 0.39, 0.75)), b = new THREE.Vector3(Math.cos(th) * 5.4, 0.05, Math.sin(th) * 5.4); ropes.push(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, 0.016, 4)); }
  inner.add(new THREE.Mesh(mergeGeometries(ropes), cord));
  const bank = new THREE.TorusGeometry(R * 1.02, 0.42, 10, 120).rotateX(Math.PI / 2); { const p = bank.attributes.position; for (let i = 0; i < p.count; i++) { const th = Math.atan2(p.getZ(i), p.getX(i)), k = 0.75 + 0.3 * Math.sin(th * 5) + 0.2 * Math.sin(th * 13 + 1); const door = Math.exp(-((th - 1.571) ** 2) / 0.12); p.setY(i, p.getY(i) * k * (1 - door) - 0.05 - door); } bank.computeVertexNormals(); }
  const snow = new THREE.MeshStandardMaterial({ color: 0xe8eef6, roughness: 0.95 }); inner.add(new THREE.Mesh(bank, snow));
  // Hard cases and duffels.
  const box = (w, h, d, x, y, z, turn, m) => { const o = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 4, 0.06), m); o.position.set(x, y + h / 2, z); o.rotation.y = turn; inner.add(o); return o; };
  const yellow = new THREE.MeshStandardMaterial({ color: 0xc98a10, roughness: 0.5 }), grey = new THREE.MeshStandardMaterial({ color: 0x3a4148, roughness: 0.55 }), red = new THREE.MeshStandardMaterial({ color: 0x9c1f14, roughness: 0.75 });
  box(1.5, 0.75, 0.95, -4.3, 0, 2.9, 0.3, grey); box(1.1, 0.55, 0.75, -4.25, 0.75, 2.85, 0.1, yellow); box(1.0, 0.6, 0.7, -3.2, 0, 4.1, -0.5, yellow);
  for (const [x, y, z, s] of [[-4.3, 1.3, 2.85, 1.02], [-3.2, 0.6, 4.1, 0.9]]) { const cap = new THREE.Mesh(new RoundedBoxGeometry(s, 0.12, s * 0.66, 5, 0.06), snow); cap.position.set(x, y + 0.03, z); cap.rotation.y = x < -4 ? 0.1 : -0.5; inner.add(cap); }
  for (const [x, z, a] of [[3.3, 4.0, 0.5], [3.9, 3.2, 1.1]]) { const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.36, 1.05, 8, 20), red); bag.rotation.set(Math.PI / 2, 0, a); bag.scale.set(1, 1, 0.82); bag.position.set(x, 0.3, z); inner.add(bag); }
  // Skis and poles planted by the porch.
  for (const [x, lean, w, m, h] of [[2.1, 0.07, 0.17, red, 3.0], [2.36, 0.02, 0.17, red, 3.0], [2.7, -0.08, 0.05, pole, 2.1], [2.9, -0.13, 0.05, pole, 2.1]]) { const ski = new THREE.Mesh(w < 0.1 ? new THREE.CylinderGeometry(0.025, 0.025, h, 8) : new RoundedBoxGeometry(w, h, 0.045, 3, 0.02), m); ski.position.set(x, h / 2 - 0.35, 4.5); ski.rotation.z = lean; ski.rotation.x = -0.06; inner.add(ski); }
  // Flag.
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 11, 16), pole); mast.position.set(6.2, 5.5, 0); inner.add(mast);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), pole); ball.position.set(6.2, 11.05, 0); inner.add(ball);
  const W = 4.2, Hf = 3.2, L = 2.7, flagGeo = new THREE.PlaneGeometry(W, Hf, 60, 40).translate(W / 2, 0, 0);
  const canvas = document.createElement("canvas"); canvas.width = 1050; canvas.height = 800; const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const ready = new Promise((done) => { const i = new Image(); i.onload = () => { const c = canvas.getContext("2d"); c.fillStyle = "#f3f3f1"; c.fillRect(0, 0, 1050, 800); const s = L / W * 1050; c.drawImage(i, (1050 - s) / 2, (800 - s) / 2, s, s); map.needsUpdate = true; done(); }; i.src = logoUrl; });
  const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.85 })); flag.position.set(6.26, 9.2, 0); inner.add(flag);
  const rest = flagGeo.attributes.position.array.slice();
  function update(time) {
    const a = flagGeo.attributes.position.array;
    for (let i = 0; i < a.length; i += 3) { const x = rest[i], y = rest[i + 1], k = x / W; a[i + 2] = k * (0.34 * Math.sin(x * 1.7 - time * 4.2 + y * 0.35) + 0.12 * Math.sin(x * 4.1 - time * 7 - y * 0.9)); a[i] = x * (1 - 0.05 * k); a[i + 1] = y - 0.22 * k * k + 0.05 * k * Math.sin(x * 2.3 - time * 5); }
    flagGeo.attributes.position.needsUpdate = true; flagGeo.computeVertexNormals();
  }
  update(0);
  inner.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); glowIn.castShadow = false;
  const bounds = new THREE.Box3().setFromObject(inner), centre = bounds.getCenter(new THREE.Vector3());
  inner.position.set(-centre.x, 0, -centre.z);
  void r;
  return { object, size: bounds.getSize(new THREE.Vector3()), update, ready };
}
