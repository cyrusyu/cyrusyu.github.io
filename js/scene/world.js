import * as THREE from "three";
import { uploadTextures } from "../ui/turntable.js";
import { Line2 } from "three/addons/lines/Line2.js";
import { LineGeometry } from "three/addons/lines/LineGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { createSampler, createSnowfield, createTerrain, loadHeightmap } from "./terrain.js";
import { createRanges } from "./ranges.js";
import { planRoute } from "./route.js";
import { createCar } from "./car.js";
import { createClouds } from "./clouds.js";
import { createThrusters } from "./thrusters.js";
import { loadProp } from "./props.js";
import { createBasecamp } from "./basecamp.js";
import { createBase, createContactShadow, insidePolygon } from "./base.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// Degrees. Azimuth is three.js spherical theta (+z is south here), so 330 = south-southwest.
const SUN = { elevation: 26, azimuth: 330 };
// The car is drawn larger than life so it reads from a drone-height camera, like a map marker.
const CAR_SCALE = 3;
// Stop shots: low, downhill and on a long lens, so the car sits against the mountain and sky.
const CLOSE = { distance: 105, height: 7, lookAbove: 11 };
const ROUTE_LIFT = 1.8; // metres above ground, so the line never sinks into the snow
// The car's footprint at CAR_SCALE (half length, half width, height), for spacing and framing.
const CAR_BOX = { halfLength: 2 * CAR_SCALE, halfWidth: 0.85 * CAR_SCALE, height: 1.3 * CAR_SCALE };
const BASECAMP_SCALE = 1.3; // tent and flag, sized to sit beside the enlarged car
const BASE_MARGIN = 3; // metres of base around a cameo's footprint
const TERRACE_BANK = 1 / 1.8; // a base's rock wall runs out this far per metre of drop (base.js WALL_SLOPE)
// Share of the half-frame the summit orbit lets the car and its cameo fill.
const FIT_MARGIN = 0.8;
const ORANGE = new THREE.Color("#ff5a1f");

const up = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

function smooth(t) {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

function radialTexture(stops, size = 128) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [offset, colour] of stops) gradient.addColorStop(offset, colour);
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Clear alpine sky: deep blue zenith, pale horizon, warm sun glow. Colours are sRGB. */
const SKY = { zenith: "#2f6fc0", mid: "#6ea6e0", horizon: "#cfe2f4", sun: "#fff3d6" };

function createSky(sunDirection) {
  const toVec = (hex) => {
    const c = new THREE.Color(hex);
    return new THREE.Vector3(c.r, c.g, c.b);
  };
  const material = new THREE.ShaderMaterial({
    uniforms: {
      zenith: { value: toVec(SKY.zenith) },
      mid: { value: toVec(SKY.mid) },
      horizon: { value: toVec(SKY.horizon) },
      sunColour: { value: toVec(SKY.sun) },
      sunDirection: { value: sunDirection.clone() },
    },
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vDirection = normalize(world.xyz - cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * world;
        gl_Position.z = gl_Position.w * 0.999; // always behind everything
      }`,
    fragmentShader: `
      uniform vec3 zenith, mid, horizon, sunColour, sunDirection;
      varying vec3 vDirection;
      void main() {
        vec3 d = normalize(vDirection);
        float h = d.y;
        vec3 colour = mix(horizon, mid, smoothstep(0.0, 0.18, h));
        colour = mix(colour, zenith, smoothstep(0.18, 0.75, h));
        colour = mix(colour, horizon, smoothstep(0.0, -0.08, h)); // below the horizon: haze
        float sun = max(dot(d, normalize(sunDirection)), 0.0);
        colour += sunColour * (pow(sun, 900.0) * 1.2 + pow(sun, 24.0) * 0.18 + pow(sun, 4.0) * 0.06);
        gl_FragColor = vec4(colour, 1.0);
      }`,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(50000, 32, 16), material);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}

/** Second-highest standalone peak: the "Projects" mountain. */
function findNeighbourPeak(sampler, summit) {
  const { width } = sampler.map;
  const half = (width - 1) / 2;
  let best = null;
  for (let y = 12; y < width - 12; y += 3) {
    for (let x = 12; x < width - 12; x += 3) {
      if (Math.hypot(x - half, y - half) / half > 0.62) continue;
      if (Math.hypot(x - summit.px, y - summit.py) < 110) continue;
      const h = sampler.atPixel(x, y);
      if (best && h <= best.h) continue;
      let isPeak = true;
      for (let dy = -12; dy <= 12 && isPeak; dy += 3) {
        for (let dx = -12; dx <= 12; dx += 3) {
          if ((dx || dy) && sampler.atPixel(x + dx, y + dy) > h) {
            isPeak = false;
            break;
          }
        }
      }
      if (isPeak) best = { x, y, h };
    }
  }
  const world = sampler.toWorld(best.x, best.y);
  return new THREE.Vector3(world.x, best.h, world.z);
}

function createSnow(count) {
  const box = 700;
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (Math.random() - 0.5) * box;
    positions[i * 3 + 1] = (Math.random() - 0.5) * box;
    positions[i * 3 + 2] = (Math.random() - 0.5) * box;
    speeds[i] = 4 + Math.random() * 6;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    size: 1.6,
    map: radialTexture([[0, "rgba(255,255,255,1)"], [0.4, "rgba(255,255,255,0.8)"], [1, "rgba(255,255,255,0)"]], 64),
    transparent: true,
    depthWrite: false,
    sizeAttenuation: true,
    fog: false,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  let elapsed = 0;
  return {
    object: points,
    update(dt, camera, strength) {
      elapsed += dt;
      material.opacity = strength;
      points.visible = strength > 0.01;
      if (!points.visible) return;
      const attr = geometry.attributes.position;
      const half = box / 2;
      for (let i = 0; i < count; i += 1) {
        let x = attr.array[i * 3] + Math.sin(elapsed * 0.6 + i) * 1.2 * dt;
        let y = attr.array[i * 3 + 1] - speeds[i] * dt;
        let z = attr.array[i * 3 + 2] + 2.5 * dt;
        // Wrap flakes into a box that travels with the camera.
        x = ((x - camera.position.x + half) % box + box) % box - half + camera.position.x;
        y = ((y - camera.position.y + half) % box + box) % box - half + camera.position.y;
        z = ((z - camera.position.z + half) % box + box) % box - half + camera.position.z;
        attr.array[i * 3] = x;
        attr.array[i * 3 + 1] = y;
        attr.array[i * 3 + 2] = z;
      }
      attr.needsUpdate = true;
    },
  };
}

/**
 * Builds the whole 3D world.
 * @param {Object} options
 * @param {HTMLCanvasElement} options.canvas
 * @param {{ segments: number, shadowSize: number, pixelRatio: number, snow: number, hardShadows?: boolean }} options.quality
 * @param {number} options.stopCount  Stops along the road.
 * @param {number} [options.returnTo]  Road stop the car flies back to from the summit
 *   in a final chapter (the same company again, later), or -1 for no flight.
 * @param {{ model?: Object, logo: string }[]} [options.cameos]  Per road stop: a model
 *   ({ model, length | height, scale }) parked beside the road, else a basecamp with the logo.
 * @param {Object} [options.returnCameo]  Model that replaces the return stop's cameo once the car flies back.
 * @param {() => { top?: number, left?: number, bottom?: number }} [options.frameCover]  Shares of the
 *   screen the page covers at a stop (header above, card to the left, bar or card below), read on resize.
 * @param {(fraction: number, label: string) => void} [options.onProgress]
 * @param {Object} [options.studio]  The offline film renderer (tools/film/studio.js). It supplies its own ground,
 *   sky and light and draws the frames; this module then only directs the car, stops and camera.
 */
export async function createWorld({
  canvas, quality, stopCount, returnTo = -1, cameos = [], returnCameo = null, frameCover = () => ({}), onProgress: report = () => {}, studio = null,
}) {
  // Load-phase timings (ms), exposed under ?debug for profiling.
  const timings = [];
  const onProgress = (fraction, label) => {
    timings.push([label, Math.round(performance.now())]);
    report(fraction, label);
  };
  // A standard depth buffer: the logarithmic one wrote depth per pixel and disabled the GPU's
  // early depth test, which cost ~2.7x the frame time on integrated graphics for no visible gain.
  const renderer = studio?.renderer ?? new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  // Shader error checks call getProgramInfoLog, which blocks on the driver the first time each
  // shader draws: a visible hitch mid-scroll. Only check with ?shaders.
  renderer.debug.checkShaderErrors = new URLSearchParams(location.search).has("shaders");
  renderer.setPixelRatio(quality.pixelRatio);
  if (!studio) renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.62;
  renderer.shadowMap.enabled = true;
  // Soft shadow filtering takes many samples per pixel; integrated graphics get the cheaper kind.
  renderer.shadowMap.type = quality.hardShadows ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 1, 250000);

  // Sky and sun
  const sunDirection = new THREE.Vector3().setFromSphericalCoords(
    1,
    THREE.MathUtils.degToRad(90 - SUN.elevation),
    THREE.MathUtils.degToRad(SUN.azimuth),
  );
  const sky = createSky(sunDirection);
  if (!studio) scene.add(sky);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const skyScene = new THREE.Scene();
  skyScene.add(createSky(sunDirection));
  scene.environment = pmrem.fromScene(skyScene).texture;
  scene.environmentIntensity = 0.28;

  // Fog fades distant terrain into the horizon colour, so land and sky meet cleanly.
  if (!studio) scene.fog = new THREE.FogExp2(new THREE.Color(SKY.horizon).convertSRGBToLinear(), 0.000032);

  const sun = new THREE.DirectionalLight(new THREE.Color("#fff1dc"), 4.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(quality.shadowSize, quality.shadowSize);
  Object.assign(sun.shadow.camera, { left: -6400, right: 6400, top: 6400, bottom: -6400, near: 100, far: 40000 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 6;
  if (!studio) scene.add(sun, sun.target, new THREE.HemisphereLight(new THREE.Color("#cfe3ff"), new THREE.Color("#f2f5f9"), 0.55));

  // Start the car download now so it overlaps the terrain and route work.
  const carPromise = (studio?.car ?? createCar)();
  onProgress(0.1, "Reading the terrain");
  const map = await loadHeightmap("assets/terrain/terrain.png");
  const sampler = createSampler(map);
  const summitPixel = sampler.summit();
  const summitWorld = sampler.toWorld(summitPixel.px, summitPixel.py);
  const summit = new THREE.Vector3(summitWorld.x, summitPixel.elevation, summitWorld.z);

  sun.position.copy(sunDirection).multiplyScalar(20000).add(summit);
  sun.target.position.copy(summit).setY(1500);

  onProgress(0.3, "Raising the mountain");
  const terrain = studio?.terrain ?? createTerrain(sampler, quality.segments);
  const ground = terrain.surface;
  if (!studio) scene.add(terrain.mesh, createSnowfield(), createRanges({ centre: summit, sunDirection }));

  onProgress(0.5, "Plotting the route");
  // The film drives the live site's exact road, so its distances come from the live mesh.
  const route = planRoute(sampler, { surface: studio ? createTerrain(sampler, 320).surface : ground, step: 3 });
  const stations = Array.from({ length: stopCount }, (_, i) => (stopCount === 1 ? 1 : 0.05 + (0.95 * i) / (stopCount - 1)));
  studio?.carveRoad(route, sampler, stations);
  const linePositions = [];
  for (const p of route.points) linePositions.push(p.x, p.y + ROUTE_LIFT, p.z);
  const segmentCount = route.points.length - 1;

  let ghostGeometry = new LineGeometry().setPositions(linePositions);
  let ghostFrom = 0;
  const ghostMaterial = new LineMaterial({
    color: 0xffffff,
    linewidth: 2,
    transparent: true,
    opacity: 0.75,
    dashed: true,
    dashSize: 40,
    gapSize: 30,
    worldUnits: false,
  });
  const ghost = new Line2(ghostGeometry, ghostMaterial);
  ghost.computeLineDistances();
  ghost.renderOrder = 2;

  const routeGeometry = new LineGeometry().setPositions(linePositions);
  const routeMaterial = new LineMaterial({ color: ORANGE, linewidth: 5, worldUnits: false });
  const routeLine = new Line2(routeGeometry, routeMaterial);
  routeLine.renderOrder = 3;
  routeGeometry.instanceCount = 0;
  scene.add(ghost, routeLine);

  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: radialTexture([[0, "rgba(255,255,255,1)"], [0.18, "rgba(255,120,60,1)"], [0.45, "rgba(255,90,31,0.35)"], [1, "rgba(255,90,31,0)"]]),
      transparent: true,
      depthTest: true, // hidden by terrain in front of it
      depthWrite: false,
      sizeAttenuation: false,
    }),
  );
  glow.renderOrder = 5;
  scene.add(glow);

  const stationPoints = stations.map((t) => route.pointAt(t).clone().add(new THREE.Vector3(0, ROUTE_LIFT, 0)));
  const projectsPeak = findNeighbourPeak(sampler, summitPixel);
  projectsPeak.y = ground.elevation(projectsPeak.x, projectsPeak.z) + 6; // sit on the rendered facets

  onProgress(0.7, "Fuelling the Miata");
  const car = await carPromise;
  const carScale = CAR_SCALE;
  car.object.scale.setScalar(carScale);
  scene.add(car.object);

  const snow = createSnow(quality.snow);
  if (!studio) scene.add(snow.object);

  const clouds = createClouds({ centre: summit });
  if (!studio) scene.add(clouds.object);

  // ---------- Return flight (summit -> an earlier stop) ----------
  const thrusters = createThrusters({ max: 220 });
  // A separate pool for the rocket's venting, so it never steals the flight's puffs.
  const vents = createThrusters({ max: 70 });
  scene.add(thrusters.object, vents.object);
  // The car leaves the summit facing the way it drove up, and lands facing the way the
  // road runs at the earlier stop, so it can roll straight on after touchdown.
  const hasReturn = returnTo >= 0 && returnTo < stopCount - 1;
  const launchHeading = hasReturn ? route.tangentAt(1, 0.004, new THREE.Vector3()).setY(0).normalize() : null;
  const landHeading = hasReturn ? route.tangentAt(stations[returnTo], 0.004, new THREE.Vector3()).setY(0).normalize() : null;
  const flight = hasReturn ? planFlight(stationPoints[stopCount - 1], stationPoints[returnTo]) : null;
  const FLIGHT_SAMPLES = 240;
  const flightPositions = [];
  if (flight) for (const p of flight.getPoints(FLIGHT_SAMPLES)) flightPositions.push(p.x, p.y, p.z);
  const flightGeometry = new LineGeometry().setPositions(flight ? flightPositions : [0, 0, 0, 0, 0, 0]);
  const flightMaterial = new LineMaterial({ color: ORANGE, linewidth: 3, worldUnits: false, dashed: true, dashSize: 30, gapSize: 22 });
  const flightLine = new Line2(flightGeometry, flightMaterial);
  flightLine.computeLineDistances();
  flightLine.renderOrder = 3;
  flightGeometry.instanceCount = 0;
  flightLine.visible = Boolean(flight);
  scene.add(flightLine);

  /**
   * The flight arc. It launches along the car's heading at about 50 degrees, arcs high
   * over the mountain, and comes in along the road's direction at the landing stop on
   * a ~35 degree glide, so the take-off and the touchdown both read as deliberate.
   * Heights rise until the whole arc clears the terrain.
   */
  function planFlight(from, to) {
    const start = from.clone();
    const end = to.clone();
    const span = Math.hypot(end.x - start.x, end.z - start.z);
    const launchRun = Math.max(250, span * 0.3);
    const landRun = Math.max(250, span * 0.35);
    let launchRise = launchRun * 1.2; // ~50 degrees
    let landRise = landRun * 0.7; // ~35 degrees
    const c1 = new THREE.Vector3();
    const c2 = new THREE.Vector3();
    const curve = new THREE.CubicBezierCurve3(start, c1, c2, end);
    for (let attempt = 0; attempt < 24; attempt += 1) {
      c1.copy(start).addScaledVector(launchHeading, launchRun).addScaledVector(up, launchRise);
      c2.copy(end).addScaledVector(landHeading, -landRun).addScaledVector(up, landRise);
      let clear = true;
      for (let s = 1; s < 80; s += 1) {
        const p = curve.getPoint(s / 80);
        const margin = s > 74 || s < 3 ? 4 : 45; // allow the lift-off and touchdown themselves
        if (p.y < ground.elevation(p.x, p.z) + margin) {
          clear = false;
          break;
        }
      }
      if (clear) break;
      launchRise += 120;
      landRise += 90;
    }
    return curve;
  }
  let flightSideSign = 0; // which side the flight camera watches from, picked at lift-off
  // ---------- Camera direction ----------
  const state = { hero: 0, trip: 0, focus: 0, summit: 0, overview: 0, projects: 0, contact: 0, pointer: { x: 0, y: 0 } };
  const pose = { position: new THREE.Vector3(), target: new THREE.Vector3() };
  const camPos = new THREE.Vector3();
  const camTarget = new THREE.Vector3();
  let first = true;
  let clock = 0;
  let lastTrip = 0;
  let trip = 0; // what the car shows; eases toward state.trip so it always drives, never jumps
  let flown = 0; // return-flight progress the car shows (0 = on the road, 1 = landed)
  let game = null; // a game in progress takes over the car and camera (see `play` below)
  state.flight = 0;
  const carPos = new THREE.Vector3();
  const carDir = new THREE.Vector3();
  const side = new THREE.Vector3();

  function orbitPose(out, time) {
    const angle = 2.45 + time * 0.012 + state.pointer.x * 0.06;
    // Low and level: the peak stands against open sky.
    out.position.set(summit.x + Math.sin(angle) * 6800, summit.y + 250 + state.pointer.y * 120, summit.z + Math.cos(angle) * 6800);
    out.target.copy(summit).setY(summit.y - 650);
    return out;
  }

  /**
   * Drone-style follow cam. It always sits on the valley side of the car
   * (away from the summit) so the mountain never gets between camera and car.
   */
  const outward = new THREE.Vector3();
  const sunFlat = new THREE.Vector3(sunDirection.x, 0, sunDirection.z).normalize();
  function chasePose(out, closeness) {
    // During the return flight the close-up shot swings to the landing stop.
    const shot = shotAt(flight && flown > 0 ? THREE.MathUtils.lerp(1, stations[returnTo], smooth(flown)) : trip);
    const distance = THREE.MathUtils.lerp(900, shot.distance, closeness);
    const height = THREE.MathUtils.lerp(460, CLOSE.height * (shot.distance / CLOSE.distance), closeness);
    tmp.copy(carDir).setY(0).normalize();
    outward.set(carPos.x - summit.x, 0, carPos.z - summit.z).normalize();
    // Wide: mostly outward, partly behind, a three-quarter view of the climb ahead.
    // Leaning toward the sun keeps the slopes in view front-lit and bright.
    side.copy(outward).multiplyScalar(0.7).addScaledVector(tmp, -0.55).addScaledVector(sunFlat, 0.6).normalize();
    // Close: the angle picked for this stretch (downhill, peak behind the car).
    tmp2.set(Math.cos(shot.angle), 0, Math.sin(shot.angle));
    side.lerp(tmp2, closeness).normalize();
    out.position.copy(carPos).addScaledVector(side, distance).addScaledVector(up, height);
    out.target.copy(carPos)
      .addScaledVector(tmp, THREE.MathUtils.lerp(180, 2, closeness))
      .addScaledVector(up, THREE.MathUtils.lerp(40, CLOSE.lookAbove, closeness));
    // Frame the car and its cameo together: aim between them (the lens widens to fit, in update).
    out.target.addScaledVector(shot.offset, closeness);
    return out;
  }

  /**
   * For each stop, picks the camera bearing for the close-up: level with the car
   * (never above it), a clear view, sun behind the camera, summit behind the car if possible.
   */
  const shots = stationPoints.map((point) => {
    const toSummit = new THREE.Vector3(summit.x - point.x, 0, summit.z - point.z).normalize();
    const options = [];
    // On sheer faces nothing nearby is level, so allow stepping back further.
    for (const reach of [1, 1.7, 2.6]) for (let i = 0; i < 64; i += 1) {
      const a = (i / 64) * Math.PI * 2;
      const distance = CLOSE.distance * reach;
      const dx = Math.cos(a);
      const dz = Math.sin(a);
      const camX = point.x + dx * distance;
      const camZ = point.z + dz * distance;
      const camY = point.y + CLOSE.height;
      const ground = sampler.elevation(camX, camZ);
      let blocked = 0;
      for (let s = 1; s < 8; s += 1) {
        const f = s / 8;
        const lineY = camY + (point.y + 3 - camY) * f;
        blocked = Math.max(blocked, sampler.elevation(camX + (point.x - camX) * f, camZ + (point.z - camZ) * f) + 4 - lineY);
      }
      const align = -(dx * toSummit.x + dz * toSummit.z); // camera looks toward the summit
      const sunlit = dx * sunDirection.x + dz * sunDirection.z; // camera on the sunny side
      const drop = point.y - ground; // how far downhill the camera stands
      // Side-on along the contour: level with the car, so the horizon and sky stay in frame.
      // Uphill spots are worst: the camera ends up looking down onto the roof.
      const score = align * 0.3 + sunlit * 0.8 - Math.abs(drop) * 0.06 - Math.max(0, -drop) * 0.12
        - Math.max(0, blocked) * 0.12 - Math.max(0, ground + 4 - camY) * 0.2 - (reach - 1) * 0.35;
      options.push({ angle: a, distance, score });
    }
    options.sort((p, q) => q.score - p.score);
    const best = { angle: options[0].angle, distance: options[0].distance };
    // Runners-up at clearly different bearings, in case the cameo has no good spot from the best one.
    best.alternatives = [];
    for (const option of options) {
      if (best.alternatives.length === 5) break;
      const apart = (b) => Math.abs(Math.atan2(Math.sin(option.angle - b.angle), Math.cos(option.angle - b.angle))) > 0.35;
      if (apart(best) && best.alternatives.every(apart)) best.alternatives.push({ ...option, loss: options[0].score - option.score });
    }
    // What the shot must fit (points relative to the stop), refitted per screen shape:
    // the car to start with, plus its cameo once placed.
    best.points = [];
    best.fitDistance = best.distance;
    best.offset = new THREE.Vector3();
    best.fov = 40;
    return best;
  });
  shots.forEach((shot, i) => {
    const heading = route.tangentAt(stations[i], 0.004, new THREE.Vector3()).setY(0).normalize();
    shot.points.push(...boxCorners(new THREE.Vector3(), heading, CAR_BOX.halfWidth, CAR_BOX.halfLength, 0, CAR_BOX.height));
  });

  /** The 8 corners of an upright box: centre on the ground, `axis` along its length. */
  function boxCorners(centre, axis, halfWidth, halfLength, bottom, top) {
    const across = new THREE.Vector3().crossVectors(up, axis).normalize();
    const corners = [];
    for (const l of [-halfLength, halfLength]) for (const w of [-halfWidth, halfWidth]) for (const y of [bottom, top]) {
      corners.push(centre.clone().addScaledVector(axis, l).addScaledVector(across, w).setY(centre.y + y));
    }
    return corners;
  }

  /**
   * Frames each stop's car and cameo together in the part of the screen the page
   * leaves clear (beside the job card, above the timeline): the camera keeps its spot,
   * turns only as far as needed (`offset` on the aim), and widens the lens from its
   * telephoto only as far as needed (`fov`). Past the normal wide lens it also steps
   * back (`fitDistance`). Works in the full frustum's screen space, so the portrait
   * view offset (resize) is accounted for.
   */
  const fitBox = new THREE.Box3();
  const fitDir = new THREE.Vector3();
  const fitEye = new THREE.Vector3();
  const fitForward = new THREE.Vector3();
  const fitRight = new THREE.Vector3();
  const fitUp = new THREE.Vector3();
  const fitQ = new THREE.Vector3();
  /** The furthest the aim may tilt down (as a tangent): to just above the car. */
  const lowestTilt = (reach) => -(CLOSE.lookAbove - 1) / reach;
  function refit() {
    const tanTele = Math.tan(THREE.MathUtils.degToRad(baseFov * (portrait ? 0.8 : 0.62)) / 2);
    const tanWide = Math.tan(THREE.MathUtils.degToRad(baseFov) / 2);
    // The clear window, in the frustum's -1..1 screen units, with a little padding.
    const cover = { top: 0.1, left: 0, bottom: portrait ? 0.62 : 0.86, ...frameCover() };
    const shift = portrait ? 0.15 : 0; // the view offset moves the frame down by this share
    const pad = 0.06;
    const win = {
      left: Math.min(2 * cover.left - 1 + pad, 0.2),
      right: 1 - pad,
      top: Math.max(1 - 2 * (cover.top + shift) - pad, -0.1),
      bottom: 1 - 2 * (cover.bottom + shift) + pad,
    };
    win.bottom = Math.min(win.bottom, win.top - 0.6);
    for (const shot of shots) {
      fitDir.set(Math.cos(shot.angle), 0, Math.sin(shot.angle));
      let d = shot.distance;
      let tanFov = tanTele;
      let spanLeft = 0;
      let spanRight = 0;
      let spanLow = 0;
      let spanHigh = 0;
      let reach = d;
      for (let pass = 0; pass < 4; pass += 1) {
        // Bearings (as tangents) of every point from the stop's usual camera and aim.
        fitEye.copy(fitDir).multiplyScalar(d).addScaledVector(up, CLOSE.height * (d / CLOSE.distance));
        fitForward.copy(up).multiplyScalar(CLOSE.lookAbove).sub(fitEye);
        reach = fitForward.length();
        fitForward.normalize();
        fitRight.crossVectors(fitForward, up).normalize();
        fitUp.crossVectors(fitRight, fitForward);
        spanLeft = spanLow = Infinity;
        spanRight = spanHigh = -Infinity;
        for (const p of shot.points) {
          fitQ.subVectors(p, fitEye);
          const z = Math.max(1, fitQ.dot(fitForward));
          const x = fitQ.dot(fitRight) / z;
          const y = fitQ.dot(fitUp) / z;
          spanLeft = Math.min(spanLeft, x);
          spanRight = Math.max(spanRight, x);
          spanLow = Math.min(spanLow, y);
          spanHigh = Math.max(spanHigh, y);
        }
        tanFov = Math.max(
          tanTele,
          (spanRight - spanLeft) / ((win.right - win.left) * camera.aspect),
          (spanHigh - spanLow) / (win.top - win.bottom),
          // Tilting the aim below the car would aim into the slope (and the camera would
          // then climb to see over it), so for anything lower the lens widens instead.
          (spanLow - lowestTilt(reach)) / win.bottom,
        );
        if (tanFov <= tanWide) break;
        d *= tanFov / tanWide; // the lens is at its widest: step back for the rest
      }
      tanFov = Math.min(tanFov, tanWide);
      // Turn and tilt the aim the least that brings every point inside the window.
      const tanSide = tanFov * camera.aspect;
      const turn = THREE.MathUtils.clamp(0, spanRight - win.right * tanSide, spanLeft - win.left * tanSide);
      const tilt = THREE.MathUtils.clamp(0, Math.max(lowestTilt(reach), spanHigh - win.top * tanFov), spanLow - win.bottom * tanFov);
      shot.offset.copy(fitRight).multiplyScalar(turn * reach).addScaledVector(fitUp, tilt * reach);
      shot.fitDistance = d;
      shot.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tanFov));
    }
    // The summit orbit (wide lens, any bearing): it circles the car itself, which keeps it
    // clear of the card, aimed a little up the rocket, far enough out to fit everything.
    const top = shots[shots.length - 1];
    fitBox.setFromPoints(top.points).getCenter(summitFit.centre);
    summitFit.centre.set(0, Math.max(4, summitFit.centre.y * 0.6), 0);
    // Where across the screen the car should sit: the middle of the part the card leaves clear.
    summitFit.across = Math.max(0, (win.left + win.right) / 2) * Math.tan(THREE.MathUtils.degToRad(baseFov) / 2) * camera.aspect;
    // Out far enough that anything beside the car fits across the frame at any bearing,
    // and the top of the cameo fits under the top edge.
    const reachOut = top.points.reduce((r, p) => Math.max(r, Math.hypot(p.x, p.z)), 0);
    const rise = top.points.reduce((r, p) => Math.max(r, p.y), 0) - summitFit.centre.y;
    const tanUp = Math.tan(THREE.MathUtils.degToRad(baseFov) / 2);
    summitFit.radius = Math.max(
      120,
      reachOut * (1 + 1 / (tanUp * camera.aspect * FIT_MARGIN)),
      reachOut + rise / (tanUp * (portrait ? 0.7 : 1) * FIT_MARGIN),
    );
  }
  const summitFit = { centre: new THREE.Vector3(0, 4, 0), radius: 120, across: 0 };

  const shotNow = { angle: 0, distance: CLOSE.distance, offset: new THREE.Vector3(), fov: 40 };
  function shotAt(trip) {
    let a = shots[0];
    let b = shots[0];
    let f = 0;
    if (trip >= stations[stations.length - 1]) a = b = shots[shots.length - 1];
    else if (trip > stations[0]) {
      for (let i = 0; i < stations.length - 1; i += 1) {
        if (trip <= stations[i + 1]) {
          a = shots[i];
          b = shots[i + 1];
          f = smooth((trip - stations[i]) / (stations[i + 1] - stations[i]));
          break;
        }
      }
    }
    let delta = b.angle - a.angle;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta)); // shortest way round
    shotNow.angle = a.angle + delta * f;
    shotNow.distance = a.fitDistance + (b.fitDistance - a.fitDistance) * f;
    shotNow.offset.lerpVectors(a.offset, b.offset, f);
    shotNow.fov = a.fov + (b.fov - a.fov) * f;
    return shotNow;
  }

  /** Raises the camera until nothing blocks its view of the target. */
  function clearLineOfSight(position, target) {
    let lift = 0;
    // Only the first 80% of the sightline: near the target, tiny overlaps would demand huge lifts.
    for (let i = 1; i <= 8; i += 1) {
      const f = i / 10;
      const x = position.x + (target.x - position.x) * f;
      const z = position.z + (target.z - position.z) * f;
      const y = position.y + (target.y - position.y) * f;
      const ground = sampler.elevation(x, z) + 3;
      if (ground > y) lift = Math.max(lift, (ground - y) / (1 - f));
    }
    position.y += lift;
  }

  /**
   * Flight camera, in three beats:
   *  1. Lift-off: the camera holds where it was (the summit shot) and watches the car launch.
   *  2. Cruise: a side-on tracking shot that leads the car slightly.
   *  3. Touchdown: it settles into the landing stop's usual close-up, so the hand-back
   *     to the normal camera after landing is seamless.
   */
  const liftCam = new THREE.Vector3();
  const landPoint = new THREE.Vector3();
  const trackPose = { position: new THREE.Vector3(), target: new THREE.Vector3() };
  const landPose = { position: new THREE.Vector3(), target: new THREE.Vector3() };
  const heading = new THREE.Vector3();
  function flightPose(out, f) {
    // One fixed framing axis for the whole flight (summit -> landing), so the camera never swings.
    heading.subVectors(flight.v3, flight.v0).setY(0).normalize();
    side.crossVectors(heading, up).normalize();
    // Stay on whichever side the camera was already on at lift-off, so it never swings through the car.
    if (flightSideSign === 0) flightSideSign = side.dot(tmp.subVectors(camPos, carPos)) >= 0 ? 1 : -1;
    side.multiplyScalar(flightSideSign);
    trackPose.position.copy(carPos).addScaledVector(side, 230).addScaledVector(heading, -80).addScaledVector(up, 38);
    trackPose.target.copy(carPos).addScaledVector(heading, 35);

    const shot = shots[returnTo];
    tmp2.set(Math.cos(shot.angle), 0, Math.sin(shot.angle));
    landPose.position.copy(landPoint).addScaledVector(tmp2, shot.fitDistance)
      .addScaledVector(up, CLOSE.height * (shot.fitDistance / CLOSE.distance));
    landPose.target.copy(carPos).add(shot.offset).addScaledVector(up, CLOSE.lookAbove);

    out.position.copy(trackPose.position);
    out.target.copy(trackPose.target);
    const lift = 1 - smooth((f - 0.01) / 0.12);
    out.position.lerp(liftCam, lift);
    out.target.lerp(carPos, lift);
    blend(out, landPose, smooth((f - 0.7) / 0.22));
    return out;
  }

  /**
   * Slow orbit around the car at the summit. It starts from the camera's current
   * bearing (captured while the orbit is inactive), so arriving never swings the
   * camera around the car and sweeps the map pins across the screen.
   */
  let summitAngle = 0;
  let summitStart = 0;
  function summitPose(out, time) {
    // Orbit the car, far enough out to keep the cameo in frame too, aimed so the car sits
    // in the middle of the screen the card leaves clear.
    tmp.copy(carPos).add(summitFit.centre);
    if (state.summit < 0.001) {
      summitAngle = Math.atan2(camPos.x - tmp.x, camPos.z - tmp.z);
      summitStart = time;
    }
    const angle = summitAngle + (time - summitStart) * 0.06;
    const r = summitFit.radius;
    out.position.set(tmp.x + Math.sin(angle) * r, carPos.y + 38 * (r / 120), tmp.z + Math.cos(angle) * r);
    out.target.set(tmp.x - Math.cos(angle) * summitFit.across * r, tmp.y, tmp.z + Math.sin(angle) * summitFit.across * r);
    return out;
  }

  function projectsPose(out) {
    tmp2.subVectors(projectsPeak, summit).setY(0).normalize();
    side.crossVectors(tmp2, up).normalize();
    out.position.copy(projectsPeak).addScaledVector(tmp2, 3200).addScaledVector(side, 1800).setY(projectsPeak.y + 1500);
    out.target.copy(projectsPeak).setY(projectsPeak.y - 300);
    return out;
  }

  function contactPose(out, time) {
    // Close in and looking up at the peak: terrain fills the bottom, blue sky the top.
    const angle = 0.8 + time * 0.01;
    out.position.set(summit.x + Math.sin(angle) * 4300, summit.y - 500, summit.z + Math.cos(angle) * 4300);
    out.target.copy(summit).setY(summit.y - 250);
    return out;
  }

  const poseA = { position: new THREE.Vector3(), target: new THREE.Vector3() };
  const poseB = { position: new THREE.Vector3(), target: new THREE.Vector3() };
  function blend(into, other, weight) {
    into.position.lerp(other.position, weight);
    into.target.lerp(other.target, weight);
  }

  // Render resolution follows the frame rate: a step down when frames run long (under ~48 fps),
  // a step back up after a few seconds of full speed. A level that proved too slow becomes
  // the ceiling, so it never flickers between two resolutions.
  const STEP = 0.125;
  let ceiling = quality.pixelRatio;
  // Weak GPUs may drop further: a softer image beats a stuttering climb.
  const floor = Math.min(ceiling, quality.minPixelRatio ?? 0.75);
  let pixelRatio = ceiling;
  let slowTime = 0;
  let fastTime = 0;
  let sinceRaise = Infinity;
  function setRatio(next) {
    pixelRatio = next;
    renderer.setPixelRatio(pixelRatio);
    resize();
    slowTime = 0;
    fastTime = 0;
  }
  function adaptResolution(dt) {
    sinceRaise += dt;
    slowTime = dt > 1 / 48 ? slowTime + dt : Math.max(0, slowTime - dt);
    fastTime = dt < 1 / 55 ? fastTime + dt : 0;
    if (slowTime > 0.6 && pixelRatio > floor) {
      if (sinceRaise < 4) ceiling = pixelRatio - STEP; // just raised and already slow: stay below
      setRatio(Math.max(floor, pixelRatio - STEP));
    } else if (fastTime > 5 && pixelRatio < ceiling) {
      setRatio(Math.min(ceiling, pixelRatio + STEP));
      sinceRaise = 0;
    }
  }

  let baseFov = 40;
  let portrait = false;
  const tmp2Size = new THREE.Vector2();
  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Portrait screens get a wider lens so the mountain still fits.
    portrait = camera.aspect < 0.8;
    baseFov = portrait ? 58 : 40;
    // On tall phones the job card covers the bottom of the screen, so frame the scene higher.
    if (portrait) camera.setViewOffset(width, height, 0, height * 0.15, width, height);
    else camera.clearViewOffset();
    camera.fov = baseFov;
    camera.updateProjectionMatrix();
    refit();
    routeMaterial.resolution.set(width, height);
    ghostMaterial.resolution.set(width, height);
    flightMaterial.resolution.set(width, height);
    thrusters.object.material.uniforms.scale.value = renderer.getDrawingBufferSize(tmp2Size).y * 0.5;
    vents.object.material.uniforms.scale.value = thrusters.object.material.uniforms.scale.value;
  }

  /**
   * Moves value toward target: eases in proportion to the gap (a gentle "parking"
   * slow-down), but never slower than minSpeed or faster than maxSpeed (units per
   * second), and lands exactly on the target. The floor removes the long exponential
   * tail that used to hold the road back while the flight crept through its last 1%.
   */
  function approach(value, target, dt, { minSpeed, maxSpeed }) {
    const gap = target - value;
    if (gap === 0) return target;
    const eased = Math.abs(gap) * (1 - Math.exp(-dt * 2.4));
    const step = Math.min(Math.abs(gap), Math.max(minSpeed * dt, Math.min(maxSpeed * dt, eased)));
    return value + Math.sign(gap) * step;
  }

  /** The road driven so far in solid orange, the rest dashed. */
  function drawRoute() {
    flightGeometry.instanceCount = flight && !studio ? Math.round(flown * FLIGHT_SAMPLES) : 0;
    const drawn = Math.max(0, Math.min(segmentCount, Math.round(trip * segmentCount)));
    routeGeometry.instanceCount = drawn;
    // The dashed "route ahead" only covers what hasn't been driven yet.
    if (Math.abs(drawn - ghostFrom) > 6 || (drawn === 0) !== (ghostFrom === 0)) {
      ghostFrom = drawn;
      ghostGeometry.dispose();
      ghostGeometry = new LineGeometry().setPositions(linePositions.slice(Math.min(drawn, segmentCount - 1) * 3));
      ghost.geometry = ghostGeometry;
      ghost.computeLineDistances();
    }
  }

  // `adapt: false` when the caller deliberately skips frames (a slower frame isn't a slow GPU).
  function update(dt, { reducedMotion = false, driveDt = dt, instant = false, adapt = true } = {}) {
    clock += dt;

    // The film sets the car, camera and clock itself, frame by frame.
    if (studio?.shot) {
      ({ clock, trip, flown } = studio.shot);
      drawRoute();
      updateCameos(dt, false);
      return;
    }

    // A game in progress drives the car and camera itself; the world keeps the weather going.
    if (game) {
      game.update(dt);
      thrusters.update(reducedMotion ? 1 : dt);
      sky.position.copy(camera.position);
      snow.update(dt, camera, reducedMotion ? 0 : 0.85);
      clouds.update(reducedMotion ? 0 : dt, camera);
      updateCameos(dt, reducedMotion);
      adaptResolution(dt);
      renderer.render(scene, camera);
      return;
    }

    // The car eases toward the scroll position at a capped speed, so it is always
    // seen driving there, however fast the page is scrolled.
    // The return flight only starts once the car is at the summit, and the road only
    // resumes once the car is back on the summit, so the two never overlap.
    const flightTarget = flight && trip >= 0.9999 ? state.flight : 0;
    if (reducedMotion || instant) {
      trip = state.trip;
      flown = flight ? state.flight : 0;
    } else if (flown > 0 || flightTarget > 0) {
      // At least ~6 s for the flight, faster when far behind so it never lags the scroll.
      // Forward: a steady ~6 s flight, the showpiece. Backward (scrolling up past it): rewind fast.
      const rewinding = flightTarget < flown;
      flown = approach(flown, flightTarget, driveDt, {
        minSpeed: rewinding ? 0.3 : 0.12,
        maxSpeed: rewinding ? Math.max(0.5, (flown - flightTarget) * 2) : 0.17,
      });
    } else {
      // A visible drive between stops, but quick catch-up after a long scroll (e.g. back up from the end).
      trip = approach(trip, state.trip, driveDt, { minSpeed: 0.035, maxSpeed: Math.max(0.09, Math.abs(state.trip - trip) * 1.6) });
    }
    if (flight && flown > 0) {
      flyCar(flown, driveDt);
    } else {
      route.pointAt(trip, carPos);
      route.tangentAt(trip, 0.004, carDir);
      seatCar();
      car.roll((trip - lastTrip) * route.length);
    }
    lastTrip = trip;
    // Touchdown: a ring of kicked-up snow and a short rumble, once per landing.
    if (flight && flown >= 0.995 && !touchedDown) {
      touchedDown = true;
      if (!studio) touchdown(reducedMotion);
    }
    if (flown < 0.9) touchedDown = false;
    thrusters.update(reducedMotion ? 1 : dt);

    drawRoute();

    // Camera: orbit -> chase -> summit -> projects -> contact
    const closeness = smooth(state.focus);
    orbitPose(pose, clock);
    blend(pose, chasePose(poseA, closeness), smooth(state.hero));
    blend(pose, summitPose(poseB, clock), smooth(state.summit));
    if (flown === 0) {
      // On the ground: keep noting where the camera is, as the vantage point for lift-off.
      flightSideSign = 0;
      liftCam.copy(camPos);
    }
    // The flight camera starts from the current shot and ends on the landing close-up,
    // so it can take over completely without a jump at either end.
    if (flight && flown > 0) blend(pose, flightPose(poseB, flown), 1);
    // Wide, slow orbit behind the roles recap table.
    blend(pose, orbitPose(poseA, clock), smooth(state.overview));
    blend(pose, projectsPose(poseA), smooth(state.projects));
    blend(pose, contactPose(poseB, clock), smooth(state.contact));

    // Stay above the snow and keep the view clear.
    const groundBelow = ground.elevation(pose.position.x, pose.position.z);
    pose.position.y = Math.max(pose.position.y, groundBelow + 5);
    clearLineOfSight(pose.position, pose.target);

    // Tighter follow while airborne: the car moves fast, and a loose camera would trail it off-screen.
    const follow = flight && flown > 0 && flown < 1 ? 11 : 4.5;
    const damping = reducedMotion || first ? 1 : 1 - Math.exp(-dt * follow);
    camPos.lerp(pose.position, damping);
    camTarget.lerp(pose.target, damping);
    if (first) {
      camPos.copy(pose.position);
      camTarget.copy(pose.target);
      first = false;
    }
    // The eased camera can cut corners between shots; never let it dip into a slope.
    camPos.y = Math.max(camPos.y, ground.elevation(camPos.x, camPos.z) + 5);
    // In the air the camera aims exactly at the car (no smoothing lag on the aim), so it stays framed.
    if (flight && flown > 0 && flown < 1) camTarget.copy(pose.target);
    camera.position.copy(camPos);
    // Landing rumble: a quick, decaying shake on the rendered camera only (the eased
    // camera state is untouched, so nothing drifts afterwards).
    if (rumble > 0) {
      rumble = Math.max(0, rumble - dt);
      const amount = RUMBLE.strength * (rumble / RUMBLE.duration) ** 2;
      camera.position.x += Math.sin(clock * 67) * amount;
      camera.position.y += Math.sin(clock * 53 + 1.3) * amount * 0.6;
      camera.position.z += Math.cos(clock * 71) * amount;
    }
    camera.lookAt(camTarget);
    sky.position.copy(camPos);
    // Telephoto at the stops: compresses the background like a car photo shoot.
    const airborne = flight ? smooth(flown / 0.12) * (1 - smooth((flown - 0.86) / 0.14)) : 0;
    const zoom = closeness * smooth(state.hero) * (1 - smooth(state.summit)) * (1 - smooth(state.projects)) * (1 - airborne);
    // shotNow is this frame's stop shot (chasePose ran above), its lens fitted to the car and cameo.
    const fov = THREE.MathUtils.lerp(baseFov, shotNow.fov, zoom);
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }

    // Glow marks the car from afar and fades as the camera gets close.
    glow.position.copy(carPos).addScaledVector(up, ROUTE_LIFT + 2);
    const distance = camera.position.distanceTo(carPos);
    // ...and in the air, where the thruster puffs mark it instead.
    // Only during the climb itself: never over the recap, projects or contact views.
    const onTrip = (1 - smooth(state.overview)) * (1 - smooth(state.projects)) * (1 - smooth(state.contact));
    glow.material.opacity = smooth((distance - 60) / 400) * (state.hero > 0.02 ? 1 : 0) * (1 - airborne) * onTrip;
    glow.visible = glow.material.opacity > 0.01;
    glow.scale.setScalar(0.045);

    snow.update(dt, camera, reducedMotion ? 0 : 0.85);
    clouds.update(reducedMotion ? 0 : dt, camera);
    updateCameos(dt, reducedMotion);
    if (studio) return; // the studio draws the frame itself
    if (adapt) adaptResolution(dt);
    renderer.render(scene, camera);
  }

  /** True when terrain stands between the camera and the point (pins behind ridges hide). */
  function occluded(point) {
    const from = camera.position;
    for (let i = 1; i < 32; i += 1) {
      const f = i / 32;
      const x = from.x + (point.x - from.x) * f;
      const y = from.y + (point.y - from.y) * f;
      const z = from.z + (point.z - from.z) * f;
      if (ground.elevation(x, z) > y + 4) return true;
    }
    return false;
  }

  function project(point) {
    // In front of the camera is decided in camera space: projected depth alone can
    // mirror a point that is behind the camera onto the screen.
    const inFront = tmp.copy(point).applyMatrix4(camera.matrixWorldInverse).z < -camera.near;
    tmp.copy(point).project(camera);
    const onScreen = inFront && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05;
    return {
      x: (tmp.x * 0.5 + 0.5) * canvas.clientWidth,
      y: (-tmp.y * 0.5 + 0.5) * canvas.clientHeight,
      visible: onScreen && !occluded(point),
      distance: camera.position.distanceTo(point),
    };
  }

  /**
   * Sits the car on the actual terrain facets: samples the ground under each axle
   * and side, then tilts the body to match, so it never sinks into the slope.
   */
  const HALF_WHEELBASE = 1.14 * CAR_SCALE;
  const HALF_TRACK = 0.72 * CAR_SCALE;
  const axisX = new THREE.Vector3();
  const axisY = new THREE.Vector3();
  const axisZ = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  /** Sets seatQuat to the car's orientation on the ground at carPos, returns the seat height. */
  function groundPose() {
    return groundPoseAt(carPos.x, carPos.z, carDir.x, carDir.z, HALF_WHEELBASE, HALF_TRACK, seatQuat);
  }
  /**
   * Orientation (into `quat`) and seat height of a vehicle at x/z heading along dirX/dirZ:
   * samples the facets under each axle and side and tilts the body to match.
   */
  function groundPoseAt(x, z, dirX, dirZ, halfWheelbase, halfTrack, quat) {
    if (studio) return studio.seat(x, z, dirX, dirZ, halfWheelbase, halfTrack, quat);
    axisZ.set(dirX, 0, dirZ).normalize();
    axisX.crossVectors(up, axisZ).normalize();
    const g = ground.elevation;
    const front = g(x + axisZ.x * halfWheelbase, z + axisZ.z * halfWheelbase);
    const rear = g(x - axisZ.x * halfWheelbase, z - axisZ.z * halfWheelbase);
    const left = g(x + axisX.x * halfTrack, z + axisX.z * halfTrack);
    const right = g(x - axisX.x * halfTrack, z - axisX.z * halfTrack);
    const centre = g(x, z);
    axisZ.set(axisZ.x * 2 * halfWheelbase, front - rear, axisZ.z * 2 * halfWheelbase).normalize();
    axisX.set(axisX.x * 2 * halfTrack, left - right, axisX.z * 2 * halfTrack).normalize();
    axisY.crossVectors(axisZ, axisX).normalize();
    axisX.crossVectors(axisY, axisZ).normalize();
    basis.makeBasis(axisX, axisY, axisZ);
    quat.setFromRotationMatrix(basis);
    return Math.max((front + rear + left + right) / 4, centre) + 0.25;
  }
  const seatQuat = new THREE.Quaternion();
  function seatCar() {
    const seat = groundPose();
    car.object.quaternion.copy(seatQuat);
    carPos.y = seat;
    car.object.position.set(carPos.x, seat, carPos.z);
  }

  /**
   * The return flight: lift off the summit, arc over the mountain with a barrel
   * roll and cold-gas thruster bursts, then settle back onto the earlier stop.
   */
  const flightQuat = new THREE.Quaternion();
  const landQuat = new THREE.Quaternion();
  const liftQuat = new THREE.Quaternion();
  const flightLook = new THREE.Object3D();
  const forward = new THREE.Vector3();
  const sideways = new THREE.Vector3();
  const nozzle = new THREE.Vector3();
  const puffDir = new THREE.Vector3();
  let puffClock = 0;
  let lastFlown = 0;

  const RUMBLE = { duration: 0.75, strength: 1.4 }; // seconds, metres of camera shake at impact
  let rumble = 0;
  let touchedDown = false;
  const puffOrigin = new THREE.Vector3();
  const puffOut = new THREE.Vector3();
  /**
   * The landing kicks up a low ring of snow that rolls outward and fades, plus a soft
   * column straight up; the camera gets a brief rumble (skipped for reduced motion),
   * and phones get a short buzz where vibration is supported.
   */
  function touchdown(reducedMotion) {
    const ring = 18;
    for (let i = 0; i < ring; i += 1) {
      const angle = (i / ring) * Math.PI * 2;
      puffOut.set(Math.cos(angle), 0.12, Math.sin(angle));
      puffOrigin.copy(landPoint).addScaledVector(puffOut, 2.5 * CAR_SCALE).addScaledVector(up, 1.5);
      thrusters.emit(puffOrigin, puffOut, { count: 2, speed: 32, spread: 0.3, size: 13, life: 2.4 });
    }
    thrusters.emit(puffOrigin.copy(landPoint).addScaledVector(up, 2), up, { count: 6, speed: 12, spread: 0.6, size: 16, life: 2.6 });
    if (reducedMotion) return;
    rumble = RUMBLE.duration;
    // Browsers only allow vibration after the visitor has tapped the page (scrolling
    // doesn't count), so check first rather than trigger a blocked-call console error.
    const canBuzz = navigator.vibrate && navigator.userActivation?.hasBeenActive && window.matchMedia("(pointer: coarse)").matches;
    if (canBuzz) navigator.vibrate([35, 25, 55]);
  }
  function flyCar(f, dt) {
    // Seated poses at both ends, for smooth lift-off and touchdown.
    carPos.copy(flight.v0);
    route.tangentAt(1, 0.004, carDir);
    const liftY = groundPose();
    liftQuat.copy(seatQuat);
    carPos.copy(flight.v3);
    route.tangentAt(stations[returnTo], 0.004, carDir);
    const landY = groundPose();
    landQuat.copy(seatQuat);
    landPoint.set(flight.v3.x, landY, flight.v3.z);

    flight.getPoint(f, carPos);
    flight.getTangent(f, carDir);
    // Nose follows the arc, pitch limited to +/-55 degrees so it never points straight up or down.
    tmp2.copy(carDir).setY(0);
    if (tmp2.lengthSq() < 1e-6) tmp2.copy(f < 0.5 ? launchHeading : landHeading);
    tmp2.normalize();
    const pitch = THREE.MathUtils.clamp(Math.atan2(carDir.y, Math.hypot(carDir.x, carDir.z)), -0.96, 0.96);
    forward.copy(tmp2).multiplyScalar(Math.cos(pitch)).addScaledVector(up, Math.sin(pitch));
    flightLook.position.copy(carPos);
    flightLook.up.set(0, 1, 0);
    flightLook.lookAt(tmp.copy(carPos).add(forward));
    flightLook.rotateZ(Math.PI * 2 * smooth((f - 0.28) / 0.44)); // one full barrel roll
    flightQuat.copy(flightLook.quaternion);
    const liftBlend = smooth(f / 0.06);
    const landBlend = smooth((f - 0.88) / 0.12);
    car.object.quaternion.copy(liftQuat).slerp(flightQuat, liftBlend);
    if (landBlend > 0) car.object.quaternion.slerp(landQuat, landBlend);
    if (f < 0.06) carPos.y = THREE.MathUtils.lerp(liftY, carPos.y, liftBlend);
    if (landBlend > 0) carPos.y = THREE.MathUtils.lerp(carPos.y, landY, landBlend);
    car.object.position.copy(carPos);
    car.roll(dt * 18);

    // Thrusters: a big burst at lift-off, side jets through the roll, braking puffs at touchdown.
    // Fire only while the car is actually moving along the arc: if the scroll pauses
    // mid-flight, puffs must not pile up into a cloud around a hovering car.
    const moving = Math.abs(f - lastFlown) > 1e-4;
    lastFlown = f;
    puffClock += dt;
    if (!studio && moving && f > 0.002 && f < 0.985 && puffClock > 0.045) {
      puffClock = 0;
      forward.set(0, 0, 1).applyQuaternion(car.object.quaternion);
      sideways.set(1, 0, 0).applyQuaternion(car.object.quaternion);
      const half = 1.9 * CAR_SCALE;
      nozzle.copy(carPos).addScaledVector(forward, -half);
      puffDir.copy(forward).negate().addScaledVector(up, -0.35);
      const launch = f < 0.12;
      thrusters.emit(nozzle, puffDir, { count: launch ? 6 : 3, speed: launch ? 70 : 45, size: launch ? 11 : 7 });
      if (f > 0.25 && f < 0.75) {
        const jet = Math.sin(f * 40) > 0 ? 1 : -1; // alternate sides, like attitude jets
        nozzle.copy(carPos).addScaledVector(sideways, jet * 0.9 * CAR_SCALE);
        puffDir.copy(sideways).multiplyScalar(jet);
        thrusters.emit(nozzle, puffDir, { count: 2, speed: 35, size: 6, life: 0.7 });
      }
      if (f > 0.86) {
        nozzle.copy(carPos).addScaledVector(up, -0.4 * CAR_SCALE);
        thrusters.emit(nozzle, puffDir.set(0, -1, 0), { count: 3, speed: 40, size: 8, life: 0.9 });
      }
    }
  }

  // ---------- Cameos: a model or a basecamp beside the road at each stop ----------
  const routeProbe = new THREE.Vector3();
  const placed = []; // { name, station, centre }, for ?debug
  const keepOuts = []; // each base's ground footprint and trees, which a game road must stay off
  const anchors = []; // each cameo's model or camp, hidden when too far away to make out
  const CAMEO_RANGE = 1800; // metres: beyond this a cameo is a few pixels, not worth its draw calls
  let rocket = null; // { base, height, radius } once the Electron stands at the summit
  let swap = null; // { before, after }: the return stop's cameo changes once the car has flown back
  const camps = [];

  /** The road within 300 m (along it) of stop i, every 2 m. */
  const roadCache = [];
  function roadNear(i) {
    if (!roadCache[i]) {
      roadCache[i] = [];
      const span = 300 / route.length;
      for (let t = Math.max(0, stations[i] - span); t <= Math.min(1, stations[i] + span); t += 2 / route.length) {
        roadCache[i].push(route.pointAt(t, new THREE.Vector3()));
      }
    }
    return roadCache[i];
  }

  /** True when the box (centre on the ground, axis along its length) keeps clear of the road and the flight. */
  function clearOfTraffic(i, centre, axis, halfWidth, halfLength, height) {
    const across = tmp.crossVectors(up, axis).normalize();
    const pad = CAR_BOX.halfWidth + 1.5;
    const inside = (q, extra = 0) => {
      tmp2.subVectors(q, centre);
      return Math.abs(tmp2.dot(across)) < halfWidth + pad + extra && Math.abs(tmp2.dot(axis)) < halfLength + pad + extra;
    };
    for (const q of roadNear(i)) if (inside(q)) return false;
    // The flight leaves the summit and comes down onto the return stop: keep its path clear too.
    if (flight && (i === returnTo || i === stopCount - 1)) {
      for (let s = 0; s <= 120; s += 1) {
        const p = flight.getPoint(i === returnTo ? 1 - s / 600 : s / 600, routeProbe);
        if (p.y < centre.y + height + 6 && inside(p, 2)) return false;
      }
    }
    return true;
  }

  /**
   * Picks a spot beside the stop as the stop's camera sees it: next to the parked car
   * on screen (never in front of it, and mostly in view if behind it), preferably on the
   * side the car drove in from, so it drives past the cameo; clear of the road, on the
   * levelest ground nearby, in plain view, and on screen-right, away from the job card.
   * Vehicles park at three-quarters to the camera, nose the way the road runs;
   * `faceCamera` turns the front (+Z) straight to the camera instead.
   */
  function findSpot(i, halfWidth, halfLength, height, faceCamera) {
    const point = stationPoints[i];
    const along = route.tangentAt(stations[i], 0.004, new THREE.Vector3()).setY(0).normalize();
    const view = new THREE.Vector3(Math.cos(shots[i].angle), 0, Math.sin(shots[i].angle)); // stop -> camera
    const right = new THREE.Vector3().crossVectors(up, view).normalize(); // across the frame
    const eye = point.clone().addScaledVector(view, shots[i].distance).addScaledVector(up, CLOSE.height);
    const carBearing = Math.atan2(point.x - eye.x, point.z - eye.z);
    const carHalfAngle = Math.atan(CAR_BOX.halfLength / shots[i].distance);
    const across = new THREE.Vector3().crossVectors(up, along).normalize();
    // Vehicles: three-quarters to the camera, nose the way the road runs. Camps: facing it.
    const facing = faceCamera
      ? view.clone()
      : right.clone().multiplyScalar(right.dot(along) >= 0 ? 1 : -1).addScaledVector(view, 0.45).normalize();
    const facingSide = new THREE.Vector3().crossVectors(up, facing).normalize();
    const halfOnScreen = Math.abs(facing.dot(right)) * halfLength + Math.abs(facingSide.dot(right)) * halfWidth;
    const halfAcrossRoad = Math.abs(facing.dot(across)) * halfLength + Math.abs(facingSide.dot(across)) * halfWidth;
    const halfAlongRoad = Math.abs(facing.dot(along)) * halfLength + Math.abs(facingSide.dot(along)) * halfWidth;

    // Two families of spots: beside the car across the frame (with some depth), and on
    // the road's shoulder just behind or ahead of the car, which stays level on steep faces.
    const spots = [];
    const besideCar = CAR_BOX.halfLength + halfOnScreen;
    for (const sideSign of [-1, 1]) for (const lateral of [0.45, 0.7, 1, 1.3, 1.7, 2.3]) for (const depth of [-30, -20, -12, -6, 0, 8, 16, 26, 38, 52, 70]) {
      spots.push({ extra: Math.max(0, lateral - 1) * besideCar, depth, centre: point.clone()
        .addScaledVector(right, sideSign * lateral * besideCar)
        .addScaledVector(view, -depth) });
    }
    for (const direction of [-1, 1]) for (const gap of [2, 8, 16]) for (const sideSign of [-1, 1]) for (const shoulder of [1, 4, 9]) {
      spots.push({ extra: gap, depth: 0, centre: point.clone()
        .addScaledVector(along, direction * (CAR_BOX.halfLength + halfAlongRoad + gap))
        .addScaledVector(across, sideSign * (CAR_BOX.halfWidth + 2 + halfAcrossRoad + shoulder)) });
    }

    let best = null;
    let bestScore = -Infinity;
    for (const { centre, extra, depth } of spots) {
      centre.y = ground.elevation(centre.x, centre.z);
      if (!clearOfTraffic(i, centre, facing, halfWidth, halfLength, height)) continue;
      const offset = tmp.subVectors(centre, point);
      const screenRight = offset.dot(right) >= 0;
      const behind = offset.dot(along) < 0; // the car has just driven past it
      const away = Math.hypot(offset.x, offset.z);
      // Overlap with the car on screen, in radians of bearing.
      const range = Math.hypot(centre.x - eye.x, centre.z - eye.z);
      let separation = Math.abs(Math.atan2(centre.x - eye.x, centre.z - eye.z) - carBearing);
      separation = Math.min(separation, Math.PI * 2 - separation);
      const cameoHalfAngle = Math.atan(halfOnScreen / range);
      const overlap = Math.max(0, (carHalfAngle + cameoHalfAngle) * 1.05 - separation);
      // In front of the car it would hide it: never. Behind it, the car may cover a
      // little of it (a car parked in front of a truck), as long as most stays in view.
      const blocking = range < shots[i].distance - 2
        ? overlap * 400
        : 60 * Math.max(0, 0.85 - (1 - overlap / (2 * cameoHalfAngle)));
      let low = Infinity;
      let high = -Infinity;
      for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const y = ground.elevation(
          centre.x + facing.x * a * halfLength + facingSide.x * b * halfWidth,
          centre.z + facing.z * a * halfLength + facingSide.z * b * halfWidth,
        );
        low = Math.min(low, y);
        high = Math.max(high, y);
      }
      // The cameo stands on a base level with the highest ground under it, walled down to
      // the lowest: the wall's foot must stay off the road too, and on steep ground the
      // base must not stand in front of the car.
      const seat = high;
      const bank = (high - low + 2) * TERRACE_BANK + 1.5;
      if (!clearOfTraffic(i, centre, facing, halfWidth + bank, halfLength + bank, height)) continue;
      const moundInFront = high - low > 2.5 && range < shots[i].distance ? 20 : 0;
      // Hidden behind a rise from the stop's camera? (Checked low on the cameo.)
      let hidden = 0;
      for (let s = 1; s < 10; s += 1) {
        const f = s / 10;
        const y = eye.y + (seat + height * 0.35 - eye.y) * f;
        hidden = Math.max(hidden, ground.elevation(eye.x + (centre.x - eye.x) * f, eye.z + (centre.z - eye.z) * f) - y);
      }
      // Screen right is preferred (the job card sits on the left on wide screens), and
      // level with the car, so both share the frame without the camera backing far off.
      const score = -blocking - moundInFront - (high - low) * 2 - Math.max(0, hidden) * 6 - (screenRight ? 0 : 18)
        - (behind ? 0 : 4) - extra * 0.25 - (depth < 0 ? -depth * 0.8 : depth * 0.15)
        - Math.abs(seat - point.y) * 1.5 - Math.max(0, away - 30) * 0.4;
      if (score > bestScore) {
        bestScore = score;
        best = { centre, axis: facing, score, why: { blocking, spread: high - low, hidden, dy: seat - point.y, depth, extra, screenRight, behind } };
      }
    }
    return best;
  }

  /**
   * Plans one cameo at stop i: picks its spot, builds its base, and adds it to that
   * stop's framing. Returns the anchor the model goes in (origin on the base's top,
   * +Z forward).
   */
  function placeCameo(i, size, { name, faceCamera = false, upright = false }) {
    const halfWidth = size.x / 2;
    const halfLength = size.z / 2;
    const pad = upright ? 4.5 : BASE_MARGIN; // the launch pad also holds its tower and tanks
    // The stop's best camera bearing may leave no good spot (a cramped or sheer stretch:
    // only under the card, half hidden, or none). Then weigh its runner-up bearings too,
    // and keep the best camera-and-spot pair. Spots are sized for the whole base.
    const shot = shots[i];
    const trySpot = () => findSpot(i, halfWidth + pad, halfLength + pad, size.y, faceCamera);
    // The film reuses the exact bearings and spots the live site picks (exported from `placed`).
    const given = studio?.plan?.[i === returnTo && placed.some((p) => p.station === i) ? "return" : i];
    if (given) Object.assign(shot, { angle: given.angle, distance: given.distance });
    let spot = given ? { centre: new THREE.Vector3(...given.centre), axis: new THREE.Vector3(...given.axis), why: { screenRight: true, blocking: 0, hidden: 0 } } : trySpot();
    const poor = (s) => !s || !s.why.screenRight || s.why.blocking > 5 || s.why.hidden > 2;
    if (poor(spot)) {
      const original = { angle: shot.angle, distance: shot.distance, loss: 0 };
      let chosen = original;
      let bestTotal = spot ? spot.score : -Infinity;
      for (const option of shot.alternatives) {
        shot.angle = option.angle;
        shot.distance = option.distance;
        const candidate = trySpot();
        if (candidate && !poor(candidate) && candidate.score - option.loss * 12 > bestTotal) {
          bestTotal = candidate.score - option.loss * 12;
          spot = candidate;
          chosen = option;
        }
      }
      shot.angle = chosen.angle;
      shot.distance = chosen.distance;
    }
    if (!spot) return null;
    // Every cameo stands on a level base cut into the slope: snow for vehicles and camps,
    // concrete for the launch pad (wide enough for its tower and tanks).
    const view = new THREE.Vector3(Math.cos(shot.angle), 0, Math.sin(shot.angle));
    const roadClear = (x, z, radius) => roadNear(i).every((q) => Math.hypot(q.x - x, q.z - z) > radius + CAR_BOX.halfWidth + 1);
    const built = (studio?.base ?? createBase)({
      ground: ground.elevation,
      centre: spot.centre,
      axis: spot.axis,
      halfWidth: halfWidth + pad,
      halfLength: halfLength + pad,
      view,
      isClear: roadClear,
      style: upright ? "pad" : "snow",
      top: given?.top,
    });
    scene.add(built.object);
    keepOuts.push({ centre: spot.centre.clone(), footprint: built.footprint, trees: built.trees });
    const base = built.top;
    const anchor = new THREE.Group();
    anchor.position.set(spot.centre.x, base, spot.centre.z);
    anchor.rotation.y = Math.atan2(spot.axis.x, spot.axis.z);
    scene.add(anchor);
    anchors.push(anchor);
    if (upright) {
      anchor.add(launchPadKit(halfWidth, size.y));
      rocket = { base: anchor.position.clone(), height: size.y, radius: halfWidth };
    } else if (!faceCamera) {
      anchor.add(createContactShadow(size.x * 1.25, size.z * 1.12), conesKit(halfWidth, halfLength));
    }
    const from = stationPoints[i];
    const local = spot.centre.clone().sub(from).setY(base - from.y);
    shots[i].points.push(...boxCorners(local, spot.axis, halfWidth, halfLength, 0, size.y));
    placed.push({ name, station: i, angle: shot.angle, distance: shot.distance, spot: spot.centre.toArray(), top: base, axis: spot.axis.toArray(), centre: anchor.position.clone(), why: spot.why });
    return anchor;
  }

  /** A few traffic cones at the front corners of a vehicle's base, in the anchor's frame. */
  function conesKit(halfWidth, halfLength) {
    const cone = mergeGeometries([
      new THREE.ConeGeometry(0.3, 0.75, 8).translate(0, 0.42, 0).toNonIndexed(),
      new THREE.BoxGeometry(0.62, 0.06, 0.62).translate(0, 0.03, 0).toNonIndexed(),
    ].map((g) => (g.deleteAttribute("uv"), g)));
    const cones = new THREE.InstancedMesh(cone, new THREE.MeshStandardMaterial({ color: ORANGE, roughness: 0.7, flatShading: true }), 3);
    const spots = [[halfWidth + 0.9, halfLength + 0.6], [halfWidth + 0.9, halfLength - 1.6], [-halfWidth - 0.9, halfLength + 0.4]];
    const m = new THREE.Matrix4();
    spots.forEach(([x, z], k) => cones.setMatrixAt(k, m.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(CAR_SCALE * 0.9, CAR_SCALE * 0.9, CAR_SCALE * 0.9))));
    cones.castShadow = true;
    return cones;
  }

  /**
   * Launch pad dressing for the rocket, in the anchor's frame (rocket at the origin):
   * a white strongback tower with arms reaching to the rocket, two propellant tanks on
   * cradles, and a contact shadow at the foot.
   */
  function launchPadKit(radius, height) {
    const kit = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: "#dfe4e9", roughness: 0.6, flatShading: true });
    const dark = new THREE.MeshStandardMaterial({ color: "#3b3f44", roughness: 0.7, flatShading: true });
    const beams = [];
    const towerX = radius + 2.4;
    const towerH = height * 0.9;
    for (const z of [-0.8, 0.8]) for (const x of [towerX - 0.6, towerX + 0.6]) beams.push(new THREE.BoxGeometry(0.3, towerH, 0.3).translate(x, towerH / 2, z));
    for (let y = 2.5; y < towerH; y += 2.8) {
      beams.push(new THREE.BoxGeometry(1.5, 0.18, 0.18).translate(towerX, y, -0.8), new THREE.BoxGeometry(1.5, 0.18, 0.18).translate(towerX, y, 0.8));
      beams.push(new THREE.BoxGeometry(0.18, 0.18, 1.9).translate(towerX - 0.6, y, 0), new THREE.BoxGeometry(0.18, 0.18, 1.9).translate(towerX + 0.6, y, 0));
    }
    for (const y of [height * 0.3, height * 0.55, height * 0.8]) beams.push(new THREE.BoxGeometry(towerX - radius - 0.2, 0.35, 0.5).translate((towerX + radius) / 2 - 0.4, y, 0));
    const tower = new THREE.Mesh(mergeGeometries(beams), white);
    // Two upright propellant tanks on short skirts, on the far side of the pad.
    const tanks = [];
    for (const z of [-1.6, 1.6]) {
      tanks.push(new THREE.CapsuleGeometry(1, 2.6, 4, 10).translate(-radius - 2.4, 2.6, z));
      tanks.push(new THREE.CylinderGeometry(0.85, 0.95, 0.8, 10).translate(-radius - 2.4, 0.4, z));
    }
    const tankMesh = new THREE.Mesh(mergeGeometries(tanks.map((g) => (g.deleteAttribute("uv"), g.toNonIndexed()))), white);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(radius + 1.2, radius + 1.4, 0.08, 12).translate(0, 0.04, 0), dark); // flame deflector
    tower.castShadow = tankMesh.castShadow = ring.castShadow = true;
    tower.receiveShadow = tankMesh.receiveShadow = ring.receiveShadow = true;
    kit.add(tower, tankMesh, ring, createContactShadow(radius * 5, radius * 5, 0.45));
    return kit;
  }

  /** World-space size of a model cameo before it loads, on the generous side, so its spot and framing are fixed up front. */
  function plannedSize(cameo) {
    const factor = CAR_SCALE * (cameo.scale ?? 1);
    if (cameo.height) {
      const height = cameo.height * factor;
      return new THREE.Vector3(height * 0.12, height, height * 0.12);
    }
    const length = cameo.length * factor;
    return new THREE.Vector3(length * 0.5, length * 0.65, length);
  }

  // Every spot (and so every stop's framing) is settled now; models drop in once loaded.
  const pending = [];
  for (let i = 0; i < stopCount; i += 1) {
    const cameo = cameos[i];
    if (!cameo) continue;
    if (!cameo.model) {
      const camp = (studio?.basecamp ?? createBasecamp)({ logoUrl: cameo.logo });
      camp.object.scale.setScalar(BASECAMP_SCALE);
      const anchor = placeCameo(i, camp.size.clone().multiplyScalar(BASECAMP_SCALE), { name: `basecamp ${i}`, faceCamera: true });
      if (anchor) {
        anchor.add(camp.object);
        camps.push({ ...camp, at: anchor.position });
      }
      continue;
    }
    // The return stop holds two models in one spot (before and after the flight), sized for the bigger.
    const late = i === returnTo && returnCameo ? returnCameo : null;
    const size = plannedSize(cameo.model);
    if (late) size.max(plannedSize(late));
    const anchor = placeCameo(i, size, { name: `cameo ${i}`, upright: Boolean(cameo.model.height) });
    if (anchor) pending.push({ anchor, model: cameo.model, late });
  }

  const loadedModels = new Map(); // model url -> the cameo's object, for the game to borrow
  const loadCameo = (cameo) => (studio?.prop ?? loadProp)({
    url: cameo.model,
    length: cameo.length && cameo.length * CAR_SCALE,
    height: cameo.height && cameo.height * CAR_SCALE,
    scale: cameo.scale ?? 1,
  });

  /** Loads the 3D cameos in the background, after the scene is up, so they never hold up the first frame. */
  async function loadCameos() {
    await Promise.all(pending.map(async ({ anchor, model, late }) => {
      try {
        const [object, after] = await Promise.all([loadCameo(model), late && loadCameo(late)]);
        if (!studio) await renderer.compileAsync(object, camera, scene);
        // Upload its textures now (one model per frame), not on the frame it first comes into view.
        await new Promise(requestAnimationFrame);
        uploadTextures(renderer, object);
        anchor.add(object);
        loadedModels.set(model.model, object);
        if (after) {
          if (!studio) await renderer.compileAsync(after, camera, scene);
          await new Promise(requestAnimationFrame);
          uploadTextures(renderer, after);
          after.visible = false;
          anchor.add(after);
          loadedModels.set(late.model, after);
          swap = { before: object, after };
        }
      } catch (error) {
        console.warn("Cameo failed to load:", model.model, error);
      }
    }));
    renderer.shadowMap.needsUpdate = true;
  }

  let ventClock = 0;
  const ventOrigin = new THREE.Vector3();
  const ventDir = new THREE.Vector3();
  /** Per frame: the swap at the return stop, flags in the wind, and the rocket's cold vapour. */
  function updateCameos(dt, reducedMotion) {
    for (const anchor of anchors) anchor.visible = anchor.position.distanceToSquared(camera.position) < CAMEO_RANGE ** 2;
    if (swap) {
      const late = flown >= 0.5;
      if (swap.after.visible !== late) {
        swap.after.visible = late;
        swap.before.visible = !late;
        renderer.shadowMap.needsUpdate = true;
      }
    }
    if (reducedMotion) return;
    for (const camp of camps) {
      if (camp.at.distanceToSquared(camera.position) < CAMEO_RANGE ** 2) camp.update(clock);
    }
    // Electron on the pad vents liquid-oxygen boil-off: thin white wisps from the upper stage.
    if (rocket && rocket.base.distanceToSquared(camera.position) < CAMEO_RANGE ** 2) {
      ventClock += dt;
      if (ventClock > 0.11) {
        ventClock = 0;
        const a = Math.random() * Math.PI * 2;
        ventDir.set(Math.cos(a), -0.25, Math.sin(a));
        const level = Math.random() < 0.5 ? 0.62 : 0.8;
        ventOrigin.copy(rocket.base).addScaledVector(up, rocket.height * level).addScaledVector(ventDir, rocket.radius * 0.6);
        vents.emit(ventOrigin, ventDir, { count: 1, speed: 3.5, spread: 0.5, size: 2.2, life: 2.4 });
      }
    }
    vents.update(dt);
  }

  resize();
  renderer.shadowMap.needsUpdate = true;
  // Compile every shader up front, so the first scroll never stalls on a compile.
  onProgress(0.9, "Polishing the snow");
  // compileAsync first: with KHR_parallel_shader_compile the driver builds the programs off
  // the main thread, where a first render would compile them synchronously (~1.5 s blocked).
  if (!studio) await renderer.compileAsync(scene, camera);
  update(0);
  onProgress(1, "Ready");
  const cameosReady = loadCameos();

  return {
    state,
    renderer, // for ?debug profiling
    stations,
    stationPoints,
    projectsPeak,
    summit,
    routeLength: route.length,
    usingModel: car.usingModel,
    resize,
    update,
    project,
    /** Where the car actually is (0..1), which trails the scroll target while driving. */
    shownTrip: () => trip,
    /** Return-flight progress the car shows (0 on the road, 1 landed). */
    shownFlight: () => flown,
    hasFlight: Boolean(flight),
    internals: { anchors, placed, scene, renderer, camera, sun, timings, route, car, thrusters, vents, routeMaterial, ghostMaterial, flightMaterial, glow, carPos, carDir },
    /** Lowest clearance (m) of the car's flight path above the rendered terrain, sampled finely. */
    flightClearance() {
      if (!flight) return null;
      let min = Infinity;
      let at = 0;
      for (let i = 1; i < 400; i += 1) {
        const p = flight.getPoint(i / 400);
        const gap = p.y - ground.elevation(p.x, p.z);
        if (gap < min) [min, at] = [gap, i / 400];
      }
      return { min: Math.round(min * 10) / 10, at };
    },
    cameosReady,
    /**
     * Hands the car and camera to a game (js/game/race.js): after start(game), game.update(dt)
     * runs each frame in place of the scroll-driven drive; stop() returns to the page. Also
     * the pieces a game builds on.
     */
    play: {
      start(handler) {
        game = handler;
        routeLine.visible = ghost.visible = flightLine.visible = glow.visible = false;
        camera.clearViewOffset();
      },
      stop() {
        game = null;
        routeLine.visible = ghost.visible = true;
        flightLine.visible = Boolean(flight);
        camPos.copy(camera.position); // ease back to the page's shot from wherever the game left off
        resize();
      },
      scene,
      camera,
      car,
      thrusters,
      route,
      stations,
      carScale: CAR_SCALE,
      elevation: ground.elevation,
      portrait: () => portrait,
      clearView: clearLineOfSight,
      /** True where a cameo's base (or a tree beside it) stands on the ground at x/z. */
      keepOut(x, z) {
        for (const k of keepOuts) {
          if ((k.centre.x - x) ** 2 + (k.centre.z - z) ** 2 > 90 ** 2) continue;
          if (insidePolygon(k.footprint, x, z)) return true;
          if (k.trees.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 9)) return true;
        }
        return false;
      },
      /** Sets a vehicle down on the facets at x/z, heading along dirX/dirZ. Returns its height. */
      seat(object, x, z, dirX, dirZ, halfWheelbase, halfTrack, lift = 0) {
        const y = groundPoseAt(x, z, dirX, dirZ, halfWheelbase, halfTrack, object.quaternion) + lift;
        object.position.set(x, y, z);
        return y;
      },
      /** A copy of a cameo's model ({ model, length, ... } as in data/jobs.js), shared geometry. */
      async vehicle(cameo) {
        const loaded = loadedModels.get(cameo.model);
        const object = loaded ? loaded.clone() : await loadCameo(cameo);
        object.visible = true;
        return object;
      },
    },
    /** Where each cameo stands, and how far out each stop's camera sits to fit it. */
    cameos: () => ({
      placed: placed.map(({ name, station, centre, why }) => ({ name, station, centre: centre.toArray().map(Math.round), why })),
      shots: shots.map((s) => ({ distance: Math.round(s.fitDistance), fov: Math.round(s.fov * 10) / 10, offset: s.offset.toArray().map(Math.round) })),
      summitRadius: Math.round(summitFit.radius),
    }),
    debug: () => ({ rumble, eased: camPos.clone(), camera: camera.position.clone(), pose: pose.position.clone(), car: carPos.clone(), ground: ground.elevation(camera.position.x, camera.position.z), fov: camera.fov }),
    raycastPeak(clientX, clientY, radius = 60) {
      const p = project(projectsPeak);
      return p.visible && Math.hypot(p.x - clientX, p.y - clientY) < radius;
    },
  };
}
