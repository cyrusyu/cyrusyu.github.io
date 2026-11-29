// Cold-gas thruster puffs: a pooled particle system rendered as one THREE.Points
// draw call. Puffs blast out, slow with drag, expand ~4.5x and fade. Set
// material uniform `scale` (via object.material.uniforms.scale.value) to
// renderer.getDrawingBufferSize().y * 0.5 on init and resize.
import * as THREE from "three";

function makePuffTexture() {
  const S = 128;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  const h = S / 2;
  const grad = g.createRadialGradient(h, h, 0, h, h, h);
  // Colour stays white all the way out (only alpha falls off), so the soft edge never
  // reads as a grey ring once filtered and blended.
  grad.addColorStop(0, "rgba(255,255,255,0.95)");
  grad.addColorStop(0.4, "rgba(255,255,255,0.7)");
  grad.addColorStop(0.75, "rgba(255,255,255,0.22)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  // cloudy lumps
  for (let i = 0; i < 14; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * S * 0.22;
    const x = h + Math.cos(a) * r;
    const y = h + Math.sin(a) * r;
    const rad = S * (0.14 + Math.random() * 0.14);
    const gg = g.createRadialGradient(x, y, 0, x, y, rad);
    gg.addColorStop(0, "rgba(255,255,255,0.35)");
    gg.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gg;
    g.fillRect(0, 0, S, S);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
uniform float scale;
attribute float aSize;
attribute float aOpacity;
attribute float aRotation;
varying float vAlpha;
varying float vRot;
void main() {
  vAlpha = aOpacity;
  vRot = aRotation;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = aSize * scale / -mvPosition.z;
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
uniform sampler2D map;
varying float vAlpha;
varying float vRot;
void main() {
  #include <logdepthbuf_fragment>
  float cs = cos(vRot);
  float sn = sin(vRot);
  vec2 p = gl_PointCoord - 0.5;
  vec2 uv = vec2(cs * p.x - sn * p.y, sn * p.x + cs * p.y) + 0.5;
  vec4 tex = texture2D(map, uv);
  // Faint cool shading toward the edge gives the puff volume without a hard rim.
  float edge = smoothstep(0.0, 0.5, length(p));
  gl_FragColor = vec4(mix(vec3(1.0), vec3(0.86, 0.9, 0.96), edge), tex.a * vAlpha);
  if (gl_FragColor.a < 0.003) discard;
  #include <fog_fragment>
}
`;

export function createThrusters({ max = 160 } = {}) {
  const positions = new Float32Array(max * 3);
  const sizes = new Float32Array(max);
  const opacities = new Float32Array(max);
  const rotations = new Float32Array(max);

  const vel = new Float32Array(max * 3);
  const age = new Float32Array(max);
  const lifeArr = new Float32Array(max); // 0 = dead
  const baseSize = new Float32Array(max);
  const spin = new Float32Array(max);

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const sizeAttr = new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage);
  const opAttr = new THREE.BufferAttribute(opacities, 1).setUsage(THREE.DynamicDrawUsage);
  const rotAttr = new THREE.BufferAttribute(rotations, 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", posAttr);
  geometry.setAttribute("aSize", sizeAttr);
  geometry.setAttribute("aOpacity", opAttr);
  geometry.setAttribute("aRotation", rotAttr);

  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { map: { value: makePuffTexture() }, scale: { value: 1 } },
    ]),
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    fog: true,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 4;

  // scratch (preallocated)
  const dir = new THREE.Vector3();
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const ref = new THREE.Vector3();
  let cursor = 0;

  function emit(origin, direction, { count = 6, speed = 60, spread = 0.35, size = 9, life = 1.1 } = {}) {
    dir.copy(direction);
    if (dir.lengthSq() < 1e-12) return;
    dir.normalize();
    // orthonormal basis around dir
    if (Math.abs(dir.y) < 0.9) ref.set(0, 1, 0); else ref.set(1, 0, 0);
    tmpA.crossVectors(dir, ref).normalize(); // u
    tmpB.crossVectors(dir, tmpA); // v (unit, since dir and u are orthonormal)

    for (let n = 0; n < count; n++) {
      const i = cursor;
      cursor = (cursor + 1) % max;
      const phi = Math.random() * Math.PI * 2;
      const theta = spread * Math.sqrt(Math.random());
      const st = Math.sin(theta);
      const ct = Math.cos(theta);
      const cp = Math.cos(phi) * st;
      const sp = Math.sin(phi) * st;
      const s = speed * (0.75 + Math.random() * 0.5);
      const k = i * 3;
      vel[k] = (dir.x * ct + tmpA.x * cp + tmpB.x * sp) * s;
      vel[k + 1] = (dir.y * ct + tmpA.y * cp + tmpB.y * sp) * s;
      vel[k + 2] = (dir.z * ct + tmpA.z * cp + tmpB.z * sp) * s;
      positions[k] = origin.x;
      positions[k + 1] = origin.y;
      positions[k + 2] = origin.z;
      age[i] = 0;
      lifeArr[i] = life * (0.85 + Math.random() * 0.3);
      baseSize[i] = size * (0.8 + Math.random() * 0.4);
      rotations[i] = Math.random() * Math.PI * 2;
      spin[i] = (Math.random() - 0.5) * 1.6;
      sizes[i] = baseSize[i];
      opacities[i] = 0.85;
    }
    posAttr.needsUpdate = sizeAttr.needsUpdate = opAttr.needsUpdate = rotAttr.needsUpdate = true;
  }

  function update(dt) {
    const drag = Math.exp(-dt * 2.2);
    for (let i = 0; i < max; i++) {
      const L = lifeArr[i];
      if (L <= 0) continue;
      const a = (age[i] += dt);
      if (a >= L) {
        lifeArr[i] = 0;
        sizes[i] = 0;
        opacities[i] = 0;
        continue;
      }
      const t = a / L;
      const k = i * 3;
      vel[k] *= drag;
      vel[k + 1] = vel[k + 1] * drag + 3 * dt;
      vel[k + 2] *= drag;
      positions[k] += vel[k] * dt;
      positions[k + 1] += vel[k + 1] * dt;
      positions[k + 2] += vel[k + 2] * dt;
      const e = 1 - (1 - t) * (1 - t) * (1 - t); // ease-out cubic
      sizes[i] = baseSize[i] * (1 + 3.5 * e);
      opacities[i] = 0.85 * (1 - t * t); // ease-in fade
      rotations[i] += spin[i] * dt;
    }
    posAttr.needsUpdate = sizeAttr.needsUpdate = opAttr.needsUpdate = rotAttr.needsUpdate = true;
  }

  return { object: points, emit, update };
}
