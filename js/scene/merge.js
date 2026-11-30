import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Merges a model's static meshes that share a material into one mesh each, so a car
 * split into dozens of parts draws in a handful of calls. Parts under a `keep` node
 * (spinning wheels, waving flags) are left alone, as are instanced and skinned meshes.
 * Geometry is baked into `root`'s own space, so `root` can still be moved and scaled.
 *
 * @param {THREE.Object3D} root
 * @param {(object: THREE.Object3D) => boolean} [keep]
 */
export function mergeStatic(root, keep = () => false) {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4();
  const inverse = root.matrixWorld.clone().invert();
  const groups = new Map();
  root.traverse((object) => {
    if (!object.isMesh || object.isInstancedMesh || object.isSkinnedMesh || Array.isArray(object.material)) return;
    for (let p = object; p && p !== root; p = p.parent) if (keep(p)) return;
    const source = object.geometry;
    const names = ["position", "normal", "uv", "color"].filter((name) => source.attributes[name]);
    const key = `${object.material.uuid}|${names.join(",")}|${object.castShadow}|${object.receiveShadow}`;
    if (!groups.has(key)) groups.set(key, { material: object.material, meshes: [], names, castShadow: object.castShadow, receiveShadow: object.receiveShadow });
    groups.get(key).meshes.push(object);
  });

  for (const group of groups.values()) {
    if (group.meshes.length < 2) continue;
    const parts = group.meshes.map((mesh) => {
      // Plain float copies: quantised (normalised integer) attributes can't take a baked transform.
      const flat = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
      const geometry = new THREE.BufferGeometry();
      for (const name of group.names) {
        const attribute = flat.attributes[name];
        const values = new Float32Array(attribute.count * attribute.itemSize);
        for (let i = 0; i < attribute.count; i += 1) {
          for (let c = 0; c < attribute.itemSize; c += 1) values[i * attribute.itemSize + c] = attribute.getComponent(i, c);
        }
        geometry.setAttribute(name, new THREE.BufferAttribute(values, attribute.itemSize));
      }
      geometry.applyMatrix4(toRoot.multiplyMatrices(inverse, mesh.matrixWorld));
      // A mirrored part (negative scale) would turn inside out once baked: flip its triangles back.
      if (toRoot.determinant() < 0) {
        for (const attribute of Object.values(geometry.attributes)) {
          const a = attribute.array;
          const n = attribute.itemSize;
          for (let t = 0; t < attribute.count; t += 3) {
            for (let c = 0; c < n; c += 1) {
              const i = (t + 1) * n + c;
              const j = (t + 2) * n + c;
              [a[i], a[j]] = [a[j], a[i]];
            }
          }
        }
      }
      return geometry;
    });
    const merged = mergeGeometries(parts, false);
    for (const part of parts) part.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, group.material);
    mesh.castShadow = group.castShadow;
    mesh.receiveShadow = group.receiveShadow;
    root.add(mesh);
    for (const old of group.meshes) old.removeFromParent();
  }
  return root;
}
