/* MILE ZERO director: builds the set once, then poses everything as a pure function of time.
   frame(t) never depends on the previous frame, so any frame can be rendered (or re-rendered) alone. */
(function () {
  const T = THREE;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, k) => a + (b - a) * k;
  const smooth = (k) => { k = clamp(k); return k * k * (3 - 2 * k); };
  const easeOut = (k) => 1 - Math.pow(1 - clamp(k), 3);
  const v3 = (x, y, z) => new T.Vector3(x, y, z);
  const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

  const MACHINE_POS = v3(0, 0, -5.5);
  const STAND = v3(0.18, 0, -4.15);           // where customers stand
  const SLOTS = {};                            // "B3" -> local position on the shelf
  "ABCD".split("").forEach((r, ri) => [0, 1, 2, 3].forEach((c) => {
    SLOTS[r + c] = v3(-0.47 + c * 0.18, 1.85 - ri * 0.3, 0.34);
  }));

  let TL, renderer, scene, camera, M = {}, C = {}, world = {};

  function mat(color, opts = {}) {
    return new T.MeshStandardMaterial(Object.assign({ color, roughness: 0.8, metalness: 0.05, flatShading: true }, opts));
  }
  function box(w, h, d, m) { return new T.Mesh(new T.BoxGeometry(w, h, d), m); }
  function canvasTex(w, h) {
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const tex = new T.CanvasTexture(c); tex.magFilter = T.NearestFilter;
    return { c, g: c.getContext("2d"), tex };
  }

  // ------------------------------------------------------------------ world
  function buildWorld() {
    const sky = canvasTex(4, 256);
    const gr = sky.g.createLinearGradient(0, 0, 0, 256);
    gr.addColorStop(0, "#04050d"); gr.addColorStop(0.55, "#0d1030"); gr.addColorStop(0.8, "#2a1d48"); gr.addColorStop(1, "#4a2c4f");
    sky.g.fillStyle = gr; sky.g.fillRect(0, 0, 4, 256); sky.tex.magFilter = T.LinearFilter;
    scene.background = sky.tex;
    scene.fog = new T.FogExp2(0x120f2a, 0.028);

    const starGeo = new T.BufferGeometry(); const sp = [];
    for (let i = 0; i < 700; i++) {
      const a = hash(i) * Math.PI * 2, e = 0.08 + hash(i + 99) * 1.35, r = 160;
      sp.push(r * Math.cos(e) * Math.cos(a), r * Math.sin(e), r * Math.cos(e) * Math.sin(a));
    }
    starGeo.setAttribute("position", new T.Float32BufferAttribute(sp, 3));
    world.stars = new T.Points(starGeo, new T.PointsMaterial({ color: 0xf2ead2, size: 1.6, sizeAttenuation: false, fog: false, transparent: true }));
    scene.add(world.stars);

    const moon = new T.Mesh(new T.SphereGeometry(5, 16, 12), new T.MeshBasicMaterial({ color: 0xf3ead2, fog: false }));
    moon.position.set(-70, 48, -140); scene.add(moon);
    const halo = canvasTex(128, 128);
    const hg = halo.g.createRadialGradient(64, 64, 8, 64, 64, 64);
    hg.addColorStop(0, "rgba(243,234,210,0.55)"); hg.addColorStop(1, "rgba(243,234,210,0)");
    halo.g.fillStyle = hg; halo.g.fillRect(0, 0, 128, 128); halo.tex.magFilter = T.LinearFilter;
    const hs = new T.Sprite(new T.SpriteMaterial({ map: halo.tex, fog: false, depthWrite: false, transparent: true }));
    hs.position.copy(moon.position); hs.scale.set(46, 46, 1); scene.add(hs);

    const ground = new T.PlaneGeometry(420, 420, 70, 70);
    const gp = ground.attributes.position;
    for (let i = 0; i < gp.count; i++) {
      const x = gp.getX(i), y = gp.getY(i), dz = Math.abs(y);
      const lift = dz > 12 ? Math.pow((dz - 12) / 40, 1.6) * 9 * (0.5 + hash(i)) : 0;
      gp.setZ(i, lift + hash(i * 3.1) * 0.12);
    }
    ground.computeVertexNormals();
    const g = new T.Mesh(ground, mat(0x18252a)); g.rotation.x = -Math.PI / 2; scene.add(g);

    const road = box(420, 0.02, 7.2, mat(0x1b1b22, { roughness: 0.95 })); road.position.y = 0.01; scene.add(road);
    for (let x = -200; x < 200; x += 7) {
      const dash = box(3, 0.025, 0.14, new T.MeshBasicMaterial({ color: 0xb8913a })); dash.position.set(x, 0.02, 0); scene.add(dash);
    }
    [-3.5, 3.5].forEach((z) => { const e = box(420, 0.025, 0.1, new T.MeshBasicMaterial({ color: 0x55555e })); e.position.set(0, 0.02, z); scene.add(e); });

    const pad = box(4.2, 0.12, 3.2, mat(0x3c3c46)); pad.position.set(0, 0.06, -5.2); scene.add(pad);
    for (let i = 0; i < 14; i++) {  // distant mountains
      const a = -Math.PI * 0.95 + (i / 13) * Math.PI * 0.9, r = 75 + hash(i) * 45;
      const m = new T.Mesh(new T.ConeGeometry(14 + hash(i + 3) * 16, 16 + hash(i + 7) * 22, 5 + (i % 3)), mat(0x141a36));
      m.position.set(Math.cos(a) * r, 6, Math.sin(a) * r); m.rotation.y = hash(i) * 3; scene.add(m);
    }

    // a dead streetlight and the MILE 0 sign: the set's silhouette
    const pole = new T.Group();
    const p1 = box(0.16, 7, 0.16, mat(0x2b2b33)); p1.position.y = 3.5; pole.add(p1);
    const arm = box(1.6, 0.12, 0.12, mat(0x2b2b33)); arm.position.set(0.7, 6.9, 0); pole.add(arm);
    world.lampBulb = box(0.5, 0.1, 0.3, new T.MeshBasicMaterial({ color: 0x302a20 })); world.lampBulb.position.set(1.35, 6.82, 0); pole.add(world.lampBulb);
    world.lampLight = new T.SpotLight(0xffc27a, 0, 14, 0.7, 0.6, 1.5); world.lampLight.position.set(1.35, 6.7, 0);
    world.lampLight.target.position.set(1.35, 0, 0); pole.add(world.lampLight); pole.add(world.lampLight.target);
    pole.position.set(-2.6, 0, -6.2); scene.add(pole);

    const sign = canvasTex(256, 128);
    sign.g.fillStyle = "#1f5b3a"; sign.g.fillRect(0, 0, 256, 128);
    sign.g.strokeStyle = "#e8e4d6"; sign.g.lineWidth = 6; sign.g.strokeRect(8, 8, 240, 112);
    sign.g.fillStyle = "#e8e4d6"; sign.g.font = "bold 64px Arial, sans-serif"; sign.g.textAlign = "center"; sign.g.fillText("MILE 0", 128, 86);
    const s = new T.Mesh(new T.PlaneGeometry(1.6, 0.8), new T.MeshStandardMaterial({ map: sign.tex, roughness: 0.6 }));
    s.position.set(3.4, 2.1, -4.2); s.rotation.y = -0.35; scene.add(s);
    const sp1 = box(0.08, 2.1, 0.08, mat(0x6b6b74)); sp1.position.set(3.4, 1.05, -4.22); scene.add(sp1);

    scene.add(new T.AmbientLight(0x30365a, 0.55));
    world.moonLight = new T.DirectionalLight(0x8fa3d6, 0.45); world.moonLight.position.set(-30, 40, 20); scene.add(world.moonLight);
    world.hemi = new T.HemisphereLight(0x2a3060, 0x0c0a12, 0.35); scene.add(world.hemi);

    const dust = new T.BufferGeometry(); const dp = [];
    for (let i = 0; i < 160; i++) dp.push((hash(i) - 0.5) * 6, hash(i + 5) * 3, -5 + (hash(i + 9) - 0.5) * 5);
    dust.setAttribute("position", new T.Float32BufferAttribute(dp, 3));
    world.dust = new T.Points(dust, new T.PointsMaterial({ color: 0xbfefff, size: 0.025, transparent: true, opacity: 0.7 }));
    scene.add(world.dust); world.dustBase = dp.slice();
  }

  // ------------------------------------------------------------------ the machine
  function buildMachine() {
    const g = new T.Group(); g.position.copy(MACHINE_POS);
    const red = mat(0x8b1e2d, { roughness: 0.62, metalness: 0.15 });
    // the body is built around an open display compartment (x -0.56..0.18, y 0.57..2.05, z 0.25..0.45)
    [[1.2, 2.2, 0.7, 0, 1.1, -0.1], [0.04, 2.2, 0.2, -0.58, 1.1, 0.35], [0.42, 2.2, 0.2, 0.39, 1.1, 0.35],
     [0.74, 0.15, 0.2, -0.19, 2.125, 0.35], [0.74, 0.57, 0.2, -0.19, 0.285, 0.35]].forEach(([w, h, d, x, y, z]) => {
      const b = box(w, h, d, red); b.position.set(x, y, z); g.add(b);
    });
    const plinth = box(1.26, 0.12, 0.96, mat(0x1d1d22)); plinth.position.y = 0.06; g.add(plinth);

    M.backMat = new T.MeshStandardMaterial({ color: 0x000000, emissive: 0xcfefff, emissiveIntensity: 0.85 });
    const back = new T.Mesh(new T.PlaneGeometry(0.74, 1.48), M.backMat); back.position.set(-0.19, 1.31, 0.255); g.add(back);
    const shelfMat = mat(0x9aa3b0, { metalness: 0.6, roughness: 0.4 });
    for (let r = 0; r < 4; r++) { const sh = box(0.72, 0.015, 0.14, shelfMat); sh.position.set(-0.2, 1.77 - r * 0.3, 0.37); g.add(sh); }

    const colors = [0xf2b134, 0x4fc1b6, 0xef6f6c, 0x7a9cf0, 0xf2e6c9, 0x9b6bd6, 0x7ad15a, 0xf08a3c];
    M.products = {};
    Object.entries(SLOTS).forEach(([k, p], i) => {
      if (k === "A0") return;
      const isCan = hash(i + 2) > 0.5;
      const m = isCan ? new T.Mesh(new T.CylinderGeometry(0.045, 0.045, 0.13, 8), mat(colors[i % colors.length], { roughness: 0.5 }))
        : box(0.1, 0.12, 0.08, mat(colors[(i * 3) % colors.length], { roughness: 0.6 }));
      m.position.copy(p); g.add(m); M.products[k] = m;
    });
    M.a0 = new T.Mesh(new T.IcosahedronGeometry(0.06, 1), new T.MeshStandardMaterial({ color: 0x220018, emissive: 0xff3df0, emissiveIntensity: 1.2, flatShading: true }));
    M.a0.position.copy(SLOTS.A0); g.add(M.a0);
    M.a0Light = new T.PointLight(0xff3df0, 0.3, 1.1, 2); M.a0Light.position.copy(SLOTS.A0).add(v3(0, 0, 0.15)); g.add(M.a0Light);

    // coin vault on the floor of the display: only visible once the door opens
    M.coins = new T.Group(); g.add(M.coins);
    const coinTex = coinFaceTexture("#d8b24a");
    const coinMat = [new T.MeshStandardMaterial({ color: 0xd8b24a, metalness: 0.9, roughness: 0.3 }),
      new T.MeshStandardMaterial({ map: coinTex, metalness: 0.7, roughness: 0.35 }), new T.MeshStandardMaterial({ map: coinTex, metalness: 0.7, roughness: 0.35 })];
    const n = TL.coins || 0;
    for (let i = 0; i < n; i++) {
      const c = new T.Mesh(new T.CylinderGeometry(0.035, 0.035, 0.01, 16), coinMat);
      const col = i % 6, row = Math.floor(i / 6);
      c.position.set(-0.5 + col * 0.12, 0.66 + row * 0.085, 0.34); c.rotation.x = Math.PI / 2; M.coins.add(c);
    }
    M.coins.visible = false;

    // the door (glass + frame) hinges on its left edge
    M.door = new T.Group(); M.door.position.set(-0.56, 1.3, 0.45); g.add(M.door);
    const glass = new T.Mesh(new T.PlaneGeometry(0.74, 1.5), new T.MeshStandardMaterial({ color: 0xaaddff, transparent: true, opacity: 0.12, roughness: 0.05, metalness: 0.6 }));
    glass.position.set(0.36, 0, 0.005); M.door.add(glass);
    const fr = mat(0x5a141f, { roughness: 0.4, metalness: 0.4 });
    [[0.36, 0.77, 0.78, 0.05], [0.36, -0.77, 0.78, 0.05], [0.0, 0, 0.05, 1.58], [0.74, 0, 0.05, 1.58]].forEach(([x, y, w, h]) => {
      const b = box(w, h, 0.04, fr); b.position.set(x, y, 0.01); M.door.add(b);
    });

    M.screen = canvasTex(160, 120);
    const scr = new T.Mesh(new T.PlaneGeometry(0.3, 0.225), new T.MeshBasicMaterial({ map: M.screen.tex, toneMapped: false }));
    scr.position.set(0.38, 1.56, 0.452); g.add(scr);
    const bezel = box(0.36, 0.28, 0.01, mat(0x141418)); bezel.position.set(0.38, 1.56, 0.44); g.add(bezel);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) {
      const k = box(0.06, 0.045, 0.03, new T.MeshStandardMaterial({ color: 0x23232a, emissive: 0xffb347, emissiveIntensity: 0.08 }));
      k.position.set(0.31 + c * 0.07, 1.3 - r * 0.06, 0.46); g.add(k);
    }
    const slot = box(0.07, 0.13, 0.03, mat(0xb8c0d0, { metalness: 0.9, roughness: 0.25 })); slot.position.set(0.38, 0.92, 0.46); g.add(slot);
    const slotHole = box(0.012, 0.09, 0.035, new T.MeshBasicMaterial({ color: 0x000000 })); slotHole.position.set(0.38, 0.92, 0.462); g.add(slotHole);
    const tray = box(0.6, 0.2, 0.02, new T.MeshBasicMaterial({ color: 0x050507 })); tray.position.set(-0.2, 0.36, 0.452); g.add(tray);
    M.flap = box(0.58, 0.18, 0.012, mat(0x5a5f6e, { metalness: 0.8, roughness: 0.35 })); M.flap.position.set(-0.2, 0.36, 0.466); g.add(M.flap);

    M.sign = canvasTex(256, 64);
    const sg = new T.Mesh(new T.PlaneGeometry(1.2, 0.3), new T.MeshBasicMaterial({ map: M.sign.tex, toneMapped: false }));
    sg.position.set(0, 2.36, 0.46); g.add(sg);
    const sgb = box(1.24, 0.34, 0.1, mat(0x141418)); sgb.position.set(0, 2.36, 0.4); g.add(sgb);

    M.light = new T.PointLight(0xa8ecff, 2.2, 9, 1.6); M.light.position.set(-0.2, 1.3, 1.9); g.add(M.light);
    // the screen's glow: lights customers' faces from the machine's side
    M.faceLight = new T.PointLight(0xffd7a8, 0.9, 2.6, 2); M.faceLight.position.set(0.25, 1.55, 0.75); g.add(M.faceLight);
    const pool = canvasTex(128, 128);
    const pg = pool.g.createRadialGradient(64, 64, 4, 64, 64, 64);
    pg.addColorStop(0, "rgba(150,230,255,0.45)"); pg.addColorStop(1, "rgba(150,230,255,0)");
    pool.g.fillStyle = pg; pool.g.fillRect(0, 0, 128, 128); pool.tex.magFilter = T.LinearFilter;
    M.pool = new T.Mesh(new T.PlaneGeometry(5, 4), new T.MeshBasicMaterial({ map: pool.tex, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    M.pool.rotation.x = -Math.PI / 2; M.pool.position.set(0, 0.13, 1.4); g.add(M.pool);
    scene.add(g); M.group = g;
  }

  function coinFaceTexture(gold) {
    const t = canvasTex(64, 64);
    t.g.fillStyle = gold; t.g.fillRect(0, 0, 64, 64);
    t.g.strokeStyle = "#8a6a1e"; t.g.lineWidth = 4; t.g.beginPath(); t.g.arc(32, 32, 28, 0, Math.PI * 2); t.g.stroke();
    t.g.fillStyle = "#8a6a1e"; t.g.beginPath(); t.g.arc(32, 26, 9, 0, Math.PI * 2); t.g.fill();
    t.g.fillRect(19, 38, 26, 12);
    t.tex.magFilter = T.LinearFilter; return t.tex;
  }

  function drawScreen(state, level, t) {
    const { g, tex } = M.screen; const W = 160, H = 120;
    g.fillStyle = "#140900"; g.fillRect(0, 0, W, H);
    const amber = state === "glitch" && Math.floor(t * 20) % 2 ? "#ff3df0" : "#ffb347";
    g.fillStyle = amber;
    const blink = (Math.floor(t * 30) % 130) < 4 && state !== "talk-off";
    const ex = [50, 110], ey = 46;
    ex.forEach((x) => {
      if (blink) g.fillRect(x - 13, ey, 26, 4);
      else if (state === "smile") { g.fillRect(x - 13, ey + 2, 8, 6); g.fillRect(x - 6, ey - 5, 12, 6); g.fillRect(x + 5, ey + 2, 8, 6); }
      else if (state === "suspicious") g.fillRect(x - 13, ey - 2, 26, 9);
      else if (state === "glitch") g.fillRect(x - 13 + (hash(Math.floor(t * 25) + x) - 0.5) * 16, ey - 14, 26, 28);
      else g.fillRect(x - 11, ey - 14, 22, 28);
    });
    const bars = 9;
    for (let i = 0; i < bars; i++) {
      const h = level > 0.02 ? 3 + level * 22 * (0.45 + 0.55 * hash(i * 7 + Math.floor(t * 18))) : 3;
      g.fillRect(36 + i * 10, 96 - h / 2, 6, h);
    }
    g.fillStyle = "rgba(0,0,0,0.28)";
    for (let y = 0; y < H; y += 3) g.fillRect(0, y, W, 1);
    tex.needsUpdate = true;
  }

  function drawSign(n, flash) {
    const { g, tex } = M.sign;
    g.fillStyle = "#0b0705"; g.fillRect(0, 0, 256, 64);
    g.fillStyle = flash ? "#fff3d6" : "#ffb347";
    g.font = "bold 13px 'Courier New', monospace"; g.textAlign = "left"; g.fillText("MILE ZERO VENDING", 10, 18);
    g.font = "bold 16px 'Courier New', monospace"; g.fillText("CUSTOMER", 10, 50);
    g.font = "bold 44px 'Courier New', monospace"; g.textAlign = "right";
    g.fillText(String(n).padStart(3, "0"), 246, 52);
    tex.needsUpdate = true;
  }

  // ------------------------------------------------------------------ people and vehicles
  function buildPerson(look) {
    const p = new T.Group();
    const outfit = mat(look.outfit || "#5aa6a0"), pants = mat(look.pants || "#2b2f3a"), skin = mat(look.skin || "#c68642"),
      hair = mat(look.hair || "#1d1310"), black = new T.MeshBasicMaterial({ color: 0x0a0a0a });
    const h = look.height || 1;
    const legs = [-0.09, 0.09].map((x) => {
      const pivot = new T.Group(); pivot.position.set(x, 0.8, 0);
      const l = box(0.12, 0.78, 0.14, pants); l.position.y = -0.39; pivot.add(l);
      const shoe = box(0.13, 0.07, 0.22, mat(0x15151a)); shoe.position.set(0, -0.77, 0.04); pivot.add(shoe);
      p.add(pivot); return pivot;
    });
    const torso = new T.Mesh(new T.CylinderGeometry(0.2, 0.25, 0.62, 7), outfit); torso.position.y = 1.12; p.add(torso);
    const arms = [-0.29, 0.29].map((x) => {
      const pivot = new T.Group(); pivot.position.set(x, 1.38, 0);
      const a = box(0.09, 0.56, 0.1, outfit); a.position.y = -0.28; pivot.add(a);
      const hand = box(0.08, 0.08, 0.08, skin); hand.position.y = -0.6; pivot.add(hand);
      p.add(pivot); return pivot;
    });
    const head = new T.Group(); head.position.y = 1.64; p.add(head);
    head.add(new T.Mesh(new T.IcosahedronGeometry(0.165, 1), skin));
    const hairCap = new T.Mesh(new T.SphereGeometry(0.175, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2.1), hair); hairCap.position.y = 0.02; hairCap.rotation.x = -0.25; head.add(hairCap);
    if (look.hair_style === "long") { const back = box(0.3, 0.32, 0.08, hair); back.position.set(0, -0.12, -0.13); head.add(back); }
    if (look.hat === "cap" || look.hat === "trucker") {
      const capM = mat(look.hat_color || "#c0392b");
      const crown = new T.Mesh(new T.CylinderGeometry(0.16, 0.18, 0.12, 8), capM); crown.position.y = 0.13; head.add(crown);
      const brim = box(0.22, 0.02, 0.16, capM); brim.position.set(0, 0.08, 0.2); head.add(brim);
    } else if (look.hat === "beanie") {
      const b = new T.Mesh(new T.SphereGeometry(0.18, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(look.hat_color || "#e1b12c")); b.position.y = 0.04; head.add(b);
    } else if (look.hat === "hood") {
      const b = new T.Mesh(new T.SphereGeometry(0.2, 8, 6, 0, Math.PI * 2, 0, Math.PI / 1.7), outfit); b.position.set(0, 0.0, -0.02); b.rotation.x = -0.4; head.add(b);
    }
    [-0.06, 0.06].forEach((x) => { const e = box(0.03, 0.035, 0.02, black); e.position.set(x, 0.02, 0.155); head.add(e); });
    const mouth = box(0.06, 0.012, 0.02, black); mouth.position.set(0, -0.07, 0.15); head.add(mouth);
    const shadow = new T.Mesh(new T.CircleGeometry(0.34, 16), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.135; p.add(shadow);
    p.scale.setScalar(h);
    scene.add(p);
    return { group: p, legs, arms, head, mouth };
  }

  function buildCar(color, kind) {
    const g = new T.Group();
    const paint = mat(color || "#c0392b", { roughness: 0.35, metalness: 0.4 });
    const dark = mat(0x111118, { roughness: 0.2, metalness: 0.6 });
    const lights = [];
    if (kind === "truck") {
      const cab = box(2.6, 2.4, 2.5, paint); cab.position.set(1.3 + 5.2, 1.6, 0); g.add(cab);
      const win = box(0.05, 0.8, 2.2, dark); win.position.set(7.8, 2.2, 0); g.add(win);
      const trailer = box(10, 2.9, 2.6, mat(0xb9b7ad, { roughness: 0.7 })); trailer.position.set(0, 1.95, 0); g.add(trailer);
      for (const x of [-3.5, -2.3, 5.6, 7.2]) for (const z of [-1.2, 1.2]) {
        const w = new T.Mesh(new T.CylinderGeometry(0.5, 0.5, 0.35, 10), mat(0x101014)); w.rotation.x = Math.PI / 2; w.position.set(x, 0.5, z); g.add(w);
      }
      for (const z of [-0.95, 0.95]) { const h = box(0.06, 0.2, 0.36, new T.MeshBasicMaterial({ color: 0xfff1c8 })); h.position.set(7.82, 1.0, z); g.add(h); lights.push(h); }
      for (let z = -1.1; z <= 1.1; z += 0.55) { const m = box(0.08, 0.08, 0.08, new T.MeshBasicMaterial({ color: 0xffa31a })); m.position.set(7.82, 2.85, z); g.add(m); }
      const spot = new T.SpotLight(0xfff1c8, 7, 40, 0.45, 0.6, 1.2); spot.position.set(8, 1.1, 0); spot.target.position.set(30, 0, 0); g.add(spot); g.add(spot.target);
    } else {
      const bodyM = box(4.0, 0.62, 1.8, paint); bodyM.position.y = 0.6; g.add(bodyM);
      const cabin = box(2.0, 0.55, 1.6, dark); cabin.position.set(-0.2, 1.18, 0); g.add(cabin);
      for (const x of [-1.3, 1.3]) for (const z of [-0.9, 0.9]) {
        const w = new T.Mesh(new T.CylinderGeometry(0.34, 0.34, 0.24, 10), mat(0x101014)); w.rotation.x = Math.PI / 2; w.position.set(x, 0.34, z); g.add(w);
      }
      for (const z of [-0.62, 0.62]) {
        const h = box(0.05, 0.14, 0.32, new T.MeshBasicMaterial({ color: 0xfff1c8 })); h.position.set(2.02, 0.68, z); g.add(h);
        const tl = box(0.05, 0.12, 0.3, new T.MeshBasicMaterial({ color: 0xc81d25 })); tl.position.set(-2.02, 0.7, z); g.add(tl);
      }
      const spot = new T.SpotLight(0xfff1c8, 6, 30, 0.5, 0.6, 1.2); spot.position.set(2.1, 0.7, 0); spot.target.position.set(20, 0, 0); g.add(spot); g.add(spot.target);
    }
    const sh = new T.Mesh(new T.PlaneGeometry(kind === "truck" ? 15 : 4.4, kind === "truck" ? 3 : 2.1), new T.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.5, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2; sh.position.set(kind === "truck" ? 1.5 : 0, 0.03, 0); g.add(sh);
    g.visible = false; scene.add(g);
    return g;
  }

  function buildItem(shape, color) {
    const g = new T.Group();
    const m = new T.MeshStandardMaterial({ color: color || "#ffd27a", emissive: color || "#ffd27a", emissiveIntensity: 0.25, roughness: 0.4, flatShading: true });
    if (shape === "hourglass") {
      const a = new T.Mesh(new T.ConeGeometry(0.05, 0.07, 8), m); a.position.y = 0.035; a.rotation.x = Math.PI; g.add(a);
      const b = new T.Mesh(new T.ConeGeometry(0.05, 0.07, 8), m); b.position.y = -0.035; g.add(b);
      const fm = mat(0x6b4a2b);
      [0.075, -0.075].forEach((y) => { const c = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 0.012, 8), fm); c.position.y = y; g.add(c); });
    } else if (shape === "envelope") {
      g.add(box(0.16, 0.1, 0.01, mat(0xf2ead8)));
      const f = new T.Mesh(new T.ConeGeometry(0.06, 0.05, 3), mat(0xd9cfb8)); f.rotation.z = Math.PI; f.rotation.y = Math.PI / 2; f.scale.set(1.3, 1, 0.1); f.position.set(0, 0.025, 0.006); g.add(f);
    } else if (shape === "map") {
      g.add(box(0.14, 0.1, 0.012, mat(0xd8c08a)));
      const line = box(0.12, 0.008, 0.002, new T.MeshBasicMaterial({ color: 0xa0302a })); line.position.z = 0.008; g.add(line);
    } else if (shape === "key") {
      const r = new T.Mesh(new T.TorusGeometry(0.025, 0.008, 6, 12), m); r.position.x = -0.05; g.add(r);
      const s = box(0.08, 0.012, 0.01, m); s.position.x = 0.01; g.add(s);
    } else {
      g.add(box(0.09, 0.11, 0.07, m));
    }
    g.visible = false; scene.add(g);
    return g;
  }

  function buildCoin() {
    const tex = coinFaceTexture("#e0bd5a");
    const mats = [new T.MeshStandardMaterial({ color: 0xd8b24a, metalness: 0.9, roughness: 0.25 }),
      new T.MeshStandardMaterial({ map: tex, metalness: 0.6, roughness: 0.3, emissive: 0x3a2a05 }), new T.MeshStandardMaterial({ map: tex, metalness: 0.6, roughness: 0.3, emissive: 0x3a2a05 })];
    const c = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 0.01, 20), mats);
    c.visible = false; scene.add(c); return c;
  }

  // ------------------------------------------------------------------ time helpers
  const ev = (type) => TL.events.filter((e) => e.type === type);
  const first = (type) => ev(type)[0];
  const since = (e, t) => (e ? t - e.t : -1e9);

  function lineAt(t) { return TL.lines.find((l) => t >= l.t0 && t < l.t1); }
  function level(who, t) {
    const arr = TL.env && TL.env[who]; if (!arr) return 0;
    return arr[Math.min(arr.length - 1, Math.max(0, Math.floor(t * TL.fps)))] || 0;
  }

  function bezier(p0, p1, p2, p3, k) {
    const u = 1 - k;
    return p0.clone().multiplyScalar(u * u * u).add(p1.clone().multiplyScalar(3 * u * u * k)).add(p2.clone().multiplyScalar(3 * u * k * k)).add(p3.clone().multiplyScalar(k * k * k));
  }

  // ------------------------------------------------------------------ posing
  function poseVehicle(t) {
    const arrive = first("arrive");
    const kind = TL.customer.arrives;
    if (!arrive || kind === "walk") return;
    const veh = kind === "truck" ? C.truck : C.car;
    const k = easeOut((t - arrive.t) / (arrive.dur * 0.75));
    veh.visible = t >= arrive.t - 0.01;
    let p0, p1, p2, p3;
    if (kind === "truck") { p0 = v3(-70, 0, -1.8); p1 = v3(-25, 0, -1.8); p2 = v3(-14, 0, -2.6); p3 = v3(-10.5, 0, -2.7); }
    else { p0 = v3(-45, 0, 1.8); p1 = v3(-12, 0, 1.8); p2 = v3(-6.5, 0, -2.6); p3 = v3(-3.6, 0, -2.6); }
    const pos = bezier(p0, p1, p2, p3, k), ahead = bezier(p0, p1, p2, p3, Math.min(1, k + 0.01));
    veh.position.copy(pos);
    if (k < 0.999) veh.rotation.y = -Math.atan2(ahead.z - pos.z, ahead.x - pos.x);
    else veh.rotation.y = 0;
  }

  function personPath(t) {
    const arrive = first("arrive");
    const kind = TL.customer.arrives;
    const start = kind === "walk" ? v3(-5.5, 0, -0.5) : kind === "truck" ? v3(-3.4, 0, -4.6) : v3(-2.8, 0, -3.9);
    const walkStart = arrive ? arrive.t + (kind === "walk" ? 0 : arrive.dur * 0.72) : 0;
    const walkDur = kind === "walk" ? arrive.dur : arrive.dur * 0.28;
    const k = clamp((t - walkStart) / walkDur);
    return { pos: start.clone().lerp(STAND, smooth(k)), moving: k > 0 && k < 1, visible: t >= walkStart - 0.05, k, dir: STAND.clone().sub(start) };
  }

  function posePerson(t) {
    const P = C.person; const st = personPath(t);
    P.group.visible = st.visible; P.group.position.copy(st.pos);
    const facing = st.moving ? Math.atan2(st.dir.x, st.dir.z) : Math.PI;
    P.group.rotation.y = facing;
    const swing = st.moving ? Math.sin(t * 9) * 0.5 : 0;
    P.legs[0].rotation.x = swing; P.legs[1].rotation.x = -swing;
    P.arms[0].rotation.x = -swing * 0.6; P.arms[1].rotation.x = swing * 0.6;
    P.group.position.y = st.moving ? Math.abs(Math.sin(t * 9)) * 0.04 : 0;
    const lv = level("CUSTOMER", t);
    P.mouth.scale.y = 1 + lv * 6; P.head.rotation.x = -0.12 + lv * 0.08 * Math.sin(t * 7);
    P.head.rotation.y = Math.sin(t * 0.7) * 0.05;

    // hand business: coin, paying, holding the item
    const hand = new T.Vector3();
    const coinE = first("coin_show"), payE = first("pay"), pickE = first("pickup") || first("dispense"), useE = first("use_item");
    const R = P.arms[1];
    let raise = 0;
    if (coinE && t >= coinE.t && (!payE || t < payE.t + payE.dur)) raise = smooth((t - coinE.t) / 0.4) * 1.25;
    if (payE && t >= payE.t && t < payE.t + payE.dur) raise = 1.45;
    if (pickE && t > pickE.t + (pickE.type === "dispense" ? pickE.dur : 0)) raise = 0.9 + (useE && t > useE.t ? 0.5 : 0);
    if (raise) R.rotation.x = -raise;
    R.updateMatrixWorld(true); hand.set(0, -0.62, 0.06).applyMatrix4(R.matrixWorld);

    const coin = C.coin;
    coin.visible = false;
    if (coinE && t >= coinE.t && (!payE || t < payE.t + payE.dur)) {
      coin.visible = true;
      if (payE && t >= payE.t) {
        const slot = v3(0.38, 0.92, 0.47).add(MACHINE_POS);
        coin.position.copy(hand.clone().lerp(slot, smooth((t - payE.t) / (payE.dur * 0.8))));
        coin.rotation.set(0, 0, Math.PI / 2);
        if (t - payE.t > payE.dur * 0.8) coin.visible = false;
      } else {
        coin.position.copy(hand).add(v3(0, 0.06, 0.05));
        coin.rotation.set(Math.PI / 2 + Math.sin(t * 2) * 0.25, t * 1.5, 0);
      }
    }
    return hand;
  }

  function poseItem(t, hand) {
    const d = first("dispense"); if (!d) return;
    const item = C.item, slotKey = (TL.item && TL.item.slot) || "B3";
    const slot = SLOTS[slotKey] || SLOTS.B3;
    const prod = M.products[slotKey];
    const local = (x, y, z) => v3(x, y, z).add(MACHINE_POS);
    item.visible = t >= d.t;
    if (prod) prod.visible = t < d.t;
    if (t < d.t) return;
    const k = (t - d.t) / d.dur;
    const shelf = local(slot.x, slot.y, slot.z), front = local(slot.x, slot.y, slot.z + 0.08), trayP = local(-0.2, 0.34, 0.5);
    if (k < 0.25) item.position.copy(shelf.lerp(front, k / 0.25));
    else if (k < 0.6) { const f = (k - 0.25) / 0.35; item.position.copy(front.clone().lerp(trayP, f * f)); item.rotation.z = f * 2.4; }
    else item.position.copy(trayP);
    const pick = first("pickup");
    const holdFrom = pick ? pick.t : d.t + d.dur;
    if (t > holdFrom) {
      const f = smooth((t - holdFrom) / 0.5);
      item.position.copy(trayP.clone().lerp(hand.clone().add(v3(0, 0.08, 0.06)), f));
      item.rotation.set(0, t * 0.6, 0);
    }
    const use = first("use_item");
    if (use && t > use.t) {
      const f = clamp((t - use.t) / 0.6);
      item.rotation.z = Math.PI * smooth(f);
      item.children.forEach((c) => c.material && c.material.emissiveIntensity !== undefined && (c.material.emissiveIntensity = 0.25 + f * 1.2));
    }
  }

  function poseMachine(t) {
    const line = lineAt(t);
    const talking = line && line.who === "MACHINE";
    const glitch = ev("lights_flicker").some((e) => t > e.t && t < e.t + e.dur) || (line && line.face === "glitch");
    const face = glitch ? "glitch" : talking ? (line.face || "talk") : (TL.idle_face || "neutral");
    drawScreen(face, talking ? level("MACHINE", t) : 0, t);

    const tick = first("counter_tick");
    const n = TL.customer_no + (tick && t > tick.t + 0.35 ? 1 : 0);
    const flash = tick && t > tick.t && t < tick.t + 0.35;
    const key = n + ":" + (flash ? Math.floor(t * 20) % 2 : 0);
    if (M._sign !== key) { drawSign(flash && Math.floor(t * 20) % 2 ? "" : n, flash); M._sign = key; }

    let a0 = 0.3 + 0.15 * Math.sin(t * 2.2);
    ev("a0_glow").forEach((e) => { if (t > e.t) a0 += 1.6 * Math.exp(-(t - e.t - 0.6) * (t - e.t - 0.6) * 0.8) * clamp((t - e.t) / 0.3); });
    M.a0Light.intensity = a0; M.a0.material.emissiveIntensity = 0.6 + a0 * 0.5; M.a0.rotation.y = t * 0.8;

    let lightK = 1 + 0.03 * Math.sin(t * 37) * Math.sin(t * 13);
    ev("lights_flicker").forEach((e) => { if (t > e.t && t < e.t + e.dur) lightK *= hash(Math.floor(t * 14)) > 0.45 ? 1 : 0.15; });
    M.light.intensity = 2.2 * lightK; M.backMat.emissiveIntensity = 0.85 * lightK;

    const door = first("door_open");
    if (door) M.door.rotation.y = -1.75 * smooth((t - door.t) / door.dur);
    const rev = first("reveal_coins");
    M.coins.visible = !!(rev && t > rev.t);
    if (rev && t > rev.t) {
      const f = smooth((t - rev.t) / 1.2);
      M.backMat.emissive.setRGB(lerp(0.81, 1.0, f), lerp(0.94, 0.72, f), lerp(1.0, 0.3, f));
      Object.values(M.products).forEach((p) => p.scale.setScalar(Math.max(0.001, 1 - f)));
    }
    const pay = first("pay");
    M.flap.rotation.x = 0;
    const d = first("dispense");
    if (d && t > d.t + d.dur * 0.55 && t < d.t + d.dur * 0.75) M.flap.rotation.x = -0.4;
  }

  function poseWorld(t) {
    const freeze = first("freeze");
    const frozen = freeze && t > freeze.t + 0.3;
    const ft = frozen ? freeze.t + 0.3 : t;
    world.stars.material.opacity = 0.75 + 0.25 * Math.sin(ft * 3);
    const dp = world.dust.geometry.attributes.position;
    for (let i = 0; i < dp.count; i++) {
      dp.setY(i, (world.dustBase[i * 3 + 1] + ft * 0.08 * (0.5 + hash(i))) % 3);
      dp.setX(i, world.dustBase[i * 3] + Math.sin(ft * 0.6 + i) * 0.15);
    }
    dp.needsUpdate = true;
    const cold = frozen ? smooth((t - freeze.t - 0.3) / 0.8) : 0;
    scene.fog.color.setRGB(lerp(0.07, 0.12, cold), lerp(0.06, 0.13, cold), lerp(0.165, 0.2, cold));
    world.moonLight.color.setRGB(lerp(0.56, 0.75, cold), lerp(0.64, 0.82, cold), lerp(0.84, 1.0, cold));
    C.cold.material.opacity = 0.22 * cold;

    // the truck: passing, frozen mid-pass, or (when it's the customer's) arriving
    if (TL.customer.arrives !== "truck") {
      const pass = first("truck_pass");
      C.truck.visible = false;
      if (pass && t > pass.t && t < pass.t + pass.dur) {
        C.truck.visible = true; const k = (t - pass.t) / pass.dur;
        C.truck.position.set(lerp(70, -70, k), 0, -1.8); C.truck.rotation.y = Math.PI;
      }
      if (frozen) { C.truck.visible = true; C.truck.position.set(9, 0, -1.8); C.truck.rotation.y = Math.PI; }
    }
    const lampOn = ev("lights_flicker").some((e) => t > e.t && t < e.t + e.dur && hash(Math.floor(t * 11) + 3) > 0.5);
    world.lampLight.intensity = lampOn ? 4 : 0;
    world.lampBulb.material.color.setHex(lampOn ? 0xffd9a0 : 0x302a20);
  }

  // ------------------------------------------------------------------ camera
  function shotAt(t) { return TL.shots.find((s) => t >= s.t0 && t < s.t1) || TL.shots[TL.shots.length - 1]; }

  function placeCamera(t, hand) {
    const s = shotAt(t); const k = (t - s.t0) / Math.max(0.1, s.t1 - s.t0);
    const head = C.person.group.visible ? C.person.head.getWorldPosition(new T.Vector3()) : STAND.clone().add(v3(0, 1.62, 0));
    const m = (x, y, z) => v3(x, y, z).add(MACHINE_POS);
    let from, to, fov = 42, push = 0.12;
    switch (s.shot) {   // local machine coords: front face z=0.45, customer stands at x=0.18 z=1.35
      case "establish": from = v3(4.8, 3.0, 8.5); to = m(-0.4, 1.1, 0.6); fov = 50; push = 0.2; break;
      case "wide": from = m(3.4, 1.7, 4.6); to = m(0, 1.2, 0.6); fov = 46; break;
      case "machine": from = m(1.1, 1.55, 3.4); to = m(-0.05, 1.3, 0.4); fov = 42; break;
      case "screen": from = m(0.78, 1.66, 1.05); to = m(0.36, 1.53, 0.45); fov = 46; push = 0.18; break;
      case "customer": from = m(0.78, 1.45, 0.58); to = head.clone().add(v3(0, -0.06, 0)); fov = 50; push = 0.12; break;
      case "ots": from = m(1.05, 1.95, 2.55); to = m(-0.1, 1.4, 0.45); fov = 46; break;
      case "hand": from = hand.clone().add(v3(0.3, 0.1, -0.3)); to = hand.clone(); fov = 42; push = 0.1; break;
      case "slot": from = m(0.95, 1.15, 0.95); to = m(0.38, 0.92, 0.45); fov = 42; push = 0.15; break;
      case "tray": from = m(-0.6, 0.85, 1.6); to = m(-0.2, 0.45, 0.46); fov = 46; push = 0.12; break;
      case "counter": from = m(0.0, 1.85, 3.4); to = m(0.0, 2.3, 0.45); fov = 44; push = 0.22; break;
      case "a0": from = m(-0.2, 1.7, 1.35); to = m(-0.42, 1.8, 0.34); fov = 32; push = 0.25; break;
      case "road": from = v3(-9, 0.7, 4.2); to = v3(4, 1.4, -1.5); fov = 52; push = 0.05; break;
      case "inside": from = m(0.9, 1.3, 1.2); to = m(-0.25, 0.95, 0.3); fov = 46; push = 0.15; break;
      case "top": from = m(0.2, 13, 4.5); to = m(0, 0, 1.2); fov = 50; push = 0.1; break;
      default: from = m(3.4, 1.7, 4.6); to = m(0, 1.2, 0.6);
    }
    const pos = from.clone().lerp(to, push * smooth(k));
    let shake = 0;
    ["dispense", "truck_pass", "door_open", "freeze"].forEach((type) => ev(type).forEach((e) => {
      const dt = t - e.t - (type === "dispense" ? e.dur * 0.55 : 0); if (dt > 0 && dt < 0.4) shake = Math.max(shake, (0.4 - dt) * (type === "truck_pass" ? 0.09 : 0.03));
    }));
    pos.x += (hash(Math.floor(t * 60)) - 0.5) * shake; pos.y += (hash(Math.floor(t * 60) + 7) - 0.5) * shake;
    camera.position.copy(pos); camera.fov = fov; camera.updateProjectionMatrix(); camera.lookAt(to);
    C.cold.position.copy(camera.position); C.cold.quaternion.copy(camera.quaternion); C.cold.translateZ(-0.2);
    C.vig.position.copy(camera.position); C.vig.quaternion.copy(camera.quaternion); C.vig.translateZ(-0.21);
  }

  // ------------------------------------------------------------------ API
  window.MZ = {
    init(timeline) {
      TL = timeline;
      const canvas = document.getElementById("c");
      renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1); renderer.setSize(TL.w, TL.h, false);
      scene = new T.Scene();
      camera = new T.PerspectiveCamera(42, TL.w / TL.h, 0.05, 400);
      buildWorld(); buildMachine();
      C.person = buildPerson(TL.customer);
      C.car = buildCar(TL.customer.car, "car");
      C.truck = buildCar(TL.customer.truck_color || "#6fa08a", "truck");
      C.item = buildItem(TL.item && TL.item.shape, TL.item && TL.item.color);
      C.coin = buildCoin();
      C.cold = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ color: 0x9fc4ff, transparent: true, opacity: 0, depthTest: false, blending: T.AdditiveBlending }));
      C.cold.renderOrder = 10; scene.add(C.cold);
      const vg = canvasTex(256, 256);
      const g = vg.g.createRadialGradient(128, 128, 70, 128, 128, 182);
      g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,0.75)");
      vg.g.fillStyle = g; vg.g.fillRect(0, 0, 256, 256); vg.tex.magFilter = T.LinearFilter;
      C.vig = new T.Mesh(new T.PlaneGeometry(0.2 * TL.w / TL.h, 0.2), new T.MeshBasicMaterial({ map: vg.tex, transparent: true, depthTest: false }));
      C.vig.scale.setScalar(1.25); C.vig.renderOrder = 11; scene.add(C.vig);
      if (TL.customer.arrives === "truck") C.car.visible = false;
      return true;
    },
    frame(t) {
      poseWorld(t); poseMachine(t); poseVehicle(t);
      const hand = posePerson(t); poseItem(t, hand); placeCamera(t, hand);
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL("image/jpeg", 0.9);
    },
  };
})();
