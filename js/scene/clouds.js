import * as THREE from "three";

// Seeded PRNG (mulberry32) so the layout is identical on every load.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(x) {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep(a, b, x) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

// Soft fractal cloud texture: many overlapping radial gradients, white with a
// faint cool-blue underside. No hard alpha edges.
function makeCloudTexture(seed) {
  const rand = mulberry32(seed);
  const W = 512;
  const H = 256;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, W, H);

  const blob = (cx, cy, r, squish, alpha) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, squish);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.4, `rgba(255,255,255,${alpha * 0.55})`);
    g.addColorStop(0.75, `rgba(255,255,255,${alpha * 0.14})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Large soft base masses.
  const bases = 5 + Math.floor(rand() * 3);
  for (let i = 0; i < bases; i++) {
    const x = W * (0.28 + rand() * 0.44);
    const y = H * (0.42 + rand() * 0.16);
    blob(x, y, W * (0.14 + rand() * 0.07), 0.5 + rand() * 0.15, 0.2 + rand() * 0.08);
  }
  // Mid-sized lobes, slightly higher (cumulus-like tops).
  const mids = 14 + Math.floor(rand() * 6);
  for (let i = 0; i < mids; i++) {
    const x = W * (0.2 + rand() * 0.6);
    const y = H * (0.34 + rand() * 0.28);
    blob(x, y, W * (0.07 + rand() * 0.08), 0.55 + rand() * 0.2, 0.14 + rand() * 0.1);
  }
  // Small fractal detail.
  const smalls = 22 + Math.floor(rand() * 10);
  for (let i = 0; i < smalls; i++) {
    const x = W * (0.16 + rand() * 0.68);
    const y = H * (0.32 + rand() * 0.34);
    blob(x, y, W * (0.025 + rand() * 0.04), 0.6 + rand() * 0.25, 0.1 + rand() * 0.1);
  }

  // Faint cool-blue underside, applied only where cloud already exists.
  ctx.globalCompositeOperation = "source-atop";
  const under = ctx.createLinearGradient(0, H * 0.3, 0, H * 0.72);
  under.addColorStop(0, "rgba(170,195,230,0)");
  under.addColorStop(1, "rgba(150,178,222,0.38)");
  ctx.fillStyle = under;
  ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = "source-over";

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const INNER_RADIUS = 1200;
const EDGE_FADE = 700; // metres of fade near the annulus edges (hides wrap pop)
const _dir = new THREE.Vector3();

export function createClouds({
  centre,
  count = 26,
  minY = 1900,
  maxY = 3100,
  radius = 7000,
}) {
  const group = new THREE.Group();
  group.name = "clouds";

  const textures = [];
  for (let i = 0; i < 4; i++) textures.push(makeCloudTexture(1013 + i * 7919));

  const rand = mulberry32(20240607);
  const clouds = new Array(count);

  for (let i = 0; i < count; i++) {
    // Area-uniform scatter in the annulus.
    const ang = rand() * Math.PI * 2;
    const d = Math.sqrt(
      INNER_RADIUS * INNER_RADIUS +
        rand() * (radius * radius - INNER_RADIUS * INNER_RADIUS)
    );
    const dx = Math.cos(ang) * d;
    const dz = Math.sin(ang) * d;
    const y = minY + rand() * (maxY - minY);

    const width = 900 + rand() * 1700;
    const height = width / 2.2;
    const baseOpacity = 0.55 + rand() * 0.25;
    const speed = 2 + rand() * 4;

    const material = new THREE.SpriteMaterial({
      map: textures[i % textures.length],
      color: 0xffffff,
      transparent: true,
      depthWrite: false,
      fog: true,
      opacity: baseOpacity,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(width, height, 1);
    sprite.position.set(centre.x + dx, y, centre.z + dz);
    sprite.renderOrder = 10;
    sprite.name = "cloud";
    group.add(sprite);

    clouds[i] = { sprite, material, baseOpacity, speed, dx, dz };
  }

  const cx = centre.x;
  const cz = centre.z;
  const R2 = radius * radius;
  const I2 = INNER_RADIUS * INNER_RADIUS;

  function update(dt, camera) {
    camera.getWorldDirection(_dir);
    const camPos = camera.position;
    const camX = camPos.x;
    const camY = camPos.y;
    const camZ = camPos.z;
    const lookUp = clamp01(_dir.y * 2.0);

    for (let i = 0; i < count; i++) {
      const c = clouds[i];
      let dx = c.dx + c.speed * dt;
      const dz = c.dz;

      // Half-width of the annulus' outer disc at this z, and of the hole.
      const hx = Math.sqrt(Math.max(R2 - dz * dz, 0));
      const ih = Math.abs(dz) < INNER_RADIUS ? Math.sqrt(I2 - dz * dz) : 0;

      if (dx > hx) dx = -hx;
      else if (ih > 0 && dx > -ih && dx < ih) dx = ih; // hop over the summit hole
      c.dx = dx;

      const sprite = c.sprite;
      const px = cx + dx;
      sprite.position.x = px;

      // Fade near the annulus edges so wrapping never pops.
      const ax = dx < 0 ? -dx : dx;
      let edge = clamp01((hx - ax) / EDGE_FADE);
      if (ih > 0) edge = Math.min(edge, clamp01((ax - ih) / EDGE_FADE));

      // Camera distance fade: gone by 700 m, full beyond 2,400 m, so camera moves
      // never fly through a wall of cloud.
      const ddx = px - camX;
      const ddy = sprite.position.y - camY;
      const ddz = cz + dz - camZ;
      const dist = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
      const near = smoothstep(700, 2400, dist);

      // Gentle fade when the camera is below the cloud and looking up.
      const below = clamp01(-ddy / 800);
      const heightFade = 1 - 0.4 * below * lookUp;

      c.material.opacity = c.baseOpacity * edge * near * heightFade;
      sprite.visible = c.material.opacity > 0.002;
    }
  }

  return { object: group, update };
}
