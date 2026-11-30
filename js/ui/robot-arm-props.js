import * as THREE from "three";

/**
 * The things the robot arm sorts: an egg, a Benchy-style test boat and a wrapped roll of
 * coins, modelled at real size in metres, each with its origin at the centre of its base.
 * (The arm samples their surfaces to know where its fingers will touch.)
 */

const material = (color, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** A hen's egg: 57 mm tall, 43 mm across, wider towards the bottom. */
export function createEgg() {
  const H = 0.057;
  const R = 0.0215;
  const radiusAt = (t) => R * Math.sin(t) * (1 + 0.1 * Math.cos(t));
  const profile = [];
  for (let i = 0; i <= 24; i++) {
    const t = (i / 24) * Math.PI;
    profile.push(new THREE.Vector2(Math.max(radiusAt(t), 1e-5), (H / 2) * (1 - Math.cos(t))));
  }
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(profile, 28), material("#e9d3b4", 0.75));
  const group = new THREE.Group();
  group.add(mesh);
  return {
    name: "egg",
    group,
    height: H,
    seat: 0.004, // settles into a platform's centre hole
    footprint: R,
  };
}

/** A roll of 25 toonies in a paper wrapper: 29 mm across, 44 mm tall, crimped at both ends. */
export function createCoinRoll() {
  const R = 0.0146;
  const H = 0.044;
  const CRIMP = 0.004;
  const paper = material("#d9c29a", 0.85);
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H - 2 * CRIMP, 28, 1, true), paper);
  body.position.y = H / 2;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.0002, R + 0.0002, 0.012, 28, 1, true), material("#c8102e", 0.7));
  band.position.y = H / 2;
  group.add(body, band);
  for (const top of [false, true]) {
    // The wrapper folds in over the end coin, leaving its face showing.
    const crimp = new THREE.Mesh(new THREE.CylinderGeometry(top ? R * 0.72 : R, top ? R : R * 0.72, CRIMP, 28, 1, true), paper);
    crimp.position.y = top ? H - CRIMP / 2 : CRIMP / 2;
    const ring = new THREE.Mesh(new THREE.CircleGeometry(R * 0.72, 28), material("#c9ccd1", 0.35, 0.8));
    const core = new THREE.Mesh(new THREE.CircleGeometry(R * 0.42, 24), material("#c9a640", 0.35, 0.8));
    ring.rotation.x = core.rotation.x = top ? -Math.PI / 2 : Math.PI / 2;
    ring.position.y = top ? H - 0.0004 : 0.0004;
    core.position.y = ring.position.y + (top ? 0.0001 : -0.0001);
    group.add(crimp, ring, core);
  }
  return { name: "coins", group, height: H, seat: 0, footprint: R };
}

/**
 * A Benchy-style tugboat: 60 mm long, 31 mm wide, 48 mm tall. Hull with a pointed bow, a
 * cabin with a front window and porthole side windows, a flat roof and a chimney.
 */
export function createBenchy() {
  const L = 0.06;
  const W = 0.031;
  const HULL = 0.017;
  const color = material("#2f6fd6", 0.55);
  const group = new THREE.Group();

  // Hull: top-view outline extruded upwards (shape drawn in x/z, extruded along y).
  const hull = new THREE.Shape();
  hull.moveTo(-L / 2, -W / 2);
  hull.lineTo(0.004, -W / 2);
  hull.quadraticCurveTo(0.024, -W / 2, L / 2, 0);
  hull.quadraticCurveTo(0.024, W / 2, 0.004, W / 2);
  hull.lineTo(-L / 2, W / 2);
  hull.closePath();
  const deck = new THREE.Path();
  const inset = 0.0025;
  deck.moveTo(-L / 2 + inset, -W / 2 + inset);
  deck.lineTo(0.004, -W / 2 + inset);
  deck.quadraticCurveTo(0.021, -W / 2 + inset, L / 2 - 0.006, 0);
  deck.quadraticCurveTo(0.021, W / 2 - inset, 0.004, W / 2 - inset);
  deck.lineTo(-L / 2 + inset, W / 2 - inset);
  deck.closePath();
  const extrudeUp = (shape, depth, bevel = 0.0012) => {
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 10 });
    geometry.rotateX(-Math.PI / 2); // shape x/y -> x/-z, extrusion -> +y
    return geometry;
  };
  const hullMesh = new THREE.Mesh(extrudeUp(hull, HULL - 0.0024), color);
  hullMesh.position.y = 0.0012;
  group.add(hullMesh);
  // A raised gunwale round the deck.
  const gunwale = new THREE.Shape(hull.getPoints(16));
  gunwale.holes.push(deck);
  const rim = new THREE.Mesh(extrudeUp(gunwale, 0.003, 0), color);
  rim.position.y = HULL;
  group.add(rim);

  // Cabin: four walls with window holes, a roof and a chimney.
  const cabin = { x0: -0.022, x1: 0.004, z: 0.012, y0: HULL, y1: 0.039, t: 0.0018 };
  const wall = (width, height, hole) => {
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2, 0);
    shape.lineTo(width / 2, 0);
    shape.lineTo(width / 2, height);
    shape.lineTo(-width / 2, height);
    shape.closePath();
    if (hole) shape.holes.push(hole);
    return new THREE.ExtrudeGeometry(shape, { depth: cabin.t, bevelEnabled: false });
  };
  const h = cabin.y1 - cabin.y0;
  const len = cabin.x1 - cabin.x0;
  const square = (w, hh, y) => {
    const p = new THREE.Path();
    p.moveTo(-w / 2, y);
    p.lineTo(-w / 2, y + hh);
    p.lineTo(w / 2, y + hh);
    p.lineTo(w / 2, y);
    p.closePath();
    return p;
  };
  const round = (r, y) => new THREE.Path().absarc(0, y, r, 0, Math.PI * 2, true);
  const front = new THREE.Mesh(wall(cabin.z * 2, h, square(0.014, 0.009, h * 0.45)), color);
  front.rotation.y = Math.PI / 2;
  front.position.set(cabin.x1 - cabin.t, cabin.y0, 0);
  const back = new THREE.Mesh(wall(cabin.z * 2, h, square(0.008, h * 0.68, 0.002)), color); // the doorway
  back.rotation.y = Math.PI / 2;
  back.position.set(cabin.x0, cabin.y0, 0);
  const sideA = new THREE.Mesh(wall(len, h, round(0.0045, h * 0.55)), color);
  sideA.position.set((cabin.x0 + cabin.x1) / 2, cabin.y0, cabin.z - cabin.t);
  const sideB = sideA.clone();
  sideB.position.z = -cabin.z;
  const roof = new THREE.Mesh(new THREE.BoxGeometry(len + 0.008, 0.0028, cabin.z * 2 + 0.004), color);
  roof.position.set((cabin.x0 + cabin.x1) / 2 + 0.002, cabin.y1 + 0.0014, 0);
  const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.0034, 0.0038, 0.0085, 16), color);
  chimney.position.set(cabin.x0 + 0.007, cabin.y1 + 0.0028 + 0.0042, 0);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.004, 0.01), color); // the deck box at the stern
  box.position.set(-L / 2 + 0.006, HULL + 0.002, 0);
  group.add(front, back, sideA, sideB, roof, chimney, box);

  return {
    name: "benchy",
    group,
    height: 0.048,
    seat: 0,
    footprint: L / 2,
  };
}
