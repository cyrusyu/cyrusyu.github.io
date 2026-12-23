import * as THREE from "three";
import { stillness, whenQuiet } from "../ui/quiet.js";
import { loadModel, shape } from "./model.js";
import { scenes } from "./scenes.js";

/**
 * The 3D parts in the project cards. One canvas and one graphics context serve every card: it moves to the card in
 * view, and the others show a picture of theirs. Phones have little graphics memory, so there the context is let go
 * once no part is on screen.
 *
 * Each scene (scenes.js) is a movement from one state (0) to another (1). Left alone it goes back and forth; the
 * card's button takes over, and dragging turns the part.
 */
const SPIN = 0.0075; // radians a pixel
const HOLD = 2.6; // seconds a state is held before the scene moves on by itself
const PATIENCE = 14; // seconds after a visitor's last touch before it carries on by itself

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const vector = new THREE.Vector3();

/** Soft boxes in a dim room: what the metal reflects. Returns the room and what makes a reflection of it. */
function studio(renderer) {
  const room = new THREE.Scene();
  const box = new THREE.BoxGeometry();
  room.add(new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: "#59626d", side: THREE.BackSide })));
  room.children[0].scale.set(20, 12, 20);
  const panel = (x, y, z, w, h, d, light, tint = "#ffffff") => {
    const mesh = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(light) }));
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    room.add(mesh);
  };
  panel(0, 5.6, 1, 9, 0.2, 5, 5.5);
  panel(-9, 1.5, 3, 0.2, 5, 6, 3.4, "#dfeaff");
  panel(9, 2, 1, 0.2, 7, 2.2, 5, "#fff1de");
  panel(3, 1, 9.5, 5, 4, 0.2, 1.6);
  panel(0, -5.8, 0, 16, 0.2, 16, 0.75);
  const maker = new THREE.PMREMGenerator(renderer);
  return {
    /** Builds the shaders in the background, as they will be used: drawing into a target, not the screen. */
    async ready() {
      maker._setSize?.(256); // (three only makes its blur once it is needed; asked for early, nothing has to wait for it)
      const target = maker._allocateTargets?.();
      if (!target || !maker._blurMaterial) return;
      const blur = new THREE.Mesh(box, maker._blurMaterial);
      renderer.setRenderTarget(target);
      const built = [room, blur].map((what) => renderer.compileAsync(what, new THREE.PerspectiveCamera()));
      renderer.setRenderTarget(null);
      await Promise.all(built);
      target.dispose();
    },
    make() {
      const map = maker.fromScene(room, 0.025).texture;
      maker.dispose();
      room.traverse((o) => o.material?.dispose());
      box.dispose();
      return map;
    },
  };
}

export function createViewer({ reducedMotion = false, paused = () => false }) {
  const phone = window.matchMedia("(pointer: coarse)").matches;
  const cards = [];
  let gl = null; // { canvas, renderer, scene, camera, sun }
  let card = null; // the one the canvas is in
  let frame = 0;
  let last = 0;
  let letGo = 0;
  let slidAt = -1e9;
  // How far the drawing has been lightened for a device that can't keep up: 1 is less sharp, 2 also draws every other
  // refresh, so the page always has the time in between to itself.
  let lightened = document.documentElement.classList.contains("low-power") ? 1 : 0;
  let slow = 0;
  let skip = false;
  const sharpness = () => (lightened ? 1.1 : phone ? 1.6 : 1.75);
  function keepUp(gap) {
    slow = clamp(slow + (gap > 21 ? 1 : -1.5), 0, 40);
    if (slow < 40 || lightened > 1) return;
    lightened += 1;
    slow = 0;
    gl.renderer.setPixelRatio(Math.min(window.devicePixelRatio, sharpness()));
    card.pose = "";
  }

  let opening = null;
  /** Sets up the drawing in steps, each in a still moment of its own: the page waits for the graphics card in every one. */
  const open = (each) => (gl ? Promise.resolve(gl) : (opening ??= start(each).finally(() => (opening = null))));
  async function start({ stage }) {
    const canvas = document.createElement("canvas");
    canvas.className = "pcard__canvas";
    canvas.setAttribute("aria-hidden", "true"); // the picture under it says what it shows
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
    renderer.debug.checkShaderErrors = false; // it would hold up the first draw
    await stillness();
    const { clientWidth: w, clientHeight: h } = stage; // the same in every card, so moving the canvas later costs nothing
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, sharpness()));
    if (w && h) renderer.setSize(w, h, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene();
    await stillness();
    const light = studio(renderer);
    await light.ready();
    await stillness();
    scene.environment = light.make();
    const sun = new THREE.DirectionalLight("#fff6ea", 1.6);
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(phone ? 512 : 1024);
    sun.shadow.radius = 5;
    // A lamp for the parts that light up. It is always there, unlit, so every part shares one set of shaders: building
    // them again for a part with a lamp of its own would hold up a phone.
    const glow = new THREE.PointLight("#ffedcc", 0, 700, 1.4);
    scene.add(sun, sun.target, glow);
    const camera = new THREE.PerspectiveCamera(24, w && h ? w / h : 4 / 3, 1, 5000);
    await stillness();
    gl = { canvas, renderer, scene, camera, sun, glow, size: w && h ? `${w}x${h}` : "", lost: renderer.getContext().isContextLost() };
    canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      if (gl?.canvas !== canvas) return;
      gl.lost = true;
      card?.stage.classList.remove("is-live");
    });
    canvas.addEventListener("webglcontextrestored", () => {
      if (gl?.canvas !== canvas) return;
      gl.scene.environment = studio(renderer).make();
      gl.lost = false;
      if (card) {
        card.night = card.pose = "";
        card.stage.classList.add("is-live");
      }
      wake();
    });
    return gl;
  }

  function close() {
    if (!gl) return;
    cancelAnimationFrame(frame);
    frame = 0;
    leave();
    for (const each of cards) each.model?.geometries.forEach((geometry) => geometry.dispose());
    gl.scene.environment.dispose();
    gl.renderer.dispose();
    gl.renderer.forceContextLoss();
    gl.canvas.remove();
    gl = null;
  }

  function leave() {
    if (!card) return;
    card.stage.classList.remove("is-live");
    if (card.model) gl.scene.remove(card.model.root);
    card = null;
  }

  const load = (each) => (each.loading ??= loadModel(each.url).then(async (parts) => {
    await stillness();
    const about = scenes[each.id];
    const root = new THREE.Group();
    root.rotation.x = -Math.PI / 2; // the parts have z up
    const bodies = {};
    parts.forEach(({ name, color, offset }, index) => {
      const body = new THREE.Group(); // moved by the scene, in the assembly's own axes; its shape comes last
      body.userData = { index, offset, material: new THREE.MeshStandardMaterial({ color, roughness: 0.5 }) };
      bodies[name] = body;
      root.add(body);
    });
    const step = about.build({ root, bodies });
    const shapes = await shape(each.url, bodies, about.moves);
    const geometries = new Set(shapes);
    root.traverse((o) => o.isMesh && geometries.add(o.geometry));
    const model = { root, geometries, about, step };
    each.model = model;
    return model;
  }).catch((error) => {
    each.loading = null;
    throw error;
  }));

  function place(each) {
    const { about } = each.model;
    const { camera, sun } = gl;
    const view = about.view(each.eased, each.at);
    const yaw = view.yaw + each.yaw;
    const pitch = clamp(view.pitch + each.pitch, view.low ?? -0.1, 1.35);
    const away = view.radius / Math.sin((camera.fov * Math.PI) / 360);
    const [x, y, z] = view.at;
    const at = vector.set(x, z, -y);
    camera.position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(away).add(at);
    camera.near = away / 20;
    camera.far = away * 4;
    camera.updateProjectionMatrix();
    camera.lookAt(at);
    const reach = view.shade ?? view.radius * 1.25;
    sun.target.position.copy(at);
    sun.position.set(-0.55, 1.25, 0.75).multiplyScalar(reach * 2).add(at);
    const eye = sun.shadow.camera;
    if (eye.right !== reach) {
      Object.assign(eye, { left: -reach, right: reach, top: reach, bottom: -reach, near: reach * 0.1, far: reach * 6 });
      eye.updateProjectionMatrix();
      sun.shadow.normalBias = reach * 0.004;
      sun.shadow.bias = -0.0004;
    }
  }

  function step(each, dt) {
    const { about } = each.model;
    if (each.goal !== each.at) {
      const by = dt / about.seconds;
      each.at = reducedMotion ? each.goal : each.goal > each.at ? Math.min(each.goal, each.at + by) : Math.max(each.goal, each.at - by * 1.25);
      if (each.at === each.goal) each.waited = 0;
    } else {
      each.waited += dt;
      const own = performance.now() - each.touched > PATIENCE * 1000;
      if (own && !reducedMotion && !each.drag && each.waited > (about.hold?.[each.at] ?? HOLD)) go(each, 1 - each.goal);
    }
    each.eased = each.at * each.at * (3 - 2 * each.at);
    // The turn a visitor gave it eases back once they've let go for a while.
    if (!each.drag) {
      each.yaw += each.push * dt;
      each.push *= Math.exp(-dt * 4);
      if (performance.now() - each.touched > PATIENCE * 1000) {
        each.yaw *= Math.exp(-dt * 1.6);
        each.pitch *= Math.exp(-dt * 1.6);
      }
    }
    each.clock += dt;
    gl.glow.intensity = 0;
    const resting = each.model.step({ at: each.at, dt, clock: each.clock, turned: each.yaw - each.before, night: (k) => night(each, k), glow: gl.glow });
    each.before = each.yaw;
    // Nothing has moved since the last picture: it can stay.
    const pose = `${each.at} ${each.yaw.toFixed(4)} ${each.pitch.toFixed(4)}`;
    each.calm = resting && each.pose === pose;
    each.pose = pose;
  }

  function night(each, k) {
    const value = k.toFixed(3);
    if (each.night === value) return;
    each.night = value;
    each.stage.style.setProperty("--night", value);
    gl.scene.environmentIntensity = 1 - 0.9 * k;
    gl.sun.intensity = 1.6 * (1 - 0.93 * k);
  }

  function draw(now) {
    frame = 0;
    if (!card?.model || !gl || gl.lost || document.hidden || paused()) return;
    if (phone && now - slidAt < 140) { // a finger is moving the page: leave it all the room there is
      last = 0;
      frame = requestAnimationFrame(draw);
      return;
    }
    if ((last && now - last < 12) || (lightened > 1 && last && (skip = !skip))) { // (a fast screen: 60 to 72 pictures a second are plenty)
      frame = requestAnimationFrame(draw);
      return;
    }
    if (last && lightened < 2) keepUp(now - last);
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now;
    step(card, dt);
    if (!card.calm) {
      place(card);
      gl.renderer.render(gl.scene, gl.camera);
    }
    if (!reducedMotion || card.at !== card.goal || card.drag) frame = requestAnimationFrame(draw);
  }
  function wake() {
    if (frame || !card?.model || !gl || gl.lost) return;
    last = 0;
    card.pose = "";
    frame = requestAnimationFrame(draw);
  }

  function resize() {
    if (!card || !gl) return;
    const { clientWidth: w, clientHeight: h } = card.stage;
    if (!w || !h || gl.size === `${w}x${h}`) return;
    gl.size = `${w}x${h}`;
    gl.renderer.setSize(w, h, false);
    gl.camera.aspect = w / h;
    card.pose = "";
    wake();
  }

  function go(each, goal) {
    each.goal = goal;
    each.waited = 0;
    each.button.textContent = each.about.verbs[goal];
    wake();
  }

  /** Loads a part and draws it once out of sight, in pieces while the page is still, so showing it never holds up a frame. */
  async function prepare(each) {
    const model = await load(each);
    await stillness();
    const into = await open(each);
    if (each.prepared === into) return;
    await into.renderer.compileAsync(model.root, into.camera, into.scene);
    await stillness();
    if (gl !== into || into.lost || each.prepared === into) return;
    each.prepared = into;
    const { at } = each;
    for (const stop of model.about.tour ?? [at]) { // a tour shows some of its bodies only later on
      if (stop !== at) await stillness();
      if (gl !== into || into.lost || card === each) return;
      if (card?.model) into.scene.remove(card.model.root);
      into.scene.add(model.root);
      each.at = stop;
      step(each, 0);
      place(each);
      into.renderer.render(into.scene, into.camera);
      into.scene.remove(model.root);
      each.at = at;
      step(each, 0);
      if (!card?.model) continue;
      into.scene.add(card.model.root); // and back to the one on show, before the screen refreshes
      card.night = "";
      step(card, 0);
      place(card);
      into.renderer.render(into.scene, into.camera);
    }
  }

  /** Moves the canvas into a card, once its part is ready to draw. */
  async function enter(each) {
    if (card === each) return;
    const model = await load(each);
    await prepare(each);
    if (wanted() !== each || card === each || !gl || gl.lost) return;
    leave();
    card = each;
    gl.scene.add(model.root);
    each.night = "";
    night(each, 0);
    each.stage.querySelector("img").after(gl.canvas);
    resize();
    step(each, 0);
    place(each);
    gl.renderer.render(gl.scene, gl.camera);
    each.stage.classList.add("is-live", "is-ready");
    wake();
    const next = cards[cards.indexOf(each) + 1];
    if (next) whenQuiet(() => (phone ? load(next) : prepare(next)));
  }

  /** The card most in view. */
  const wanted = () => cards.reduce((best, each) => (each.seen > 0.5 && each.seen > (best?.seen ?? 0) ? each : best), null);
  function choose() {
    clearTimeout(letGo);
    for (const each of cards) if (!each.seen && each.goal && each !== card) go(each, (each.at = 0)); // its picture shows it at rest
    const next = wanted();
    if (next) enter(next).catch((error) => console.warn("3D part unavailable:", error));
    if (!cards.some((each) => each.seen > 0)) {
      cancelAnimationFrame(frame);
      frame = 0;
      if (card) { card.at = 0; go(card, 0); }
      if (phone) letGo = setTimeout(close, 1500);
    } else wake();
  }
  const watch = new IntersectionObserver((entries) => {
    for (const entry of entries) cards.find((each) => each.stage === entry.target).seen = entry.isIntersecting ? entry.intersectionRatio : 0;
    choose();
  }, { threshold: [0, 0.25, 0.51, 0.75, 1] });
  const sizes = new ResizeObserver(resize);

  if (phone) for (const type of ["scroll", "touchmove"]) document.addEventListener(type, () => (slidAt = performance.now()), { capture: true, passive: true });
  document.addEventListener("visibilitychange", () => !document.hidden && wake());
  document.addEventListener("close", () => wake(), true); // a photo viewer closed
  new MutationObserver(() => wake()).observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

  return {
    cards,
    get gl() { return gl; },
    get lightened() { return lightened; },
    draw(each) { step(each, 0); place(each); gl.renderer.render(gl.scene, gl.camera); },
    add({ id, url, stage, button }) {
      const about = scenes[id];
      const each = { id, url, stage, button, about, seen: 0, at: 0, eased: 0, goal: 0, waited: 1.2, clock: 0, yaw: 0, pitch: 0, before: 0, push: 0, touched: -1e9, drag: null, night: "", loading: null, model: null };
      cards.push(each);
      button.textContent = about.verbs[0];
      button.addEventListener("click", () => {
        each.touched = performance.now();
        go(each, 1 - each.goal);
      });
      // A mouse turns the part. Fingers don't: there a drag slides the cards.
      stage.addEventListener("pointerdown", (event) => {
        if (event.pointerType !== "mouse" || event.button || card !== each || event.target.closest("button")) return;
        each.drag = { x: event.clientX, y: event.clientY, at: event.timeStamp };
        each.push = 0;
        stage.setPointerCapture(event.pointerId);
        stage.classList.add("is-turning");
      });
      stage.addEventListener("pointermove", (event) => {
        if (!each.drag) return;
        const by = -(event.clientX - each.drag.x) * SPIN;
        each.push = by / Math.max(0.008, (event.timeStamp - each.drag.at) / 1000);
        each.yaw += by;
        each.pitch = clamp(each.pitch + (event.clientY - each.drag.y) * SPIN, -1.2, 1.2);
        each.drag = { x: event.clientX, y: event.clientY, at: event.timeStamp };
        each.touched = performance.now();
        wake();
      });
      const release = (event) => {
        if (!each.drag) return;
        if (event.timeStamp - each.drag.at > 60) each.push = 0; // held still before letting go
        each.push = clamp(each.push, -6, 6);
        each.drag = null;
        each.yaw %= Math.PI * 2;
        each.before %= Math.PI * 2;
        stage.classList.remove("is-turning");
      };
      stage.addEventListener("pointerup", release);
      stage.addEventListener("pointercancel", release);
      watch.observe(stage);
      sizes.observe(stage);
      if (!phone) whenQuiet(() => prepare(each));
    },
  };
}
