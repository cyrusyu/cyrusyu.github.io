import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { mergeStatic } from "./merge.js";

/**
 * Loads a cameo model (compressed with meshopt + WebP) and normalises it:
 * real-world size from `length` (longest horizontal side, for vehicles) or
 * `height` (for upright things like the rocket), times `scale`; long axis
 * along +Z; origin on the ground at the footprint centre.
 */
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

export async function loadProp({ url, length, height, scale = 1 }) {
  const gltf = await loader.loadAsync(url);
  const model = mergeStatic(gltf.scene); // a few draw calls instead of dozens
  model.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
    // Transmissive glass makes three.js render the whole scene a second time, every frame,
    // just so it can be seen through. At cameo size plain transparent glass looks the same.
    for (const material of Array.isArray(child.material) ? child.material : [child.material]) {
      if (!(material.transmission > 0)) continue;
      material.opacity = Math.min(material.opacity, 1 - material.transmission * 0.65);
      material.transparent = true;
      material.depthWrite = false;
      material.transmission = 0;
    }
  });

  // Exact (per-vertex) bounds: the quick ones box each part's own bounds after its node
  // rotation, which can reach far below the real wheels and leave a model floating.
  const box = new THREE.Box3().setFromObject(model, true);
  const size = box.getSize(new THREE.Vector3());
  const factor = (height ? height / size.y : length / Math.max(size.x, size.z)) * scale;
  model.scale.multiplyScalar(factor);
  box.setFromObject(model, true);
  const centre = box.getCenter(new THREE.Vector3());
  model.position.sub(new THREE.Vector3(centre.x, box.min.y, centre.z));

  const holder = new THREE.Group();
  holder.add(model);
  box.getSize(size);
  if (!height && size.x > size.z) {
    holder.rotation.y = Math.PI / 2; // long side along +Z, like the car
    [size.x, size.z] = [size.z, size.x];
  }
  const group = new THREE.Group();
  group.add(holder);
  group.userData.size = size; // metres, in the group's own axes
  return group;
}
