import * as THREE from "three";

let worker = null;
let asked = 0;
const waiting = new Map();
function ask(message) {
  if (!worker) {
    // The page's version tag goes with it, so a new release never meets an old worker.
    worker = new Worker(new URL(`./shaper.js${version}`, import.meta.url));
    worker.onmessage = ({ data: { id, result, error } }) => {
      const { resolve, reject } = waiting.get(id);
      waiting.delete(id);
      if (error) reject(new Error(error));
      else resolve(result);
    };
    worker.onerror = (event) => {
      waiting.forEach(({ reject }) => reject(new Error(event.message || "The 3D worker did not start")));
      waiting.clear();
      worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    asked += 1;
    waiting.set(asked, { resolve, reject });
    worker.postMessage({ id: asked, ...message });
  });
}

const version = new URL(import.meta.url).search; // of this release: see index.html
const whole = (url) => new URL(url + version, document.baseURI).href;

/** Loads a part packed by tools/parts/pack.mjs, and gives its bodies' names, colours and places. */
export const loadModel = (url) => ask({ url: whole(url) });

/** One material for every plain body: its colour, roughness and metalness come with the shape, so bodies can be joined. */
const material = new THREE.MeshStandardMaterial({ vertexColors: true });
material.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nattribute vec2 finish;\nvarying vec2 vFinish;")
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFinish = finish;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec2 vFinish;")
    .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vFinish.x;")
    .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vFinish.y;");
};

/**
 * Gives the bodies their shapes, joining the ones that always move together into one mesh, so a part of thirty bodies
 * is drawn in a few goes. `moves` names the bodies a scene moves by themselves; ones marked `own` keep their material
 * (they light up).
 */
export async function shape(url, bodies, moves = []) {
  const groups = new Map();
  for (const [name, body] of Object.entries(bodies)) {
    const alone = body.userData.own || moves.includes(name);
    const into = alone ? body : body.parent;
    if (!groups.has(into)) groups.set(into, []);
    groups.get(into).push(body);
  }
  const sets = [...groups];
  const plan = sets.map(([into, list]) => list.map((body) => {
    const { index, offset, material: look } = body.userData;
    const place = new THREE.Matrix4().makeTranslation(...offset);
    if (body !== into) {
      body.updateMatrix();
      place.premultiply(body.matrix);
    }
    return {
      body: index,
      matrix: place.elements,
      scale: new THREE.Vector3().setFromMatrixScale(place).toArray(),
      tint: [look.color.r, look.color.g, look.color.b].map((c) => Math.round(c * 255)), // linear, as shaders want it
      feel: [look.roughness, look.metalness].map((c) => Math.round(c * 255)),
    };
  }));
  const shapes = await ask({ url: whole(url), plan });
  return shapes.map((made, k) => {
    const [into, list] = sets[k];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(made.position, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(made.normal, 4, true));
    geometry.setAttribute("color", new THREE.BufferAttribute(made.color, 4, true));
    geometry.setAttribute("finish", new THREE.BufferAttribute(made.finish, 4, true));
    geometry.setIndex(new THREE.BufferAttribute(made.index, 1));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(...made.center), made.radius);
    const mesh = new THREE.Mesh(geometry, list[0].userData.own ? list[0].userData.material : material);
    mesh.castShadow = mesh.receiveShadow = true;
    into.add(mesh);
    if (list[0] !== into) into.remove(...list);
    return geometry;
  });
}
