import * as THREE from "three";
import { stillness } from "./quiet.js";

function texturesOf(root) {
  const seen = new Set();
  root.traverse((object) => {
    for (const material of [object.material].flat()) {
      if (!material) continue;
      for (const value of Object.values(material)) {
        if (value?.isTexture) seen.add(value);
      }
    }
  });
  return seen;
}
/** Sends every texture to the GPU now, rather than on the first draw that uses it. */
export function uploadTextures(renderer, root) {
  for (const texture of texturesOf(root)) renderer.initTexture(texture);
}

/**
 * A small spinning-Miata preview for the Summit Run card. It borrows the already-loaded
 * car (a clone shares its geometry and materials, so nothing new is downloaded) and draws
 * it with its own little renderer, only while the card is on screen and the page visible.
 * With reduced motion it shows one still three-quarter view.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {THREE.Object3D} car  The world's car object (any pose; the clone is reset).
 * @param {{ reducedMotion?: boolean, paused?: () => boolean }} [options]
 */
export async function createTurntable(canvas, car, { reducedMotion = false, paused = () => false } = {}) {
  // Light on phones: their browsers give a page little graphics memory beside the main scene.
  const phone = window.matchMedia("(pointer: coarse)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: !phone, powerPreference: "low-power" });
  renderer.debug.checkShaderErrors = false; // see world.js: avoids a blocking driver call on first draw
  await stillness(); // the page waits for the graphics card at each of these steps, so it takes them one at a time
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5)); // it draws beside the full scene
  // If the browser reclaims this context, stop drawing rather than throw every frame.
  let lost = false;
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    lost = true;
  });
  canvas.addEventListener("webglcontextrestored", () => {
    lost = false;
    wake();
  });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight("#dcebff", "#f4f8fc", 1.6));
  const sun = new THREE.DirectionalLight("#fff1dc", 2.6);
  sun.position.set(4, 6, 3);
  scene.add(sun);

  // (three copies an object's notes by writing them out, pictures and all: they are of no use here.)
  const notes = [];
  car.traverse((object) => {
    notes.push([object, object.userData]);
    object.userData = {};
  });
  const model = car.clone();
  for (const [object, userData] of notes) object.userData = userData;
  model.position.set(0, 0, 0);
  model.quaternion.identity();
  model.scale.setScalar(1);
  const turn = new THREE.Group();
  turn.add(model);
  scene.add(turn);

  const camera = new THREE.PerspectiveCamera(26, 2, 0.1, 50);
  camera.position.set(0, 2.1, 7.6);
  camera.lookAt(0, 0.45, 0);

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  let visible = false;
  let frame = 0;
  let last = 0;
  turn.rotation.y = -0.7; // three-quarter front view
  function draw(now) {
    frame = 0;
    if (!visible || document.hidden || paused() || lost) return;
    if (last && now - last < 12) { // a fast screen: 60 to 72 pictures a second are plenty for a small view
      frame = requestAnimationFrame(draw);
      return;
    }
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    turn.rotation.y += dt * 0.55;
    renderer.render(scene, camera);
    frame = requestAnimationFrame(draw);
  }
  // No drawing until the shaders are built off the main thread (a first draw would block on them).
  let compiled = false;
  renderer.compileAsync(scene, camera).then(async () => {
    for (const texture of texturesOf(scene)) {
      await stillness(); // one in each still moment
      renderer.initTexture(texture);
    }
    compiled = true;
    if (visible) wake();
  });
  function wake() {
    if (lost || !compiled) return;
    if (reducedMotion) {
      renderer.render(scene, camera);
      return;
    }
    if (!frame) {
      last = 0;
      frame = requestAnimationFrame(draw);
    }
  }

  const observer = new IntersectionObserver((entries) => {
    visible = entries.some((entry) => entry.isIntersecting);
    if (visible) wake();
  });
  observer.observe(canvas);
  const onVisibility = () => {
    if (!document.hidden && visible) wake();
  };
  document.addEventListener("visibilitychange", onVisibility);
  new MutationObserver(() => visible && !reducedMotion && wake()).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] }); // after a pause
  const onResize = () => {
    resize();
    if (reducedMotion && visible && compiled) renderer.render(scene, camera);
  };
  window.addEventListener("resize", onResize);
  await stillness();
  resize();

  return {
    /** Starts drawing again after a pause (e.g. when the game closes). */
    wake: () => visible && wake(),
  };
}
