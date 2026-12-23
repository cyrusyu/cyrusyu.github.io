import * as THREE from "three";

/**
 * What each part does in its card. A scene has the words on its button (to go to the other state), how long the
 * movement takes, where the camera is at each point of it, the bodies it `moves` by themselves (the rest are joined to
 * what they sit in: model.js), and `build`, which dresses the bodies and returns the step that poses them. `at` runs
 * from 0 to 1, and a step returns true while nothing in it moves by itself. Everything is in the part's own axes:
 * millimetres, z up, front toward -y.
 */
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
/** How far a movement that lasts from `a` to `b` has come, eased. */
const part = (at, a, b) => {
  const t = clamp((at - a) / (b - a));
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const mix = (a, b, t) => a + (b - a) * t;
const mixed = (a, b, t) => a.map((v, i) => mix(v, b[i], t));

const FINISH = {
  polished: { metalness: 1, roughness: 0.16 },
  brushed: { metalness: 1, roughness: 0.34 },
  cast: { metalness: 0.45, roughness: 0.4 },
  black: { metalness: 0.85, roughness: 0.42 },
  anodised: { metalness: 0.9, roughness: 0.3 },
  print: { metalness: 0, roughness: 0.72 },
  glass: { metalness: 0.1, roughness: 0.08 },
  plastic: { metalness: 0, roughness: 0.42 },
};
function dress(body, finish, color) {
  Object.assign(body.userData.material, FINISH[finish]);
  if (color) body.userData.material.color.set(color);
}
/** A floor that shows only shadows. */
function floor(root, z, size, dark = 0.26) {
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.ShadowMaterial({ color: "#0b1a2a", opacity: dark }));
  plane.position.z = z;
  plane.receiveShadow = true;
  root.add(plane);
  return plane;
}
/** Moves bodies into a group whose origin is a joint. */
function joint(root, at, bodies) {
  const group = new THREE.Group();
  group.position.fromArray(at);
  const inner = new THREE.Group();
  inner.position.fromArray(at).negate();
  if (bodies.length) inner.add(...bodies);
  group.add(inner);
  root.add(group);
  return group;
}

const keychain = {
  moves: ["front_plate", "back_plate", "barrel"],
  verbs: ["Take it apart", "Put it together"],
  seconds: 4.6,
  hold: [5, 2.4],
  view: (t) => ({ at: mixed([0, 0, 2], [0, -8, -8], t), radius: mix(49, 58, t), yaw: mix(-0.5, -0.92, t), pitch: mix(0.1, 0.3, t), low: -0.9 }),
  build({ root, bodies: b }) {
    dress(b.split_ring, "polished", "#c9ced4");
    dress(b.barrel, "polished", "#d3d7dc");
    for (const name of ["front_plate", "back_plate"]) dress(b[name], "brushed", "#c6cad0");
    dress(b.spacer, "brushed", "#a4aab1");
    const screws = ["screw_top", "screw_middle", "screw_bottom"].map((name) => b[name]);
    screws.forEach((screw) => dress(screw, "black", "#3b3e43"));
    dress(b.gear, "anodised", "#8b4fe6");

    // It hangs from a peg by its ring.
    const peg = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 34, 40), new THREE.MeshStandardMaterial({ color: "#b98a56", roughness: 0.6 }));
    peg.position.set(0, 0, 42.4);
    peg.castShadow = peg.receiveShadow = true;
    root.add(peg);

    const PITCH = 0.8; // M5 thread: each turn backs the screw out this far
    const axle = joint(root, [0, 0, -32], [b.gear]);
    const turning = screws.map((screw, i) => joint(root, [0, 0, -16 * i], [screw]));
    const arm = new THREE.Group();
    arm.add(b.front_plate, b.back_plate, b.spacer, axle, ...turning);
    const hung = joint(root, [0, 0, 42.4], []); // the whole thing swings about the peg
    const low = new THREE.Group();
    low.position.z = -42.4;
    hung.add(low);
    low.add(b.split_ring, b.barrel, arm);

    // Two damped pendulums: the whole on its peg, and the arm on its pin.
    const swing = { a: 0, va: 0, b: 0.75, vb: 0, spin: 7 };
    return ({ at, dt, turned }) => {
      const loose = 1 - part(at, 0, 0.08);
      const kick = clamp(turned * 9, -3, 3);
      swing.va += kick * 0.35;
      swing.vb += kick;
      swing.spin += kick * 6;
      for (let i = 0, h = dt / 4; i < 4; i += 1) {
        swing.va += (-swing.a * 34 - swing.va * 0.9) * h;
        swing.a += swing.va * h;
        swing.vb += (-Math.sin(swing.b) * 52 - swing.vb * 0.55 - (1 - loose) * (swing.vb * 9 + swing.b * 60)) * h;
        swing.b = clamp(swing.b + swing.vb * h, -1.5, 1.5);
      }
      if (at === 0 && dt && Math.abs(swing.vb) < 0.05 && Math.abs(swing.b) < 0.02) swing.vb = 5.4; // a nudge
      swing.spin += (1.1 - swing.spin) * Math.min(1, dt * 0.7);
      hung.rotation.y = swing.a * loose * 0.5;
      arm.rotation.y = -swing.b * loose;
      axle.rotation.y -= swing.spin * dt;

      turning.forEach((screw, i) => {
        const out = part(at, 0.06 + i * 0.07, 0.5 + i * 0.07) * 30;
        screw.position.y = -out;
        screw.rotation.y = (Math.min(out, 12) / PITCH) * Math.PI * 2;
      });
      const open = part(at, 0.5, 0.86);
      b.front_plate.position.y = -13 * open;
      b.back_plate.position.y = 15 * open;
      axle.position.z = -32 - 13 * part(at, 0.62, 0.95);
      const drop = part(at, 0.6, 1);
      arm.position.z = -12 * drop;
      b.barrel.position.z = -3 * drop;
    };
  },
};

const keyFob = {
  verbs: ["Open the case", "Snap it shut"],
  seconds: 3.2,
  view: (t) => ({ at: mixed([0, 0, 8], [6, 0, 22], t), radius: mix(66, 74, t), yaw: mix(-0.62, -0.5, t), pitch: mix(0.72, 0.62, t), low: 0.05 }),
  build({ root, bodies: b }) {
    dress(b.phone, "plastic", "#4a4e55");
    b.phone.userData.material.metalness = 0.55;
    dress(b.camera_plate, "glass", "#4b4f55");
    dress(b.lens_ring, "polished", "#b9bec5");
    for (const name of ["lens_glass", "sensor"]) dress(b[name], "glass", "#0c1118");
    dress(b.flash, "glass");
    dress(b.tray, "print", "#34363a");
    dress(b.lid, "print", "#3a3c41");
    dress(b.puck, "brushed", "#c9ccd0");
    dress(b.fob, "plastic", "#2458d6");
    dress(b.fob_label, "plastic");
    floor(root, -0.2, 600);
    const lid = joint(root, [0, 0, 15.4], [b.lid]);
    const fob = joint(root, [0, 0, 14.3], [b.fob, b.fob_label]);
    return ({ at, clock }) => {
      // The snap: it holds for a moment, then lets go.
      const strain = part(at, 0, 0.14) * 0.5;
      const up = part(at, 0.13, 0.5);
      const over = part(at, 0.3, 0.72);
      const taken = part(at, 0.58, 1);
      lid.position.set(-34 * over, 30 * over, 15.4 + strain + 44 * up);
      lid.rotation.set(-0.85 * over, -0.35 * over - 0.02 * strain, 0);
      fob.position.set(6 * taken, -8 * taken, 14.3 + 30 * taken + Math.sin(clock * 1.7) * 0.8 * taken);
      fob.rotation.set(0.5 * taken, 0, Math.sin(clock * 0.9) * 0.18 * taken);
    };
  },
};

/** A steel weight, really the size of 40 kg, on a C-shaped hook. Its origin is the crosspiece that sits in the slot. */
function weight() {
  const group = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: "#9aa1a9", ...FINISH.brushed });
  const iron = new THREE.MeshStandardMaterial({ color: "#3a4049", metalness: 0.55, roughness: 0.48 });
  const add = (geometry, material, z = 0) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.z = z;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const upright = (geometry) => geometry.rotateX(Math.PI / 2);
  add(new THREE.CapsuleGeometry(6, 64, 8, 24).rotateZ(Math.PI / 2), steel);
  const bend = new THREE.CurvePath();
  const points = [[0, 0], [-40, 16], [-52, 4], [-52, -66], [-38, -84], [-10, -84], [0, -96], [0, -118]].map(([y, z]) => new THREE.Vector3(0, y, z));
  bend.add(new THREE.LineCurve3(points[0], points[1]));
  bend.add(new THREE.QuadraticBezierCurve3(points[1], new THREE.Vector3(0, -52, 20), points[2]));
  bend.add(new THREE.LineCurve3(points[2], points[3]));
  bend.add(new THREE.QuadraticBezierCurve3(points[3], new THREE.Vector3(0, -52, -84), points[4]));
  bend.add(new THREE.LineCurve3(points[4], points[5]));
  bend.add(new THREE.QuadraticBezierCurve3(points[5], new THREE.Vector3(0, 0, -84), points[6]));
  bend.add(new THREE.LineCurve3(points[6], points[7]));
  add(new THREE.TubeGeometry(bend, 160, 6, 20), steel);
  add(upright(new THREE.CylinderGeometry(15, 15, 12, 48)), steel, -118);
  const [r, h, c] = [90, 200, 7]; // 180 mm across and 200 mm tall is 40 kg of steel
  add(upright(new THREE.LatheGeometry([[0, h / 2], [r - c, h / 2], [r - 2, h / 2 - 2], [r, h / 2 - c], [r, c - h / 2], [r - 2, 2 - h / 2], [r - c, -h / 2], [0, -h / 2]].map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 96)), iron, -124 - h / 2);
  const face = Object.assign(document.createElement("canvas"), { width: 512, height: 256 });
  const pen = face.getContext("2d");
  pen.fillStyle = "#fff";
  pen.font = "700 170px Inter, system-ui, sans-serif";
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillText("40 kg", 256, 134);
  const map = new THREE.CanvasTexture(face);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const label = add(upright(new THREE.CylinderGeometry(r + 0.3, r + 0.3, 70, 48, 1, true, -0.78, 1.56)), new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.6 }), -124 - h / 2);
  label.castShadow = false;
  label.rotation.z = -0.6; // toward the camera
  return group;
}

const hangboard = {
  verbs: ["Hang 40 kg", "Take it off"],
  seconds: 5,
  hold: [1.6, 4],
  view: (t) => ({ at: mixed([0, 5, 14], [0, -8, -166], t), radius: mix(112, 226, t), yaw: mix(-0.5, -0.6, t), pitch: mix(0.12, 0.06, t), low: -0.7, shade: 260 }),
  build({ root, bodies: b }) {
    dress(b.hangboard, "print", "#34373c");
    dress(b.bar, "brushed", "#a3a9b0");
    b.bar.scale.x = 4; // runs out of the picture
    for (const name of ["left_grip", "right_grip"]) dress(b[name], "print", "#1f2226");
    const board = joint(root, [0, 0, 0], [b.hangboard]);
    const load = weight();
    root.add(load);
    const FREE = -0.6; // how it hangs empty, and with the pull in line under the bar
    const LOADED = -0.384;
    return ({ at, clock }) => {
      const on = part(at, 0, 0.26);
      const settle = clamp((at - 0.24) / 0.2);
      const taken = part(at, 0.76, 0.88);
      const wobble = Math.exp(-settle * 5) * Math.cos(settle * 15);
      const tilt = at > 0.24 ? mix(FREE * (1 - wobble), LOADED, taken) : 0;
      board.position.z = 74 * (1 - on) + (at === 0 ? Math.sin(clock * 1.6) * 1.5 : 0);
      board.rotation.x = tilt;
      // The weight comes up in front, and its crosspiece goes into the deep slot.
      const up = part(at, 0.36, 0.64);
      const into = part(at, 0.6, 0.76);
      const y = 17 - 62 * (1 - into);
      const z = -43 + 3 * (1 - taken);
      load.visible = up > 0;
      load.position.set(0, y * Math.cos(tilt) - z * Math.sin(tilt), y * Math.sin(tilt) + z * Math.cos(tilt) - 520 * (1 - up));
      load.rotation.set(Math.sin(clock * 2.1) * 0.006 * taken, 0, 0);
    };
  },
};

const floodlight = {
  moves: ["housing", "plate", "screws_0", "screws_1", "screws_2"],
  verbs: ["Put it up", "Take it down"],
  seconds: 5.4,
  hold: [1.6, 4.5],
  view: (t) => ({ at: mixed([0, -120, 20], [0, -50, 22], t), radius: mix(208, 204, t), yaw: mix(-0.98, -0.62, t), pitch: mix(0.2, 0.1, t), low: -0.5, shade: 330 }),
  build({ root, bodies: b }) {
    dress(b.wall, "print", "#a98672");
    dress(b.housing, "print", "#eceae4");
    for (const name of ["old_base", "old_head"]) dress(b[name], "plastic", "#4b4e54");
    dress(b.old_lens, "glass", "#c3d0dc");
    for (const name of ["body", "camera", "lamp_left", "lamp_right", "plate", "pin"]) dress(b[name], "print", "#23262b");
    for (const name of ["camera_face", "camera_lens", "sensor"]) dress(b[name], "glass", "#07090d");
    const screws = [b.screws_0, b.screws_1, b.screws_2];
    screws.forEach((screw) => dress(screw, "brushed", "#c4c9cf"));

    const halo = Object.assign(document.createElement("canvas"), { width: 128, height: 128 });
    const pen = halo.getContext("2d");
    const fade = pen.createRadialGradient(64, 64, 0, 64, 64, 64);
    [[0, 1], [0.12, 0.6], [0.3, 0.2], [0.6, 0.05], [1, 0]].forEach(([to, a]) => fade.addColorStop(to, `rgba(255,238,205,${a})`));
    pen.fillStyle = fade;
    pen.fillRect(0, 0, 128, 128);
    const haloMap = new THREE.CanvasTexture(halo);

    const lamps = [-1, 1].map((side) => {
      const name = side < 0 ? "left" : "right";
      dress(b[`lens_${name}`], "glass", "#dfe5ea");
      b[`lens_${name}`].userData.own = b[`led_${name}`].userData.own = true;
      const lens = b[`lens_${name}`].userData.material;
      lens.emissive.set("#fff0d2");
      const led = b[`led_${name}`].userData.material;
      led.color.set("#fff3c4");
      led.emissive.set("#fff0d2");
      const way = new THREE.Vector3(0.4 * side, -0.85, -0.34).normalize();
      const from = new THREE.Vector3(67.5 * side, -110.6, 68.2);
      // The beam: brightest along its middle and at the lamp, fading out along its length.
      const long = 420;
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(24, 150, long, 64, 1, true).translate(0, -long / 2, 0),
        new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
          uniforms: { light: { value: 0 } },
          vertexShader: "varying float along; varying vec3 n; varying vec3 eye; void main() { along = uv.y; n = normalMatrix * normal; vec4 p = modelViewMatrix * vec4(position, 1.0); eye = -p.xyz; gl_Position = projectionMatrix * p; }",
          fragmentShader: "uniform float light; varying float along; varying vec3 n; varying vec3 eye; void main() { float edge = abs(dot(normalize(n), normalize(eye))); float a = light * 0.34 * along * along * smoothstep(0.0, 0.9, edge); gl_FragColor = vec4(vec3(1.0, 0.93, 0.78) * a, a); }",
        }),
      );
      beam.position.copy(from);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), way);
      beam.castShadow = beam.receiveShadow = false;
      const glare = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloMap, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      glare.position.copy(from).addScaledVector(way, 40);
      glare.scale.setScalar(250);
      return { lens, led, beam, glare };
    });
    const light = new THREE.Group();
    light.add(b.body, b.camera, b.camera_face, b.camera_lens, b.sensor, b.pin, b.lamp_left, b.lamp_right, b.lens_left, b.lens_right, b.led_left, b.led_right);
    lamps.forEach(({ beam, glare }) => light.add(beam, glare));
    root.add(light);
    return ({ at, night, glow }) => {
      b.housing.position.y = -95 * (1 - part(at, 0, 0.2));
      b.plate.position.y = -165 * (1 - part(at, 0.05, 0.3));
      screws.forEach((screw, i) => {
        const out = 185 * (1 - part(at, 0.12 + i * 0.03, 0.38 + i * 0.03));
        screw.position.y = -out;
      });
      light.position.y = -215 * (1 - part(at, 0.24, 0.58));
      const dark = part(at, 0.62, 0.8);
      night(dark);
      // It flickers once, then comes on.
      const on = at < 0.82 ? 0 : at < 0.85 ? 0.7 : at < 0.875 ? 0.08 : mix(0.4, 1, part(at, 0.875, 0.96));
      glow.position.set(0, 62, 146); // both lamps' light on the wall and the housing (y up here)
      glow.intensity = on * 5200;
      for (const { lens, led, beam, glare } of lamps) {
        lens.emissiveIntensity = on * 3.2;
        led.emissiveIntensity = on * 6;
        beam.visible = on > 0;
        beam.material.uniforms.light.value = on;
        glare.visible = on > 0;
        glare.material.opacity = on * 0.42;
      }
      return true; // nothing here moves by itself
    };
  },
};

const bench = {
  verbs: ["Build it", "Take it apart"],
  seconds: 6,
  hold: [2, 6],
  view: (t) => {
    const close = part(t, 0.72, 1); // not before the last pieces have come down from the top of the picture
    return { at: mixed([0, -14, 176], [0, 0, 92], close), radius: mix(282, 186, close), yaw: mix(-0.62, 0.5, t), pitch: mix(0.3, 0.52, t), low: 0.02, shade: 340 };
  },
  build({ root, bodies: b }) {
    for (const name of ["front_leg", "back_leg", "front_truss", "back_truss", "beam_left", "beam_mid", "beam_right", "front_rail", "back_rail", "low_rail"]) dress(b[name], "print", "#2b2d31");
    dress(b.supply_case, "black", "#43474d");
    dress(b.supply_black, "plastic", "#1b1d20");
    dress(b.board_pcb, "plastic", "#17231f");
    dress(b.board_black, "plastic", "#25282c");
    dress(b.board_blue, "plastic", "#2f6fb4");
    dress(b.board_white, "plastic");
    for (const name of ["board_metal", "supply_wire", "cpu_lid", "cpu_clamp"]) dress(b[name], "brushed", "#c9ced3");
    for (const name of ["board_gold", "stick_a_contacts", "stick_b_contacts"]) dress(b[name], "brushed", "#d8b257");
    dress(b.cpu, "plastic", "#2f7a48");
    dress(b.heatsink, "brushed", "#d6dadd");
    dress(b.fan_housing, "plastic", "#212429");
    dress(b.fan_blades, "plastic", "#2c3036");
    dress(b.fan_badge, "plastic", "#1f74d0");
    for (const name of ["stick_a_board", "stick_b_board"]) dress(b[name], "plastic", "#1f6b43");
    for (const name of ["stick_a_chips", "stick_b_chips"]) dress(b[name], "plastic", "#1b1d20");
    floor(root, -0.3, 1400);

    // Each piece: its bodies, where it waits, and when it goes in.
    const pieces = [
      [["beam_left"], [0, 0, 34], 0.02], [["beam_mid"], [0, 0, 34], 0.05], [["beam_right"], [0, 0, 34], 0.08],
      [["back_rail"], [0, 0, 62], 0.12], [["front_rail"], [0, 0, 62], 0.15], [["low_rail"], [0, 120, 0], 0.18],
      [["supply_case", "supply_black", "supply_wire"], [0, -172, 0], 0.22],
      [["board_pcb", "board_black", "board_blue", "board_metal", "board_gold", "board_white"], [0, 0, 104], 0.34],
      [["cpu", "cpu_lid"], [0, 0, 142], 0.45], [["cpu_clamp"], [0, 0, 158], 0.51],
      [["heatsink"], [0, 0, 180], 0.57], [["fan_housing"], [0, 0, 214], 0.63],
      [["stick_a_board", "stick_a_chips", "stick_a_contacts"], [0, 0, 178], 0.68], [["stick_b_board", "stick_b_chips", "stick_b_contacts"], [0, 0, 178], 0.72],
    ].map(([names, away, when]) => {
      const group = new THREE.Group();
      group.add(...names.map((name) => b[name]));
      root.add(group);
      return { group, away: new THREE.Vector3(...away), when };
    });
    const fan = joint(root, [-10, 40, 171], [b.fan_blades, b.fan_badge]);
    pieces[11].group.add(fan);
    let speed = 0;
    return ({ at, dt }) => {
      for (const { group, away, when } of pieces) group.position.copy(away).multiplyScalar(1 - part(at, when, when + 0.2));
      const power = at > 0.95 ? 1 : 0;
      speed += (power * 17 - speed) * (1 - Math.exp(-dt * (power ? 1.1 : 3)));
      fan.rotation.z += speed * dt;
      return speed < 0.01;
    };
  },
};

/** Words lying on top of something. */
function label(text, x, y, z, wide) {
  const face = Object.assign(document.createElement("canvas"), { width: 256, height: 96 });
  const pen = face.getContext("2d");
  pen.fillStyle = "#fff";
  pen.font = "700 84px Inter, system-ui, sans-serif";
  pen.textAlign = "center";
  pen.textBaseline = "middle";
  pen.fillText(text, 128, 52);
  const map = new THREE.CanvasTexture(face);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const words = new THREE.Mesh(new THREE.PlaneGeometry(wide, wide * 0.375), new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.6 }));
  words.position.set(x, y, z);
  return words;
}

/**
 * The battery pack, in the pack's axes: x toward the van's tail, z = 0 under the tray. One module goes together, joins
 * ten more in the tray, the busbars link all eleven in series, and the van comes down over the pack.
 */
const battery = {
  verbs: ["Build the pack", "Take it apart"],
  seconds: 17,
  hold: [2.4, 7],
  tour: [0, 0.18, 0.66, 1], // moments to draw ahead of time, so that nothing is new to the graphics card later
  view: (_, at) => {
    const stops = [ // when, looking at, how much fits, and from where
      [0, [-295, 0, 322], 442, -0.62, 0.24], [0.2, [-295, 0, 100], 330, -0.4, 0.42], [0.24, [-295, 0, 130], 350, -0.4, 0.42],
      [0.38, [0, 0, 40], 1190, -0.5, 0.72], [0.52, [0, 0, 60], 1120, -0.3, 0.86], [0.69, [0, 0, 60], 1090, 0.12, 0.8],
      [0.8, [0, 0, 1200], 2500, -0.62, 0.15], [1, [-60, 0, 960], 2120, -0.86, 0.15],
    ];
    const i = Math.max(1, stops.findIndex(([when]) => at <= when));
    const [a, b] = [stops[i - 1], stops[i]];
    const t = part(at, a[0], b[0]);
    const radius = a[2] * (b[2] / a[2]) ** t;
    return { at: mixed(a[1], b[1], t), radius, yaw: mix(a[3], b[3], t), pitch: mix(a[4], b[4], t), low: 0.03, shade: radius * mix(1.5, 2.1, part(at, 0.69, 0.78)) };
  },
  build({ root, bodies: b }) {
    const lot = (names) => {
      const group = new THREE.Group();
      group.add(...names.map((name) => b[name]));
      return group;
    };
    const COVER = "#4a74bd";
    const metal = (name) => dress(b[name], "cast", "#dfe3e7");
    dress(b.base, "cast", "#b9c0c8");
    for (const name of ["spacer_low", "spacer_top"]) dress(b[name], "plastic", "#e9ebee");
    dress(b.cells, "cast", "#aab4c0");
    dress(b.hero_wall, "plastic", "#1d2024");
    dress(b.hero_cover, "plastic", COVER);
    for (const name of ["hero_bars", "hero_bolts", "bdu_posts", "bosses"]) metal(name);
    for (const name of ["bdu", "bms"]) dress(b[name], "plastic", "#2b3037");
    dress(b.harness, "plastic", "#e3b51e");
    dress(b.coolant, "plastic", "#2f8fdc");
    dress(b.plates, "cast", "#c3cad1");
    dress(b.tray, "cast", "#8d98a5");
    dress(b.rim, "cast", "#cdd3d9");
    dress(b.mounts, "black", "#59626d");
    dress(b.cross, "cast", "#6b7683");

    const pack = new THREE.Group();
    root.add(pack);
    // The module's layers, and how far apart they start.
    const hero = new THREE.Group();
    const layers = [[["base"], 0], [["spacer_low"], 45], [["cells"], 95], [["hero_wall"], 215], [["spacer_top"], 330], [["hero_bars"], 385], [["hero_cover"], 450], [["hero_bolts"], 520]].map(([names, apart]) => ({ group: lot(names), apart }));
    hero.add(...layers.map(({ group }) => group));
    const inside = [layers[1], layers[2], layers[4], layers[5]];
    // Out of sight once the cover is on, but for the terminals, which stand in for the busbars' ends from there.
    pack.add(hero);
    const tray = lot(["tray", "rim", "mounts", "bosses", "cross", "plates", "coolant"]);
    pack.add(tray);
    const others = Object.keys(b).filter((name) => /^m\d\d_case$/.test(name)).map((name) => {
      const id = name.slice(0, 3);
      dress(b[name], "plastic", "#1d2024");
      dress(b[`${id}_cover`], "plastic", COVER);
      metal(`${id}_metal`);
      const group = lot([name, `${id}_cover`, `${id}_metal`]);
      pack.add(group);
      return { group, when: 0.33 + 0.026 * (+id[1] * 1.1 + +id[2] * 0.75) };
    });
    const boxes = [["bdu", "bdu_posts"], ["bms"]].map((names) => lot(names));
    boxes[0].add(label("BDU", 900, 436, 117.6, 250));
    boxes[1].add(label("BMS", 860, -434, 83.6, 220));
    const harness = lot(["harness"]);
    pack.add(...boxes, harness);
    // The busbars, in the order the current takes through the string.
    const links = Object.keys(b).filter((name) => name.startsWith("hv_")).sort().map((name) => {
      const look = b[name].userData.material;
      dress(b[name], "plastic", "#ff5a1f");
      look.emissive.set("#ff6a2a");
      b[name].userData.own = true;
      pack.add(b[name]);
      return { body: b[name], look };
    });

    const van = new THREE.Group();
    const looks = { trim: ["plastic", "#17191c"], chrome: ["polished", "#d5d8dc"], tyre: ["print", "#141619"], rim: ["cast", "#b4b9bf"], red: ["glass", "#a3100d"], lens: ["glass", "#e9eff3"], lamp: ["polished", "#d5d8dc"], white: ["plastic", "#dcdfe1"] };
    for (const [name, look] of Object.entries(looks)) dress(b[`van_${name}`], ...look);
    const shell = lot(Object.keys(looks).map((name) => `van_${name}`));
    dress(b.van_body, "plastic", "#f1f2f2");
    dress(b.van_glass, "glass", "#0d1318");
    for (const name of ["van_body", "van_glass"]) {
      b[name].userData.own = true;
      b[name].userData.material.transparent = true;
      b[name].userData.material.shadowSide = THREE.DoubleSide;
    }
    const [paint, clear] = [new THREE.Color("#f1f2f2"), new THREE.Color("#5f93d6")];
    van.add(shell, b.van_body, b.van_glass);
    root.add(van);
    floor(root, -0.5, 30000);

    return ({ at, clock }) => {
      layers.forEach(({ group, apart }, i) => { group.position.z = apart * (1 - part(at, 0.012 * i, 0.09 + 0.013 * i)); });
      const shut = at > 0.2;
      for (const { group } of inside) group.visible = !shut || group === layers[5].group;
      // It lifts to let the tray in under it, and comes down into its place.
      hero.position.z = 330 * (part(at, 0.2, 0.26) - part(at, 0.33, 0.39));
      const slid = part(at, 0.22, 0.34);
      tray.visible = at > 0.22;
      tray.position.x = 4200 * (1 - slid);
      for (const { group, when } of others) {
        const down = part(at, when, when + 0.075);
        group.visible = at > when;
        group.position.z = 1000 * (1 - down);
      }
      boxes.forEach((group, i) => {
        const when = 0.47 + i * 0.02;
        group.visible = at > when;
        group.position.z = 700 * (1 - part(at, when, when + 0.06));
      });
      harness.visible = at > 0.52;
      harness.position.z = 420 * (1 - part(at, 0.52, 0.57));
      links.forEach(({ body, look }, i) => {
        const when = 0.535 + i * 0.0085;
        body.visible = at > when;
        body.position.z = 260 * (1 - part(at, when, when + 0.035));
        // Once the string is whole, the current runs round it.
        const beat = (clock * 0.5 - i / links.length) % 1;
        look.emissiveIntensity = part(at, 0.67, 0.7) * (0.25 + 1.5 * Math.exp(-((beat + 1) % 1) * 6));
      });
      van.visible = at > 0.72;
      const met = part(at, 0.84, 0.93);
      van.position.z = 3000 * (1 - part(at, 0.72, 0.84)) + 520 * (1 - met);
      pack.position.z = 205 * part(at, 0.81, 0.92);
      const seen = 1 - part(at, 0.92, 1);
      b.van_body.userData.material.opacity = mix(0.3, 1, seen); // clear at the end, to show the pack in its place
      b.van_body.userData.material.color.lerpColors(clear, paint, seen);
      b.van_glass.userData.material.opacity = mix(0.35, 1, seen);
      return at < 0.67;
    };
  },
};

export const scenes = { "battery-pack": battery, keychain, "key-fob": keyFob, hangboard, "floodlight-mount": floodlight, "pc-test-bench": bench };
