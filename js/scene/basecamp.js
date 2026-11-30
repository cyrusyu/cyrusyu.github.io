// basecamp.js - small low-poly "basecamp" (A-frame tent, flag with company logo,
// fire ring with logs and a flickering fire, crates, skis) for stops without a 3D cameo. Units: metres, origin
// at ground level centred on the footprint, +Z forward, +Y up. Three.js r170.
import * as THREE from "three";
import { createContactShadow } from "./base.js";
import { mergeStatic } from "./merge.js";

const TENT_W = 7, TENT_H = 5, TENT_D = 6;
const POLE_X = 6.2;          // in tent-local space (tent centred at x = 0)
const POLE_H = 11, POLE_R = 0.12;
const BANNER_W = 4.2, BANNER_H = 3.2, LOGO_S = 2.8;
const BANNER_TOP = 10.6;
const WAVE_AMP = 0.35, WAVE_K = 1.4, WAVE_SPEED = 2.4;

function tri(arr, a, b, c) {
  arr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
}

function buildTentGeometry() {
  const w = TENT_W / 2, h = TENT_H, d = TENT_D / 2;
  const p = [];
  // front (+z) and back (-z) gables
  tri(p, [-w, 0, d], [w, 0, d], [0, h, d]);
  tri(p, [w, 0, -d], [-w, 0, -d], [0, h, -d]);
  // right slope
  tri(p, [w, 0, d], [w, 0, -d], [0, h, -d]);
  tri(p, [w, 0, d], [0, h, -d], [0, h, d]);
  // left slope
  tri(p, [-w, 0, -d], [-w, 0, d], [0, h, d]);
  tri(p, [-w, 0, -d], [0, h, d], [0, h, -d]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

function buildDoorGeometry() {
  const z = TENT_D / 2 + 0.04;
  const p = [];
  tri(p, [-1.3, 0, z], [1.3, 0, z], [0, 3.4, z]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

function ropeLine(from, to) {
  const g = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(...from),
    new THREE.Vector3(...to),
  ]);
  return new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x3a3a3a }));
}

export function createBasecamp({ logoUrl, accent = "#ff5a1f" }) {
  const object = new THREE.Group();
  const inner = new THREE.Group();
  object.add(inner);

  const accentColor = new THREE.Color(accent);

  // --- Tent ---
  const tentMat = new THREE.MeshStandardMaterial({
    color: accentColor, roughness: 0.8, flatShading: true,
  });
  inner.add(new THREE.Mesh(buildTentGeometry(), tentMat));

  const doorMat = new THREE.MeshStandardMaterial({
    color: accentColor.clone().multiplyScalar(0.45), roughness: 0.9, flatShading: true,
  });
  inner.add(new THREE.Mesh(buildDoorGeometry(), doorMat));

  // guy ropes (kept off the pole side's front area and the fire ring)
  inner.add(ropeLine([0, TENT_H, -TENT_D / 2], [0, 0, -TENT_D / 2 - 2.5]));
  inner.add(ropeLine([-1.75, 2.5, 1.5], [-4.6, 0, 2.8]));
  inner.add(ropeLine([1.75, 2.5, -1.5], [4.6, 0, -3.6]));

  // --- Fire ring ---
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x8a8d91, roughness: 0.95, flatShading: true,
  });
  const stoneGeo = new THREE.BoxGeometry(0.7, 0.4, 0.5);
  const ringZ = TENT_D / 2 + 3.6;
  const stones = 6;
  for (let i = 0; i < stones; i++) {
    const a = (i / stones) * Math.PI * 2;
    const s = new THREE.Mesh(stoneGeo, stoneMat);
    s.position.set(Math.cos(a) * 1.1, 0.18, ringZ + Math.sin(a) * 1.1);
    s.rotation.set(0.12 * Math.sin(i * 2.1), -a + Math.PI / 2 + 0.2 * Math.cos(i), 0.1 * Math.cos(i * 1.7));
    inner.add(s);
  }

  // Logs and a small fire in the ring (the flames flicker in update).
  const logMat = new THREE.MeshStandardMaterial({ color: 0x5b4636, roughness: 0.9, flatShading: true });
  for (const turn of [0.6, -0.6]) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.5, 6), logMat);
    log.rotation.set(0, turn, Math.PI / 2);
    log.position.set(0, 0.2, ringZ);
    inner.add(log);
  }
  const flameMat = new THREE.MeshStandardMaterial({
    color: 0xffb347, emissive: 0xff5a1f, emissiveIntensity: 1.8, flatShading: true,
  });
  const flames = new THREE.Group();
  flames.position.set(0, 0.3, ringZ);
  for (const [x, z, h] of [[0, 0, 1.1], [0.22, 0.12, 0.75], [-0.2, -0.1, 0.8]]) {
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.26, h, 6).translate(0, h / 2, 0), flameMat);
    flame.position.set(x, 0, z);
    flames.add(flame);
  }
  inner.add(flames);

  // Supply crates by the tent, and skis and poles stuck in the snow.
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.9, flatShading: true });
  for (const [x, y, z, s, turn] of [[-4.3, 0.45, 1.6, 0.9, 0.3], [-4.1, 1.18, 1.5, 0.56, -0.2], [-4.6, 0.32, 0.2, 0.64, 0.9]]) {
    const crate = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), crateMat);
    crate.position.set(x, y, z);
    crate.rotation.y = turn;
    inner.add(crate);
  }
  const skiMat = new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.6, flatShading: true });
  const stickMat = new THREE.MeshStandardMaterial({ color: 0x2a2e33, roughness: 0.6 });
  for (const [x, lean, mat, w] of [[3.7, 0.12, skiMat, 0.12], [4.0, 0.08, skiMat, 0.12], [4.45, -0.1, stickMat, 0.04], [4.6, -0.16, stickMat, 0.04]]) {
    const ski = new THREE.Mesh(new THREE.BoxGeometry(w, 1.9, w < 0.1 ? w : 0.05), mat);
    ski.position.set(x, 0.85, 2.4);
    ski.rotation.z = lean;
    inner.add(ski);
  }
  // Grounds the tent: the sun's shadow map is far too coarse to.
  const shadow = createContactShadow(TENT_W * 1.25, TENT_D * 1.3, 0.4);
  inner.add(shadow);

  // --- Flag pole ---
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.6 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(POLE_R, POLE_R, POLE_H, 8), poleMat);
  pole.position.y = POLE_H / 2;
  const flag = new THREE.Group();
  flag.position.set(POLE_X, 0, 0);
  flag.add(pole);

  // --- Banner (white backing + square logo plane, both waved) ---
  const tex = new THREE.TextureLoader().load(logoUrl);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  // Geometries are translated so local x = distance from the pole.
  const bannerGeo = new THREE.PlaneGeometry(BANNER_W, BANNER_H, 10, 6);
  bannerGeo.translate(BANNER_W / 2, 0, 0);
  const bannerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, side: THREE.DoubleSide, roughness: 0.9,
  });
  const banner = new THREE.Mesh(bannerGeo, bannerMat);

  const logoGeo = new THREE.PlaneGeometry(LOGO_S, LOGO_S, 10, 6);
  logoGeo.translate((BANNER_W - LOGO_S) / 2 + LOGO_S / 2, 0, 0.03);
  const logoMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, map: tex, side: THREE.DoubleSide, roughness: 0.9, transparent: true,
  });
  const logo = new THREE.Mesh(logoGeo, logoMat);

  const bannerGroup = new THREE.Group();
  bannerGroup.position.set(POLE_R, BANNER_TOP - BANNER_H / 2, 0);
  bannerGroup.add(banner, logo);
  flag.add(bannerGroup);
  inner.add(flag);

  // Cache original positions once.
  const waves = [bannerGeo, logoGeo].map((geo) => ({
    geo,
    pos: geo.attributes.position,
    orig: new Float32Array(geo.attributes.position.array),
  }));

  function update(time) {
    flames.children.forEach((flame, k) => {
      flame.scale.y = 0.8 + 0.25 * Math.sin(time * 11 + k * 2.1) + 0.1 * Math.sin(time * 23 + k);
    });
    const phase = time * WAVE_SPEED;
    for (let w = 0; w < waves.length; w++) {
      const { geo, pos, orig } = waves[w];
      const arr = pos.array;
      for (let i = 0; i < arr.length; i += 3) {
        const x = orig[i];
        arr[i + 2] = orig[i + 2] + WAVE_AMP * Math.sin(x * WAVE_K - phase) * (x / BANNER_W);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    }
  }
  update(0);

  // Shadows
  inner.traverse((o) => {
    if (o.isMesh && o !== shadow && o.parent !== flames) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  // Stones, logs, crates and skis draw as one mesh per material; the fire and flag keep moving.
  mergeStatic(inner, (o) => o === flames || o === bannerGroup);

  // Centre footprint on origin, sit on ground.
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const center = box.getCenter(new THREE.Vector3());
  inner.position.set(-center.x, 0, -center.z);
  const size = box.getSize(new THREE.Vector3());

  return { object, size, update };
}
