import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/**
 * Film-grade vehicles, from the full Sketchfab downloads unpacked in .film-cache/models (never in the repo:
 * the semi's licence allows renders of it but not sharing the file). Each comes back like the site's own
 * props: nose along +Z, wheels on y = 0, centred, scaled to `length` metres.
 */
const DIR = "/.film-cache/models/";
const loader = new GLTFLoader();
const paint = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.38, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, ...o });
const matt = (color, roughness = 0.7, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const glass = (color, opacity, o = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.04, metalness: 0, transparent: true, opacity, clearcoat: 1, clearcoatRoughness: 0.02, ...o });
const chrome = () => matt(0xd5d8dc, 0.12, 1), alloy = () => matt(0xb9bdc3, 0.3, 0.9), tyre = () => matt(0x111214, 0.88), plastic = () => matt(0x17181a, 0.62), cabin = () => matt(0x1b1c1f, 0.85);

/** Swaps materials by name: rules are [pattern, material]; the first match wins. */
function dress(root, rules) {
  const seen = new Set();
  root.traverse((o) => { if (!o.isMesh) return; const name = o.material.name; const rule = rules.find(([p]) => p.test(name)); if (rule) { if (!rule[1]) o.visible = false; else o.material = rule[1]; } else seen.add(name); });
  return [...seen];
}

const SPECS = {
  miata: {
    turn: Math.PI,
    prepare(root) {
      dress(root, [[/^carpaint/, paint(0xf1f1ec)], [/^windowglass/, glass(0x0b1014, 0.62)], [/^clearglass/, glass(0xe8eef2, 0.28)], [/^redglass/, glass(0x9c0a08, 0.88)], [/^orangeglass/, glass(0xe06a10, 0.85)],
        [/^tire/, tyre()], [/^material$/, alloy()], [/^chrome|^mirror/, chrome()], [/^brakedisk|^mattemetal/, matt(0x8d9094, 0.35, 0.9)], [/^black/, plastic()], [/^interior/, cabin()], [/^LicPlate_(black|blue|yellow)/, null], [/^LicPlate_white/, matt(0xe9e9e6, 0.5)]]);
    },
  },
  model3: {
    turn: Math.PI,
    prepare(root) {
      dress(root, [[/^primary$/, paint(0xf2f3f4)], [/^glass/, glass(0x07090b, 0.82)], [/^tembus_red/, glass(0xa50d0a, 0.9)]]);
      root.traverse((o) => { if (o.isMesh && o.material.map) o.material.map.anisotropy = 16; });
    },
  },
  semi: {
    turn: Math.PI,
    prepare(root, gltf) {
      const mixer = new THREE.AnimationMixer(root); mixer.clipAction(gltf.animations[0]).play(); mixer.setTime(0); // doors, hood and seats shut
      root.traverse((o) => { if (o.isMesh && /^Pearl_White/.test(o.material.name)) o.userData.shell = true; });
      dress(root, [[/^Pearl_White/, paint(0xeff0f1, { side: THREE.DoubleSide })], [/^GlassSkybox/, glass(0x05070a, 0.88)], [/^Glass_Lights/, glass(0xdfe6ea, 0.3)]]);
      root.traverse((o) => { if (o.isMesh) o.material.side = THREE.DoubleSide; });
      // The sleeper's rear wall is missing from the model: close it with a satin black panel just inside the fairing.
      const shell = new THREE.Box3(); root.traverse((o) => { if (o.isMesh && o.userData.shell) shell.expandByObject(o, true); });
      const w = shell.max.x - shell.min.x, h = shell.max.y - shell.min.y, back = shell.max.z - w * 0.05, foot = shell.min.y + h * 0.3, arch = new THREE.Shape(), a = w * 0.455, top = h * 0.68, q = w * 0.12;
      arch.moveTo(-a, 0); arch.lineTo(a, 0); arch.lineTo(a, top - q); arch.quadraticCurveTo(a, top, a - q, top); arch.lineTo(q - a, top); arch.quadraticCurveTo(-a, top, -a, top - q);
      const wall = new THREE.Mesh(new THREE.ShapeGeometry(arch, 12), new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.45, side: THREE.DoubleSide })); wall.position.set((shell.min.x + shell.max.x) / 2, foot, back);
      const holder = new THREE.Group(); root.parent?.remove(root); root.updateMatrixWorld(true); holder.applyMatrix4(root.matrixWorld.clone().invert()); holder.add(wall); root.add(holder);
    },
  },
  excavator: {
    turn: 0,
    async prepare(root) {
      // Blank the maker's lettering: cover it with clean paint from the same sheet (x, y, w, h in 480ths).
      const patches = { Yellow_1001: [[160, 88, 84, 30, 314, 88, 62, 30], [60, 258, 88, 34, 214, 258, 88, 34]], Yellow_1002: [[0, 174, 82, 34, 245, 150, 80, 34], [419, 94, 44, 78, 370, 6, 40, 62], [407, 222, 44, 15, 396, 180, 44, 15]] };
      const done = new Map();
      root.traverse((o) => {
        if (!o.isMesh) return; const m = o.material, list = patches[m.name]; if (!list || !m.map) return;
        if (!done.has(m.name)) { const i = m.map.image, c = document.createElement("canvas"); c.width = i.width; c.height = i.height; const g = c.getContext("2d"), k = i.width / 480; g.drawImage(i, 0, 0); for (const [x, y, w, h, sx, sy, sw, sh] of list) g.drawImage(i, sx * k, sy * k, sw * k, sh * k, x * k, y * k, w * k, h * k); const t = m.map.clone(); t.source = new THREE.Source(c); t.anisotropy = 16; t.needsUpdate = true; done.set(m.name, t); }
        m.map = done.get(m.name);
      });
      shrink(root, (n) => (/^Yellow/.test(n) ? 2048 : /^(Black|Violet)_/.test(n) ? 1024 : 512));
    },
  },
  van: {
    turn: 0,
    prepare(root) {
      return dress(root, [[/^CmlBody2/, paint(0xf0f1f1)], [/Plastik|_Siyah$|^Davlumbaz|^RadyatorGri|^AynaSin_Ceki|^DisT_Silecek|^SopicT|^Yanak/, plastic()], [/Krom|^AynaSinCam|^Aynalar|^Aynaa/, chrome()],
        [/^EXT_tire|^IlkMat/, tyre()], [/^TTenekeJ$/, matt(0xa9adb2, 0.38, 0.85)], [/^StopRed|^StopCamDis|^DisT_Red|^ArkaReflektor/, glass(0x9c0b09, 0.92)], [/^OnSinPark|^Sinyal/, matt(0xd86a14, 0.35)], [/^Farcam/, glass(0xe9eff3, 0.2)], [/^Discam|^iccam/, glass(0x070a0d, 0.8)],
        [/^Reflektor|^FarT$|^FarLed|^AmpulFar$/, chrome()], [/^GeriBeya|^KMaskesii/, matt(0xdcdfe1, 0.3)], [/^IntT|^Paspas|^Android|^Klima|^Kadran|^Telizgara/, cabin()], [/^DisT/, plastic()]]);
    },
  },
  truck: {
    turn: Math.PI,
    async prepare(root, gltf) {
      // The file uses the retired specular-glossiness format; rebuild its material from the same three textures.
      const def = gltf.parser.json.materials[0], sg = def.extensions.KHR_materials_pbrSpecularGlossiness, get = async (ref, srgb) => { const t = (await gltf.parser.getDependency("texture", ref.index)).clone(); t.channel = ref.texCoord ?? 0; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 16; t.needsUpdate = true; return t; };
      const map = await get(sg.diffuseTexture, true), normalMap = await get(def.normalTexture), gloss = await get(sg.specularGlossinessTexture), i = gloss.image, c = document.createElement("canvas"); c.width = i.width; c.height = i.height;
      const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, c.width, c.height); for (let k = 0; k < d.data.length; k += 4) { const r = 255 - d.data[k + 3]; d.data[k] = d.data[k + 1] = d.data[k + 2] = r; d.data[k + 3] = 255; } g.putImageData(d, 0, 0);
      const rough = gloss.clone(); rough.source = new THREE.Source(c); rough.needsUpdate = true;
      const m = new THREE.MeshPhysicalMaterial({ map, normalMap, roughnessMap: rough, roughness: 1, metalness: 0, side: THREE.DoubleSide, clearcoat: 0.35, clearcoatRoughness: 0.2 });
      root.traverse((o) => { if (o.isMesh) { o.material = m; o.geometry = dropFloor(o); } });
    },
  },
};

/** Shrinks a model's textures to at most `max(material name)` pixels: at film size the difference can't be seen, and the GPU's memory is finite. */
function shrink(root, max) {
  const done = new Map();
  root.traverse((o) => { if (!o.isMesh) return; for (const key of ["map", "normalMap", "roughnessMap", "metalnessMap", "aoMap", "emissiveMap"]) { const t = o.material[key]; if (!t || done.has(t.source)) continue; const i = t.image, size = max(o.material.name); done.set(t.source, true); if (!i || i.width <= size) continue; const c = document.createElement("canvas"); c.width = size; c.height = Math.round(size * i.height / i.width); c.getContext("2d").drawImage(i, 0, 0, c.width, c.height); i.close?.(); t.source.data = c; t.source.needsUpdate = true; t.needsUpdate = true; } });
}

/** The food truck stands on a modelled slab: leave out the triangles lying at the very bottom. */
function dropFloor(mesh) {
  mesh.updateWorldMatrix(true, false); const g = mesh.geometry, p = g.attributes.position, v = new THREE.Vector3(), y = new Float32Array(p.count); let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < p.count; i++) { y[i] = v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).y; lo = Math.min(lo, y[i]); hi = Math.max(hi, y[i]); }
  const cut = lo + (hi - lo) * 0.03, ix = g.index.array, keep = []; for (let i = 0; i < ix.length; i += 3) if (y[ix[i]] > cut || y[ix[i + 1]] > cut || y[ix[i + 2]] > cut) keep.push(ix[i], ix[i + 1], ix[i + 2]);
  const used = new Uint8Array(p.count); for (const i of keep) used[i] = 1; for (let i = 0; i < p.count; i++) if (!used[i]) p.setXYZ(i, p.getX(keep[0]), p.getY(keep[0]), p.getZ(keep[0])); // so bounds ignore the slab
  const out = g.clone(); out.setIndex(keep); return out;
}

/** Which of the site's cameo files each full model stands in for. */
const STANDS_FOR = { "tesla-semi": "semi", "tesla-model-3": "model3", "cargo-van": "van", excavator: "excavator", "food-truck": "truck" };
export const standIn = (url) => STANDS_FOR[url.split("/").pop().replace(/\.glb.*/, "")];
export async function vehicle(name, { length, turn = SPECS[name].turn } = {}) {
  const gltf = await loader.loadAsync(`${DIR}${name}/scene.gltf`), model = gltf.scene, spec = SPECS[name];
  model.updateMatrixWorld(true); const rest = await spec.prepare(model, gltf); if (rest?.length) console.log(name, "keeps", rest.join(" "));
  const holder = new THREE.Group(); holder.add(model); const box = new THREE.Box3().setFromObject(model, true), size = box.getSize(new THREE.Vector3());
  holder.rotation.y = (size.x > size.z ? Math.PI / 2 : 0) + turn;
  const group = new THREE.Group(); group.add(holder); holder.scale.setScalar(length / Math.max(size.x, size.z)); group.updateMatrixWorld(true);
  box.setFromObject(holder, true); const c = box.getCenter(new THREE.Vector3()); holder.position.set(-c.x, -box.min.y, -c.z);
  group.updateMatrixWorld(true); group.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  group.userData.size = box.getSize(new THREE.Vector3());
  return group;
}

/** The Miata as the world's car: same interface as js/scene/car.js, with wheels cut out of the body so they turn. */
export async function miata() {
  const body = await vehicle("miata", { length: 3.97 }), parts = [], tyres = [];
  body.traverse((o) => { if (o.isMesh) parts.push(o); });
  const v = new THREE.Vector3(), boxes = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(() => new THREE.Box3()), slot = (x, z) => (x > 0 ? 1 : 0) + (z > 0 ? 2 : 0);
  for (const o of parts) if (o.material.color?.getHex() === 0x111214) { const p = o.geometry.attributes.position; tyres.push(o); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); boxes[slot(v.x, v.z)].expandByPoint(v); } }
  const wheels = boxes.map((b) => { const g = new THREE.Group(); b.getCenter(g.position); body.add(g); g.updateMatrixWorld(true); return g; }), reach = boxes.map((b) => ({ c: b.getCenter(new THREE.Vector3()), r: (b.max.y - b.min.y) / 2 * 1.004, w: (b.max.x - b.min.x) / 2 * 1.08 }));
  for (const o of parts) {
    const p = o.geometry.attributes.position, ix = o.geometry.index.array, world = new Float32Array(p.count * 3), keep = [], cut = [[], [], [], []];
    for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).toArray(world, i * 3);
    const inside = (i) => { const x = world[i * 3], y = world[i * 3 + 1], z = world[i * 3 + 2], k = slot(x, z), { c, r, w } = reach[k]; return Math.abs(x - c.x) < w && Math.hypot(y - c.y, z - c.z) < r ? k : -1; };
    for (let i = 0; i < ix.length; i += 3) { const k = inside(ix[i]); (k >= 0 && inside(ix[i + 1]) === k && inside(ix[i + 2]) === k ? cut[k] : keep).push(ix[i], ix[i + 1], ix[i + 2]); }
    cut.forEach((list, k) => { if (!list.length) return; const g = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(o.geometry.attributes)) g.setAttribute(n, a); g.setIndex(list); const m = new THREE.Mesh(g, o.material); m.castShadow = m.receiveShadow = true; o.parent.add(m); m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale); m.updateMatrixWorld(true); wheels[k].attach(m); });
    const g = new THREE.BufferGeometry(); for (const [n, a] of Object.entries(o.geometry.attributes)) g.setAttribute(n, a); g.setIndex(keep); o.geometry = g;
  }
  const car = new THREE.Group(); car.name = "miata"; car.add(body); let travelled = 0; const radius = reach[0].r;
  return { object: car, usingModel: true, wheels, roll(distance) { travelled += distance; for (const w of wheels) w.rotation.x = travelled / radius; } };
}
