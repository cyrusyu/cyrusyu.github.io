// Stand-in low-poly 1990 Mazda MX-5 Miata (NA). Replaced by assets/models/miata.glb when present.
// Units: meters. Forward = +Z, up = +Y, origin on ground between the axles.
import * as THREE from "three";

export function createStandInMiata() {
  const group = new THREE.Group();
  group.name = "miata_standin";

  // ---------- Materials (shared) ----------
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4f4f1, roughness: 0.35, metalness: 0.0,
    clearcoat: 1, clearcoatRoughness: 0.15,
  });
  const topMat = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.9, metalness: 0.0 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x1e2730, roughness: 0.1, metalness: 0.2, side: THREE.DoubleSide,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.95, metalness: 0.0 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd0d3d8, roughness: 0.3, metalness: 0.9 });
  const discMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.6, metalness: 0.5 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 0.8, metalness: 0.0 });
  const plasticMat = new THREE.MeshStandardMaterial({ color: 0x2a2b2e, roughness: 0.7, metalness: 0.0 });
  const seamMat = new THREE.MeshStandardMaterial({ color: 0x8d8d88, roughness: 0.6, metalness: 0.0 });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xb01418, roughness: 0.3, metalness: 0.0, emissive: 0x3a0505,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xff9a1f, roughness: 0.3, metalness: 0.0, emissive: 0x3a2000,
  });

  const add = (geo, mat, x = 0, y = 0, z = 0, parent = group) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // Extrude a side profile (shape x = world Z, shape y = world Y) across the car's width.
  // Total width = width. Bevel expands the outline by bevelSize in the profile plane.
  const extrudeProfile = (shape, width, bevelThickness, bevelSize, curveSegments) => {
    const depth = width - 2 * bevelThickness;
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness,
      bevelSize,
      bevelOffset: 0,
      bevelSegments: 2,
      curveSegments,
      steps: 1,
    });
    geo.translate(0, 0, -depth / 2);
    geo.rotateY(-Math.PI / 2); // shape +x -> world +z, extrusion axis -> world x
    geo.computeVertexNormals();
    return geo;
  };

  const WHEEL_Z = 1.135;     // half wheelbase (2.27 m)
  const TRACK_X = 0.705;     // half track (1.41 m)
  const TIRE_R = 0.29;
  const BEVEL = 0.05;        // in-plane expansion of body outline

  // ---------- Main body (side profile with wheel arches) ----------
  const AR = 0.38;                       // arch radius in profile (about 0.33 after bevel)
  const dy = 0.20 - TIRE_R;
  const hx = Math.sqrt(AR * AR - dy * dy);
  const aL = Math.atan2(dy, -hx);
  const aR = Math.atan2(dy, hx);

  const body = new THREE.Shape();
  body.moveTo(-1.80, 0.20);
  body.lineTo(-WHEEL_Z - hx, 0.20);
  body.absarc(-WHEEL_Z, TIRE_R, AR, aL, aR, true);
  body.lineTo(WHEEL_Z - hx, 0.20);
  body.absarc(WHEEL_Z, TIRE_R, AR, aL, aR, true);
  body.lineTo(1.82, 0.20);
  body.lineTo(1.90, 0.28);
  body.lineTo(1.935, 0.45);
  body.lineTo(1.90, 0.58);
  body.splineThru([ // hood, cowl, beltline, rear deck
    new THREE.Vector2(1.60, 0.69),
    new THREE.Vector2(1.00, 0.76),
    new THREE.Vector2(0.45, 0.80),
    new THREE.Vector2(-0.30, 0.81),
    new THREE.Vector2(-1.20, 0.82),
    new THREE.Vector2(-1.75, 0.84),
  ]);
  body.lineTo(-1.91, 0.78);
  body.lineTo(-1.935, 0.60);
  body.lineTo(-1.915, 0.40);
  body.lineTo(-1.84, 0.24);
  body.lineTo(-1.80, 0.20);

  add(extrudeProfile(body, 1.68, 0.10, BEVEL, 6), bodyMat);

  // Dark wheel-well liners so you cannot see through the arches
  const linerGeo = new THREE.BoxGeometry(1.22, 0.14, 0.70);
  add(linerGeo, darkMat, 0, 0.60, WHEEL_Z);
  add(linerGeo, darkMat, 0, 0.60, -WHEEL_Z);

  // ---------- Soft top ----------
  const top = new THREE.Shape();
  top.moveTo(-1.30, 0.80);
  top.lineTo(0.40, 0.80);
  top.lineTo(0.14, 1.12);
  top.lineTo(0.02, 1.16);
  top.lineTo(-0.30, 1.18);
  top.lineTo(-0.70, 1.12);
  top.lineTo(-1.00, 0.98);
  top.lineTo(-1.26, 0.84);
  top.lineTo(-1.30, 0.80);
  add(extrudeProfile(top, 1.40, 0.12, BEVEL, 6), topMat);

  // Side windows (flat glass on the soft-top cap faces, shared geometry)
  const win = new THREE.Shape();
  win.moveTo(0.04, 0.88);
  win.lineTo(0.10, 1.09);
  win.lineTo(-0.05, 1.135);
  win.lineTo(-0.45, 1.145);
  win.lineTo(-0.78, 1.06);
  win.lineTo(-0.90, 0.88);
  win.lineTo(0.04, 0.88);
  const winGeo = new THREE.ShapeGeometry(win);
  winGeo.rotateY(-Math.PI / 2); // shape x -> world z
  add(winGeo, glassMat, 0.706, 0, 0);
  add(winGeo, glassMat, -0.706, 0, 0);

  // Rear window on the sloping back of the top
  {
    const dz = 0.30, dyy = 0.14;
    const len = Math.hypot(dz, dyy);
    const th = Math.atan2(dz, dyy);
    const nY = Math.sin(th), nZ = -Math.cos(th); // outward normal (up/back)
    const off = BEVEL + 0.006;
    const rw = add(new THREE.BoxGeometry(1.0, len * 0.85, 0.01), glassMat,
      0, 1.05 + nY * off, -0.85 + nZ * off);
    rw.rotation.x = th;
  }

  // ---------- Windshield + frame ----------
  {
    const baseZ = 0.52, baseY = 0.85, topZ = 0.20, topY = 1.16;
    const wdz = topZ - baseZ, wdy = topY - baseY;
    const len = Math.hypot(wdz, wdy);
    const ws = new THREE.Group();
    ws.position.set(0, (baseY + topY) / 2, (baseZ + topZ) / 2);
    ws.rotation.x = Math.atan2(wdz, wdy);
    add(new THREE.BoxGeometry(1.28, len, 0.012), glassMat, 0, 0, 0, ws);
    const pillarGeo = new THREE.BoxGeometry(0.05, len + 0.02, 0.04);
    add(pillarGeo, bodyMat, 0.65, 0, 0, ws);
    add(pillarGeo, bodyMat, -0.65, 0, 0, ws);
    add(new THREE.BoxGeometry(1.36, 0.045, 0.045), bodyMat, 0, len / 2, 0, ws);
    add(new THREE.BoxGeometry(1.36, 0.04, 0.04), bodyMat, 0, -len / 2, 0, ws);
    group.add(ws);
  }

  // ---------- Pop-up headlight seams on the hood ----------
  {
    const hoodPts = [[1.90, 0.58], [1.60, 0.69], [1.00, 0.76], [0.45, 0.80]];
    const hoodY = (z) => {
      for (let i = 0; i < hoodPts.length - 1; i++) {
        const [z0, y0] = hoodPts[i], [z1, y1] = hoodPts[i + 1];
        if (z <= z0 && z >= z1) return y0 + (y1 - y0) * ((z - z0) / (z1 - z0));
      }
      return 0.8;
    };
    const t = 0.006, w = 0.38, d = 0.22, z = 1.38;
    const slope = (hoodY(z - 0.1) - hoodY(z + 0.1)) / 0.2;
    const hGeoX = new THREE.BoxGeometry(w, t, 0.012);
    const hGeoZ = new THREE.BoxGeometry(0.012, t, d);
    for (const sx of [-1, 1]) {
      const g = new THREE.Group();
      g.position.set(sx * 0.50, hoodY(z) + BEVEL + 0.002, z);
      g.rotation.x = Math.atan(slope);
      add(hGeoX, seamMat, 0, 0, d / 2, g);
      add(hGeoX, seamMat, 0, 0, -d / 2, g);
      add(hGeoZ, seamMat, w / 2, 0, 0, g);
      add(hGeoZ, seamMat, -w / 2, 0, 0, g);
      group.add(g);
    }
  }

  // ---------- Front: oval mouth, amber markers, lower lip ----------
  {
    const mouth = new THREE.SphereGeometry(1, 14, 8);
    const m = add(mouth, darkMat, 0, 0.33, 1.955);
    m.scale.set(0.30, 0.06, 0.035);
    add(new THREE.BoxGeometry(1.40, 0.04, 0.05), plasticMat, 0, 0.235, 1.86);
    const amberGeo = new THREE.BoxGeometry(0.11, 0.05, 0.03);
    add(amberGeo, amberMat, 0.66, 0.50, 1.962);
    add(amberGeo, amberMat, -0.66, 0.50, 1.962);
  }

  // ---------- Rear: slim bumper + taillights ----------
  {
    add(new THREE.BoxGeometry(1.50, 0.11, 0.05), plasticMat, 0, 0.34, -1.955);
    const tailGeo = new THREE.BoxGeometry(0.34, 0.10, 0.03);
    add(tailGeo, tailMat, 0.55, 0.62, -1.972);
    add(tailGeo, tailMat, -0.55, 0.62, -1.972);
  }

  // ---------- Side mirrors ----------
  {
    const stalk = new THREE.BoxGeometry(0.14, 0.02, 0.03);
    const housing = new THREE.BoxGeometry(0.10, 0.07, 0.13);
    for (const sx of [-1, 1]) {
      add(stalk, bodyMat, sx * 0.74, 0.90, 0.48);
      add(housing, bodyMat, sx * 0.83, 0.93, 0.46);
    }
  }

  // ---------- Wheels ----------
  const tireGeo = new THREE.CylinderGeometry(TIRE_R, TIRE_R, 0.19, 18);
  tireGeo.rotateZ(Math.PI / 2);
  const discGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.17, 12);
  discGeo.rotateZ(Math.PI / 2);
  const ringGeoR = new THREE.RingGeometry(0.165, 0.195, 16);
  ringGeoR.rotateY(Math.PI / 2);   // faces +x
  const ringGeoL = new THREE.RingGeometry(0.165, 0.195, 16);
  ringGeoL.rotateY(-Math.PI / 2);  // faces -x
  const spokeGeo = new THREE.BoxGeometry(0.02, 0.34, 0.045);

  const wheels = [];
  const makeWheel = (name, sx, z) => {
    const w = new THREE.Group();
    w.name = name;
    w.position.set(sx * TRACK_X, TIRE_R, z);
    add(tireGeo, tireMat, 0, 0, 0, w);
    add(discGeo, discMat, 0, 0, 0, w);
    add(sx > 0 ? ringGeoR : ringGeoL, rimMat, sx * 0.099, 0, 0, w);
    for (let i = 0; i < 3; i++) {
      const s = add(spokeGeo, rimMat, sx * 0.088, 0, 0, w);
      s.rotation.x = (i * Math.PI) / 3;
    }
    group.add(w);
    wheels.push(w);
    return w;
  };
  makeWheel("wheel_fl", 1, WHEEL_Z);   // +x is the car's left when facing +z
  makeWheel("wheel_fr", -1, WHEEL_Z);
  makeWheel("wheel_rl", 1, -WHEEL_Z);
  makeWheel("wheel_rr", -1, -WHEEL_Z);

  group.userData.wheels = wheels;

  group.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  return group;
}
