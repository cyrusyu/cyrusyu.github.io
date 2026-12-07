import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { createStandInMiata } from "./miata-standin.js";
import { mergeStatic } from "./merge.js";

/**
 * The Miata. Loads assets/models/miata.glb when it exists, otherwise uses the
 * code-built stand-in. Adjust MODEL if a downloaded model faces another way.
 */
export const MODEL = {
  // Versioned with the release (and in index.html's preload): the file is meshopt-compressed,
  // so an older cached loader without the decoder must never be handed it.
  url: "assets/models/miata.glb?v=2026-12-06b",
  lengthMetres: 3.97, // NA Miata overall length; the model is scaled to match
  rotationY: 0, // radians; the car must face +Z after this rotation
  wheelPattern: /^wheel(_\d+)?$/, // the Sketchfab model's four wheel nodes
  paint: "#f2f2ee", // white paint, applied to MODEL.paintMaterial
  paintMaterial: "MIATA_NA_BASIC",
};

const WHEEL_RADIUS = 0.29;

function prepare(object) {
  object.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

async function loadModel() {
  // No separate existence check: one request, and a missing file just falls back below.

  // Compressed like the cameo models: meshopt geometry, WebP textures.
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(MODEL.url);
  const model = gltf.scene;
  model.rotation.y = MODEL.rotationY;

  // Normalise: real-world length, wheels on y = 0, centred on x/z.
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  model.scale.setScalar(MODEL.lengthMetres / Math.max(size.x, size.z));
  box.setFromObject(model);
  const centre = box.getCenter(new THREE.Vector3());
  model.position.x -= centre.x;
  model.position.z -= centre.z;
  model.position.y -= box.min.y;

  const group = new THREE.Group();
  group.add(model);
  group.updateMatrixWorld(true);
  const found = [];
  model.traverse((child) => {
    if (MODEL.wheelPattern.test(child.name)) found.push(child);
    if (child.isMesh && child.material?.name === MODEL.paintMaterial) {
      child.material.color.set(MODEL.paint);
      child.material.roughness = 0.32;
      child.material.metalness = 0.1;
    }
  });
  // The model's wheel nodes don't pivot at the hub, so wrap each in a pivot at its
  // visual centre that spins about the car's axle (x) axis.
  const wheels = found.map((wheel) => {
    const parent = wheel.parent;
    const centre = new THREE.Box3().setFromObject(wheel).getCenter(new THREE.Vector3());
    const pivot = new THREE.Group();
    parent.add(pivot);
    pivot.position.copy(parent.worldToLocal(centre.clone()));
    pivot.updateMatrixWorld(true);
    pivot.attach(wheel);
    const parentRotation = parent.getWorldQuaternion(new THREE.Quaternion()).invert();
    pivot.userData.axle = new THREE.Vector3(1, 0, 0).applyQuaternion(parentRotation).normalize();
    return pivot;
  });
  // The body draws as a few merged meshes, and each wheel (which spins as one piece) as a few more.
  mergeStatic(group, (object) => wheels.includes(object));
  for (const wheel of wheels) mergeStatic(wheel);
  group.userData.wheels = wheels;
  group.userData.spin = (wheel, angle) => wheel.quaternion.setFromAxisAngle(wheel.userData.axle, angle);
  prepare(group);
  return group;
}

/** Soft contact shadow; the sun's shadow map is baked once for the static terrain. */
function contactShadow() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(64, 64, 8, 64, 64, 64);
  gradient.addColorStop(0, "rgba(10,20,35,0.55)");
  gradient.addColorStop(1, "rgba(10,20,35,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 5.2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.03;
  mesh.renderOrder = 1;
  return mesh;
}

export async function createCar() {
  let body = null;
  try {
    body = await loadModel();
  } catch (error) {
    console.warn("Miata model failed to load, using the stand-in.", error);
  }
  const usingModel = Boolean(body);
  if (!body) {
    body = createStandInMiata();
    prepare(body);
  }

  const car = new THREE.Group();
  car.name = "miata";
  car.add(body, contactShadow());
  const wheels = body.userData.wheels ?? [];
  const spin = body.userData.spin ?? ((wheel, angle) => { wheel.rotation.x = angle; });
  let travelled = 0;

  return {
    object: car,
    usingModel,
    /** Spins the wheels for distance driven (metres, can be negative). */
    roll(distance) {
      travelled += distance;
      const angle = travelled / WHEEL_RADIUS;
      for (const wheel of wheels) spin(wheel, angle);
    },
  };
}
