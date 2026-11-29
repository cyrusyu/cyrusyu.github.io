/**
 * Mountain trail: a side-view mountain with a switchback road, a Miata that
 * drives up it, numbered stops along the way and an elevation profile.
 *
 * The trail knows nothing about jobs. It takes a list of stops and the card
 * element for each one, and moves the car as those cards scroll past. That
 * keeps it reusable for a second mountain (projects) later.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const VIEW = { width: 800, height: 900 };
const BASE_Y = 862;
const SUMMIT_Y = 150;
const SUMMIT_ELEVATION = 1990; // metres; a nod to the car's model year
const CAR_SCALE = 0.5;
const CAR_WHEEL_RADIUS = 15.5 * CAR_SCALE;
const MAX_TILT = 24; // degrees; keeps the car upright on hairpins
const PROFILE = { width: 400, height: 72, samples: 160 };

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const compactLayout = window.matchMedia("(max-width: 860px)");

function svg(name, attrs = {}, parent) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (parent) parent.append(node);
  return node;
}

/** Smooth path through points (Catmull-Rom converted to cubic Béziers). */
function smoothPath(points) {
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0]},${p2[1]}`;
  }
  return d;
}

const MOUNTAIN = [
  [-20, 900], [0, 860], [60, 800], [140, 650], [240, 460], [330, 300], [400, 185],
  [430, 128], [462, 170], [540, 315], [625, 480], [705, 645], [780, 800], [820, 860], [820, 900],
];
const RIDGE_LEFT = [[-20, 900], [-20, 560], [80, 470], [160, 520], [250, 400], [340, 520], [420, 900]];
const RIDGE_RIGHT = [[440, 900], [540, 560], [640, 390], [720, 455], [820, 360], [820, 900]];
const SNOW = "M383,210 C392,196 410,160 430,128 C446,150 458,166 478,200 L463,207 L449,193 L433,214 L416,199 L399,217 Z";

/** Switchback road from the trailhead (bottom left) to the summit. */
function roadPath() {
  const p = [
    [70, 862], [680, 806], [640, 716], [180, 692], [218, 602], [600, 560],
    [560, 470], [290, 452], [330, 374], [495, 332], [468, 264], [398, 238],
  ];
  const leg = (a, b) => ` Q${(a[0] + b[0]) / 2},${(a[1] + b[1]) / 2 + 10} ${b[0]},${b[1]}`;
  const hairpin = (a, b, side) => {
    const reach = Math.abs(a[1] - b[1]) * 0.5 * side;
    return ` C${a[0] + reach},${a[1]} ${b[0] + reach},${b[1]} ${b[0]},${b[1]}`;
  };
  return (
    `M${p[0][0]},${p[0][1]}` +
    leg(p[0], p[1]) + hairpin(p[1], p[2], 1) +
    leg(p[2], p[3]) + hairpin(p[3], p[4], -1) +
    leg(p[4], p[5]) + hairpin(p[5], p[6], 1) +
    leg(p[6], p[7]) + hairpin(p[7], p[8], -1) +
    leg(p[8], p[9]) + hairpin(p[9], p[10], 1) +
    leg(p[10], p[11]) +
    ` C385,212 410,168 430,${SUMMIT_Y}`
  );
}

function elevationAt(y) {
  const ratio = (BASE_Y - y) / (BASE_Y - SUMMIT_Y);
  return Math.max(0, Math.min(1, ratio)) * SUMMIT_ELEVATION;
}

function flag(parent, x, y, className) {
  const group = svg("g", { class: `trail-flag ${className}`, transform: `translate(${x},${y})` }, parent);
  svg("path", { d: "M0,0 V-30", class: "trail-flag__pole" }, group);
  svg("path", { d: "M0,-30 L18,-24 L0,-18 Z", class: "trail-flag__cloth" }, group);
  return group;
}

/** Loads the Miata artwork inline so its wheels can spin. */
async function loadCar(parent) {
  const holder = svg("g", { transform: `scale(${CAR_SCALE}) translate(-120,-90)` }, parent);
  try {
    const response = await fetch("assets/img/miata.svg");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const root = doc.documentElement;
    if (root.nodeName !== "svg") throw new Error("Not an SVG");
    // Prefix ids so they can't clash with anything else on the page.
    root.querySelectorAll("[id]").forEach((node) => node.setAttribute("id", `car-${node.id}`));
    root.querySelectorAll("use").forEach((node) => {
      const ref = node.getAttribute("href");
      if (ref?.startsWith("#")) node.setAttribute("href", `#car-${ref.slice(1)}`);
    });
    root.querySelectorAll("[clip-path]").forEach((node) => {
      node.setAttribute("clip-path", node.getAttribute("clip-path").replace("url(#", "url(#car-"));
    });
    for (const child of [...root.childNodes]) holder.append(document.importNode(child, true));
  } catch {
    svg("image", { href: "assets/img/miata.svg", width: 240, height: 96 }, holder);
  }
  return [...holder.querySelectorAll(".wheel")];
}

/**
 * @param {Object} options
 * @param {HTMLElement} options.scene     Element that receives the map SVG.
 * @param {HTMLElement} options.profile   Element that receives the elevation profile SVG.
 * @param {{ label: string }[]} options.stops   One per card, in climbing order.
 * @param {HTMLElement[]} options.cards   Card elements, same order as stops.
 * @param {(state: { active: number, elevation: number, progress: number }) => void} [options.onChange]
 */
export function mountTrail({ scene, profile, stops, cards, onChange }) {
  const map = svg("svg", {
    viewBox: `0 0 ${VIEW.width} ${VIEW.height}`,
    class: "trail-map",
    preserveAspectRatio: "xMidYMax meet",
    "aria-hidden": "true",
    focusable: "false",
  });
  scene.append(map);

  const defs = svg("defs", {}, map);
  const clip = svg("clipPath", { id: "mountain-clip" }, defs);
  const mountainD = `${smoothPath(MOUNTAIN)} Z`;
  svg("path", { d: mountainD }, clip);

  svg("path", { d: `${smoothPath(RIDGE_LEFT)} Z`, class: "trail-ridge trail-ridge--far" }, map);
  svg("path", { d: `${smoothPath(RIDGE_RIGHT)} Z`, class: "trail-ridge trail-ridge--far" }, map);
  svg("path", { d: mountainD, class: "trail-mountain" }, map);
  svg("path", { d: SNOW, class: "trail-snow" }, map);

  // Elevation lines, like contour labels on a route map.
  const contours = svg("g", { class: "trail-contours" }, map);
  const contourLines = svg("g", { "clip-path": "url(#mountain-clip)" }, contours);
  for (const metres of [500, 1000, 1500]) {
    const y = BASE_Y - (metres / SUMMIT_ELEVATION) * (BASE_Y - SUMMIT_Y);
    svg("line", { x1: 0, x2: VIEW.width, y1: y, y2: y }, contourLines);
    const label = svg("text", { x: VIEW.width - 12, y: y - 6, "text-anchor": "end" }, contours);
    label.textContent = `${metres.toLocaleString()} m`;
  }

  const d = roadPath();
  svg("path", { d, class: "trail-road" }, map);
  svg("path", { d, class: "trail-road__centre" }, map);
  const route = svg("path", { d, class: "trail-route" }, map);
  const total = route.getTotalLength();
  route.style.strokeDasharray = `${total}`;
  route.style.strokeDashoffset = `${total}`;

  const start = route.getPointAtLength(0);
  const end = route.getPointAtLength(total);
  flag(map, start.x - 18, start.y, "trail-flag--start");
  flag(map, end.x + 2, end.y - 4, "trail-flag--summit");

  // Stops spread evenly along the road, the last one at the summit.
  const stations = stops.map((_, i) => total * (stops.length === 1 ? 1 : 0.08 + (0.92 * i) / (stops.length - 1)));
  const markers = stations.map((length, i) => {
    const point = route.getPointAtLength(length);
    const group = svg("g", { class: "trail-stop", transform: `translate(${point.x},${point.y})` }, map);
    svg("circle", { r: 13 }, group);
    const number = svg("text", { "text-anchor": "middle", dy: "0.35em" }, group);
    number.textContent = String(i + 1);
    group.addEventListener("click", () => cards[i].scrollIntoView({ behavior: smoothBehaviour(), block: "center" }));
    return group;
  });

  const label = svg("g", { class: "trail-label" }, map);
  const labelBg = svg("rect", { rx: 8, height: 30 }, label);
  const labelText = svg("text", { dy: "0.35em", x: 12, y: 15 }, label);

  const car = svg("g", { class: "trail-car" }, map);
  let wheels = [];
  loadCar(car).then((found) => {
    wheels = found;
    render(true);
  });

  const profileParts = buildProfile(profile, route, total, stations);

  let target = 0;
  let current = 0;
  let active = -2;
  let frame = 0;

  function smoothBehaviour() {
    return reducedMotion.matches ? "auto" : "smooth";
  }

  /** Where the reader is, as a fractional card index (-1 = before the first card). */
  function readingPosition() {
    const focusY = window.innerHeight * (compactLayout.matches ? 0.74 : 0.5);
    const centres = cards.map((card) => {
      const box = card.getBoundingClientRect();
      return box.top + box.height / 2;
    });
    if (centres.length === 1) return focusY >= centres[0] ? 0 : -1;
    const firstGap = centres[1] - centres[0];
    if (focusY < centres[0]) return Math.max(-1, (focusY - centres[0]) / firstGap);
    for (let i = 0; i < centres.length - 1; i += 1) {
      if (focusY < centres[i + 1]) return i + (focusY - centres[i]) / (centres[i + 1] - centres[i]);
    }
    return centres.length - 1;
  }

  function lengthAt(position) {
    if (position <= -1) return 0;
    if (position < 0) return stations[0] * (position + 1);
    const i = Math.min(Math.floor(position), stations.length - 1);
    if (i >= stations.length - 1) return stations[stations.length - 1];
    return stations[i] + (stations[i + 1] - stations[i]) * (position - i);
  }

  function placeCar(length) {
    const point = route.getPointAtLength(length);
    const ahead = route.getPointAtLength(Math.min(total, length + 2));
    const behind = route.getPointAtLength(Math.max(0, length - 2));
    const angle = (Math.atan2(ahead.y - behind.y, ahead.x - behind.x) * 180) / Math.PI;
    const facingLeft = Math.abs(angle) > 90;
    // When mirrored, rotating by (180 - angle) keeps the nose on the road direction.
    let tilt = facingLeft ? 180 - angle : angle;
    if (tilt > 180) tilt -= 360;
    tilt = Math.max(-MAX_TILT, Math.min(MAX_TILT, tilt));
    const mirror = facingLeft ? " scale(-1,1)" : "";
    car.setAttribute("transform", `translate(${point.x.toFixed(1)},${(point.y + 2).toFixed(1)})${mirror} rotate(${tilt.toFixed(1)})`);
    const spin = ((length / CAR_WHEEL_RADIUS) * 180) / Math.PI;
    for (const wheel of wheels) wheel.style.transform = `rotate(${spin.toFixed(1)}deg)`;
    return point;
  }

  function render(force = false) {
    route.style.strokeDashoffset = `${total - current}`;
    const point = placeCar(current);
    const elevation = elevationAt(point.y);
    profileParts.update(current, elevation);

    const position = readingPosition();
    const nextActive = position < -0.5 ? -1 : Math.min(stops.length - 1, Math.round(position));
    if (nextActive !== active || force) {
      active = nextActive;
      markers.forEach((marker, i) => {
        marker.classList.toggle("is-active", i === active);
        marker.classList.toggle("is-passed", i < active);
      });
      cards.forEach((card, i) => card.classList.toggle("is-active", i === active));
      updateLabel();
    }
    onChange?.({ active, elevation, progress: current / total });
  }

  function updateLabel() {
    if (active < 0) {
      label.classList.remove("is-visible");
      return;
    }
    labelText.textContent = stops[active].label;
    const point = route.getPointAtLength(stations[active]);
    const width = labelText.getComputedTextLength() + 24;
    const x = Math.max(8, Math.min(VIEW.width - width - 8, point.x - width / 2));
    labelBg.setAttribute("width", width.toFixed(1));
    label.setAttribute("transform", `translate(${x.toFixed(1)},${(point.y - 84).toFixed(1)})`);
    label.classList.add("is-visible");
  }

  function tick() {
    frame = 0;
    const gap = target - current;
    if (reducedMotion.matches || Math.abs(gap) < 0.5) current = target;
    else current += gap * 0.14;
    render();
    if (current !== target) frame = requestAnimationFrame(tick);
  }

  function onScroll() {
    target = lengthAt(readingPosition());
    if (!frame) frame = requestAnimationFrame(tick);
  }

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  target = lengthAt(readingPosition());
  current = target;
  render(true);
}

function buildProfile(container, route, total, stations) {
  const { width, height, samples } = PROFILE;
  const chart = svg("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "trail-profile__chart",
    preserveAspectRatio: "none",
    "aria-hidden": "true",
    focusable: "false",
  });
  container.append(chart);

  const toY = (elevation) => height - 4 - (elevation / SUMMIT_ELEVATION) * (height - 14);
  const points = [];
  for (let i = 0; i <= samples; i += 1) {
    const length = (total * i) / samples;
    points.push([(width * i) / samples, toY(elevationAt(route.getPointAtLength(length).y))]);
  }
  const line = points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const area = `${line} L${width},${height} L0,${height} Z`;

  const defs = svg("defs", {}, chart);
  const clip = svg("clipPath", { id: "profile-progress" }, defs);
  const clipRect = svg("rect", { x: 0, y: 0, width: 0, height }, clip);

  svg("path", { d: area, class: "trail-profile__area" }, chart);
  svg("path", { d: area, class: "trail-profile__area trail-profile__area--done", "clip-path": "url(#profile-progress)" }, chart);
  svg("path", { d: line, class: "trail-profile__line" }, chart);
  for (const length of stations) {
    const x = (width * length) / total;
    svg("line", { x1: x, x2: x, y1: height, y2: height - 6, class: "trail-profile__tick" }, chart);
  }
  // The chart stretches to fit, so the dot is HTML to stay perfectly round.
  const dot = document.createElement("span");
  dot.className = "trail-profile__dot";
  container.append(dot);

  return {
    update(length, elevation) {
      const x = (width * length) / total;
      clipRect.setAttribute("width", x.toFixed(1));
      dot.style.left = `${((x / width) * 100).toFixed(2)}%`;
      dot.style.top = `${((toY(elevation) / height) * 100).toFixed(2)}%`;
    },
  };
}
