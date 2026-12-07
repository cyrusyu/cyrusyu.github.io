import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import Lenis from "lenis";
import { jobs } from "../data/jobs.js";
import { formatMonth, isCurrent, monthIndex } from "./dates.js";
import { countEvent, startAnalytics } from "./analytics.js";
import { emailAddress } from "./contact.js";
import { renderProjects } from "./projects.js";
import { createTimeline } from "./ui/timeline.js";
import { renderRoles } from "./ui/roles.js";
import { createSnapper } from "./ui/snap.js";

gsap.registerPlugin(ScrollTrigger, SplitText);

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const isSmall = window.matchMedia("(max-width: 820px)").matches;
const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
const $ = (selector, root = document) => root.querySelector(selector);

// Oldest first: the trailhead is where it started, the summit is now.
const climb = [...jobs].sort((a, b) => monthIndex(a.start) - monthIndex(b.start));
// Share of each chapter spent driving; the rest holds at the stop.
const DRIVE_SHARE = 0.6;
// Share of the flight chapter spent flying; the rest holds at the landing stop.
const FLIGHT_SHARE = 0.7;

/**
 * When the latest role is at a company from earlier in the climb, the car doesn't
 * get a new road stop for it: it flies from the summit back to that earlier stop and
 * the card there updates to the new role. Returns that earlier stop's index, or -1.
 */
const returnTo = (() => {
  const latest = climb[climb.length - 1];
  for (let i = climb.length - 2; i >= 0; i -= 1) if (climb[i].company === latest.company) return i;
  return -1;
})();
const roadStops = returnTo >= 0 ? climb.length - 1 : climb.length;
const flightChapters = returnTo >= 0 ? 1 : 0;
const CHAPTERS = roadStops + flightChapters + 0.6;

function dateText(job) {
  const start = formatMonth(job.start);
  return job.end && job.end !== job.start ? `${start} – ${formatMonth(job.end)}` : start;
}
/**
 * Fills a logo tile. Image logos (PNG/JPG tiles) fill it edge to edge; single-colour
 * SVG marks are drawn as a mask so they take the theme colour.
 */
function setLogo(element, job) {
  const url = `url("${new URL(job.logo, document.baseURI).href}")`;
  const isMark = job.logo.endsWith(".svg");
  element.classList.add("logo-tile");
  element.classList.toggle("is-mark", isMark);
  element.style.backgroundImage = isMark ? "" : url;
  element.style.setProperty("--logo", isMark ? url : "none");
  element.setAttribute("role", "img");
  element.setAttribute("aria-label", `${job.company} logo`);
}

/** SplitText masks clip descenders and accents on tight headings; give them room. */
function unclip(split) {
  for (const mask of split.masks ?? []) {
    mask.style.padding = "0.1em 0.05em 0.2em";
    mask.style.margin = "-0.1em -0.05em -0.2em";
  }
  return split;
}

// ---------- Static content ----------

function renderJobList() {
  const list = $("[data-job-list]");
  const items = [...climb].reverse().map((job) => {
    const li = document.createElement("li");
    li.className = "job-list__item";
    const logo = document.createElement("span");
    logo.className = "job-list__logo logo-tile";
    setLogo(logo, job);
    const body = document.createElement("div");
    const company = document.createElement("p");
    company.className = "job-list__company";
    company.textContent = job.company;
    const title = document.createElement("p");
    title.className = "job-list__title";
    title.textContent = job.title;
    const meta = document.createElement("p");
    meta.className = "job-list__meta";
    meta.textContent = [job.tag, job.team].filter(Boolean).join(" · ");
    const dates = document.createElement("p");
    dates.className = "job-list__dates";
    dates.textContent = dateText(job);
    body.append(company, title);
    if (meta.textContent) body.append(meta);
    body.append(dates);
    li.append(logo, body);
    return li;
  });
  list.replaceChildren(...items);
}

function renderCurrently() {
  const current = climb.filter((job) => isCurrent(job)).at(-1);
  if (!current) return;
  setLogo($("[data-currently-logo]"), current);
  $("[data-currently-text]").textContent = `${current.title} ${current.tag ? `${current.tag.toLowerCase()} ` : ""}at ${current.company}`;
  $("[data-currently]").hidden = false;
}

/**
 * Integrated laptop graphics (Intel UHD / Iris and the like) can't fill a high-DPI screen
 * with the full scene at 60 fps, so they start at 1x resolution with lighter shadows rather
 * than starting high and waiting for the frame rate to drop. Browsers that hide the GPU
 * name get the normal settings, and the adaptive resolution in the world takes over.
 */
function lowPowerGpu() {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    const name = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "";
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    // Integrated and software GPUs, plus machines too small to keep up whatever the GPU says.
    const weakMachine = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
    return weakMachine || /intel|iris|uhd graphics|hd graphics|radeon\(tm\) graphics|radeon vega|mali|adreno|powervr|swiftshader|llvmpipe|microsoft basic/i.test(name);
  } catch {
    return false;
  }
}

// ---------- Contact ----------

/**
 * The email button copies the address; the status line confirms (or shows the address). The
 * address (js/contact.js) is written into the page only once a visitor scrolls to the contact
 * section, and the mailto: link is built only when it's used, so harvesters find nothing.
 */
function initCopyEmail() {
  const button = $("[data-copy-email]");
  const label = $("[data-copy-label]");
  const status = $("[data-copy-status]");
  const text = $("[data-email-text]");
  const mailLink = $("[data-mail-link]");
  const reveal = () => {
    if (!text.textContent) text.textContent = emailAddress();
  };
  // Shown as the contact section comes near; set early enough that the layout never jumps on screen.
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    reveal();
    observer.disconnect();
  }, { rootMargin: "100% 0px" });
  observer.observe(button);
  // The mailto: link is filled in only as it's about to be used (hover, focus, tap).
  const arm = () => (mailLink.href = `mailto:${emailAddress()}`);
  for (const type of ["pointerenter", "focus", "pointerdown"]) mailLink.addEventListener(type, arm);
  mailLink.addEventListener("click", arm);
  let timer = 0;
  button.addEventListener("click", async () => {
    reveal();
    const address = emailAddress();
    let copied = false;
    try {
      await navigator.clipboard.writeText(address);
      copied = true;
    } catch {
      // Clipboard API blocked (e.g. insecure context): fall back to a selection copy.
      const field = Object.assign(document.createElement("textarea"), { value: address });
      field.setAttribute("readonly", "");
      field.style.cssText = "position:fixed;opacity:0;pointer-events:none";
      document.body.append(field);
      field.select();
      copied = document.execCommand("copy");
      field.remove();
    }
    if (copied) countEvent("email-copied");
    button.classList.toggle("is-copied", copied);
    label.textContent = copied ? "Copied ✓" : "Copy";
    status.textContent = copied ? "Copied to your clipboard" : `Couldn't copy: the address is ${address}`;
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.classList.remove("is-copied");
      label.textContent = "Copy";
      status.textContent = "Click to copy";
    }, 2200);
  });
}

// ---------- Loader ----------

const loader = {
  value: 0,
  shown: 0,
  set(fraction, label) {
    this.value = Math.max(this.value, fraction);
    // Labels are announced to screen readers only; the loader itself just shows the percentage.
    if (label) $("[data-loader]").setAttribute("aria-label", `Loading: ${label}`);
  },
  tick() {
    this.shown += (this.value - this.shown) * 0.3;
    const percent = Math.round(this.shown * 100);
    $("[data-loader-count]").textContent = String(percent);
    $("[data-loader-bar]").style.transform = `scaleX(${this.shown})`;
  },
};

const EXPO_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";
const POWER3_OUT = "cubic-bezier(0.215, 0.61, 0.355, 1)";
/** Slides an element in from an offset (Web Animations: runs on the compositor). */
const rise = (el, from, { duration, delay = 0, easing = POWER3_OUT, fade = true }) =>
  el.animate([{ transform: from, ...(fade && { opacity: 0 }) }, { transform: "none", ...(fade && { opacity: 1 }) }], { duration, delay, easing, fill: "backwards" });

/**
 * The intro: the name rises letter by letter, then the rest of the hero and the header.
 * It plays while the 3D scene is still being built, so it uses Web Animations, which run on
 * the compositor: the scene's work on the main thread cannot make it stutter.
 */
function playIntro() {
  const split = unclip(SplitText.create(".hero__title", { type: "chars", mask: "chars" }));
  document.body.classList.remove("intro-pending");
  const letters = split.chars.map((char, i) => rise(char, "translateY(110%)", { duration: 1000, delay: i * 35, easing: EXPO_OUT, fade: false }));
  // Revert the split afterwards: the per-letter masks are only needed while animating.
  letters.at(-1)?.finished.then(() => split.revert(), () => {});
  [...document.querySelectorAll(".hero [data-reveal], .hero__now:not([hidden])")].forEach((el, i) =>
    rise(el, "translateY(24px)", { duration: 900, delay: 500 + i * 80 }));
  rise($(".header"), "translateY(-20px)", { duration: 800, delay: 500 });
}

/** The scene is ready: fade it in, drop the progress bar and unlock scrolling. */
function showWorld() {
  document.documentElement.classList.add("world-ready");
  document.body.classList.remove("is-loading");
  const bar = $("[data-loader]");
  bar.classList.add("is-done");
  setTimeout(() => bar.remove(), 500);
  rise($(".hero__scroll"), "translateY(24px)", { duration: 900 });
}

function sectionReveals() {
  for (const heading of document.querySelectorAll("section:not(.hero) [data-split]")) {
    const split = unclip(SplitText.create(heading, { type: "words,chars", mask: "chars" }));
    gsap.from(split.chars, {
      yPercent: 110,
      duration: 1,
      stagger: 0.025,
      ease: "expo.out",
      scrollTrigger: { trigger: heading, start: "top 85%", once: true },
      onComplete: () => split.revert(),
    });
  }
  // Nearly transparent rather than hidden: a hidden panel is never painted ahead of time, so
  // its first paint (photos, shadows) all landed in one frame as it appeared.
  gsap.from(".projects__panel", {
    y: 80,
    opacity: 0.01,
    duration: 1.2,
    ease: "expo.out",
    scrollTrigger: { trigger: ".projects", start: "top 70%" },
  });
  // Animate the wrappers, not the pills: the pills have their own CSS transform
  // transition (hover lift), which fights a GSAP transform and can leave them offset.
  gsap.from(".contact__email, .contact__links, .arcade", {
    y: 40,
    opacity: 0.01,
    duration: 1,
    stagger: 0.08,
    ease: "expo.out",
    scrollTrigger: { trigger: ".contact", start: "top 60%" },
  });
}

// ---------- Experience progress & card ----------

/** Clickable timeline: one dot per role, in chapter order (the return flight is the last). */
function buildTimeline(onSelect) {
  const items = climb.map((job) => ({
    label: job.company,
    sub: job.title,
    year: `'${job.start.slice(2, 4)}`,
  }));
  return createTimeline($("[data-timeline]"), items, { onSelect });
}
function createCard() {
  const card = $("[data-stop-card]");
  const fields = Object.fromEntries([...card.querySelectorAll("[data-card]")].map((el) => [el.dataset.card, el]));
  let shown = -2;
  return function show(index) {
    if (index === shown) return;
    shown = index;
    if (index < 0) {
      gsap.killTweensOf(card);
      gsap.to(card, { autoAlpha: 0, y: 20, duration: 0.3, ease: "power2.out" });
      return;
    }
    const job = climb[index];
    // Kill any in-flight swap first, so quick changes never stack up and flicker.
    gsap.killTweensOf(card);
    gsap.timeline()
      .to(card, { autoAlpha: 0, y: -12, duration: 0.18, ease: "power2.in" })
      .add(() => {
        fields.index.textContent = `${String(index + 1).padStart(2, "0")} / ${String(climb.length).padStart(2, "0")}`;
        fields.badge.hidden = !isCurrent(job);
        setLogo(fields.logo, job);
        fields.company.textContent = job.company;
        fields.title.textContent = job.title;
        fields.meta.textContent = [job.tag, job.team].filter(Boolean).join(" · ");
        fields.meta.hidden = !fields.meta.textContent;
        fields.dates.textContent = dateText(job);
      })
      .fromTo(card, { y: 24 }, { autoAlpha: 1, y: 0, duration: 0.5, ease: "expo.out" });
  };
}

function createPins(world, scrollToStop) {
  const layer = $("[data-pins]");
  const stopPins = world.stationPoints.map((point, i) => {
    const pin = document.createElement("button");
    pin.type = "button";
    pin.className = "pin";
    pin.tabIndex = -1;
    pin.innerHTML = `<span class="pin__dot">${i + 1}</span><span class="pin__label"></span>`;
    pin.querySelector(".pin__label").textContent = climb[i].company;
    pin.addEventListener("click", () => scrollToStop(i));
    layer.append(pin);
    return { pin, point };
  });

  const projectsPin = document.createElement("button");
  projectsPin.type = "button";
  projectsPin.className = "pin pin--peak pin--projects";
  projectsPin.innerHTML = `<span class="pin__flag"></span><span class="pin__label">Projects<small>Next peak →</small></span>`;
  projectsPin.addEventListener("click", () => document.getElementById("projects").scrollIntoView());
  layer.append(projectsPin);

  function place(element, point, opacity) {
    const p = world.project(point);
    const show = p.visible && opacity > 0.01;
    element.style.opacity = show ? String(opacity) : "0";
    element.style.pointerEvents = show && opacity > 0.5 ? "auto" : "none";
    if (show) element.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
  }

  return ({ hero, pinActive: active, focus, roles, projects, contact }) => {
    const inTrip = Math.min(1, hero * 1.4) * (1 - roles) * (1 - projects) * (1 - contact);
    stopPins.forEach(({ pin, point }, i) => {
      pin.classList.toggle("is-active", i === active);
      pin.classList.toggle("is-passed", i < active);
      // Pins crowd a close-up; keep only the current one when the camera is near the car.
      const near = focus > 0.6 && i !== active;
      place(pin, point, inTrip * (near ? 0 : 1));
    });
    // Only shown while the Projects section frames its peak, so it never collides with
    // the landing title or the contact text.
    place(projectsPin, world.projectsPeak, projects * (1 - contact));
  };
}

// ---------- Scroll -> world state ----------

function readScroll(world, sections) {
  const vh = window.innerHeight;
  const heroBox = sections.hero.getBoundingClientRect();
  const expBox = sections.experience.getBoundingClientRect();
  const projBox = sections.projects.getBoundingClientRect();
  const rolesBox = sections.roles.getBoundingClientRect();
  const contactBox = sections.contact.getBoundingClientRect();

  const hero = Math.min(1, Math.max(0, -heroBox.top / (heroBox.height * 0.85)));
  const expProgress = Math.min(1, Math.max(0, -expBox.top / (expBox.height - vh)));

  // Each role is a chapter: drive to the stop, then hold there while the card reads.
  // A return flight, when there is one, is one more chapter after the summit.
  const n = world.stations.length;
  const units = expProgress * CHAPTERS;
  const chapter = Math.min(n - 1, Math.floor(units));
  const drive = Math.min(1, (units - chapter) / DRIVE_SHARE);
  const ease = (x) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
  const from = chapter === 0 ? 0 : world.stations[chapter - 1];
  const to = world.stations[chapter];
  const flight = world.hasFlight ? ease(Math.min(1, Math.max(0, (units - n) / FLIGHT_SHARE))) : 0;

  return {
    hero,
    trip: units >= n ? 1 : from + (to - from) * ease(drive),
    flight,
    atSummit: units >= n - 0.15 && flight === 0,
    roles: Math.min(1, Math.max(0, (vh - rolesBox.top) / vh)),
    projects: Math.min(1, Math.max(0, (vh - projBox.top) / vh)),
    contact: Math.min(1, Math.max(0, (vh - contactBox.top) / vh)),
    stageVisible: expBox.top < vh * 0.5 && expBox.bottom > vh * 0.5,
  };
}

/**
 * The Summit Run card at the end of the page. The game reuses the loaded 3D world, so it
 * only needs its own small module: fetched once the visitor scrolls near the end, so
 * Play starts at once, and never fetched by visitors who don't get there.
 */
function initGame(world, lenis) {
  const card = $("[data-arcade]");
  const play = $("[data-play]");
  const cameo = (id) => climb.find((job) => job.id === id)?.cameo;
  const models = { lfa: cameo("toyota"), model3: cameo("tesla-project-management") };
  if (!models.lfa || !models.model3 || !world.play) return;
  card.hidden = false;
  const status = $("[data-arcade-status]");
  let game = null;
  let turntable = null;
  // A failed download is retried on the next tap rather than remembered.
  const load = () => (game ??= import("./game/race.js").catch((error) => {
    game = null;
    throw error;
  }));
  // The spinning Miata preview: its own small renderer, drawing only while on screen.
  // Computers build it now, while scrolling is still locked (a WebGL context created mid-scroll
  // stalls a frame); phones only near the card, to spare their little graphics memory.
  const buildPreview = () => import("./ui/turntable.js").then(({ createTurntable }) => {
    turntable = createTurntable($("[data-arcade-preview]"), world.play.car.object, {
      reducedMotion,
      paused: () => document.documentElement.classList.contains("is-playing"),
    });
  }).catch((error) => console.warn("Summit Run preview unavailable.", error));
  const phone = coarsePointer;
  if (!phone) buildPreview();
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    load().catch(() => {});
    if (phone) buildPreview();
    observer.disconnect();
  }, { rootMargin: "100% 0px" });
  observer.observe(card);
  $("[data-arcade-preview]").addEventListener("click", () => play.click());
  play.addEventListener("click", async () => {
    play.disabled = true;
    status.textContent = "";
    try {
      const { startGame } = await load();
      play.disabled = false; // so focus can return to it when the game closes
      await startGame({ world, lenis, stops: climb.slice(0, roadStops), models, returnFocus: play });
      turntable?.wake();
    } catch (error) {
      play.disabled = false;
      status.textContent = "The race couldn't start. Check your connection and try again.";
      console.error("Summit Run failed to start.", error);
    }
  });
}

/**
 * Shares of the screen the page covers over a stop shot: the header above, the job
 * card beside (wide layouts) or below (stacked layouts), and the timeline bar below.
 * The 3D view frames each stop's car and cameo in what's left.
 */
function frameCover() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  // Measured against the sticky stage (one screen tall), wherever the page is scrolled.
  const stage = $(".stage").getBoundingClientRect();
  const card = $("[data-stop-card]").getBoundingClientRect();
  const bar = $("[data-timeline]").getBoundingClientRect();
  if (!stage.height || !card.width || !bar.width) return {};
  const cardTop = card.top - stage.top;
  const stacked = cardTop > h * 0.45; // the card sits under the scene, not beside it
  return {
    top: $(".header").getBoundingClientRect().bottom / h,
    left: stacked ? 0 : card.right / w,
    bottom: Math.min(bar.top - stage.top, stacked ? cardTop : h) / h,
  };
}

/**
 * Camera closeness and the active stop come from where the car actually is
 * (it trails the scroll while driving), so cards and shots never get ahead of it.
 */
function followCar(world, shown) {
  const stations = world.stations;
  const flown = world.shownFlight();
  if (flown > 0) {
    // In the air: no card; once landed, the earlier stop shows the latest role.
    const landed = flown >= 0.999;
    return { focus: 1, active: landed ? climb.length - 1 : -1, pinActive: landed ? returnTo : -1, progress: stations.length - 1 + flown };
  }
  let k = stations.findIndex((t) => shown <= t + 1e-4);
  if (k === -1) k = stations.length - 1;
  const from = k === 0 ? 0 : stations[k - 1];
  const f = Math.min(1, Math.max(0, (shown - from) / (stations[k] - from || 1)));
  const arrived = Math.abs(shown - stations[k]) < 0.0012;
  return { focus: 1 - 0.92 * Math.sin(Math.PI * f), active: arrived ? k : -1, pinActive: arrived ? k : -1, progress: Math.max(0, k - 1 + f) };
}
/**
 * Fetches and decodes the project cards' photos while the visitor is still on the mountain,
 * a few at a time in idle moments, so the panel's first paint has nothing left to decode.
 */
function warmProjectImages() {
  const queue = [...document.querySelectorAll('#projects img[loading="lazy"]')];
  const idle = window.requestIdleCallback ?? ((fn) => setTimeout(fn, 200));
  const next = () => {
    const batch = queue.splice(0, 3);
    if (!batch.length) return;
    Promise.all(batch.map((img) => {
      img.loading = "eager";
      return img.decode().catch(() => {});
    })).then(() => idle(next, { timeout: 2000 }));
  };
  setTimeout(() => idle(next, { timeout: 2000 }), 1500); // after the intro animation
}

// ---------- Boot ----------

async function boot() {
  // Ask for the heading fonts now, so they download alongside the 3D scene instead of after it.
  const headingFonts = Promise.all([document.fonts.load('800 1em "Inter Tight"'), document.fonts.load('600 1em "Inter Tight"')]).then(() => document.fonts.ready);
  // The intro always starts at the top, with the wide shot of the mountain.
  if (!location.hash) {
    history.scrollRestoration = "manual";
    window.scrollTo(0, 0);
  }
  renderJobList();
  renderCurrently();
  startAnalytics();
  renderProjects($("#projects"));
  initCopyEmail();

  const lenis = reducedMotion ? null : new Lenis({ lerp: 0.12, wheelMultiplier: 1, touchMultiplier: 1 });
  if (lenis) {
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add((time) => lenis.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);
    lenis.stop();
  }

  // Header links glide to their section once the scene is up; until then they do nothing
  // (a native jump would land in a page that can't scroll yet).
  const holdLinks = (event) => {
    if (document.body.classList.contains("is-loading") && event.target.closest?.('a[href^="#"]')) event.preventDefault();
  };
  document.addEventListener("click", holdLinks, true);
  // Split headings only once the web fonts are in, so letters are measured in the real font
  // (capped so a slow font never holds the intro). fonts.ready alone can resolve before the
  // heading weights have even been requested.
  Promise.race([headingFonts.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1500))]).then(playIntro);

  const canvas = $("[data-scene]");
  const loaderTicker = () => loader.tick();
  gsap.ticker.add(loaderTicker);

  let world = null;
  // Integrated graphics: lighter scene settings, and no live blur behind the big panels (CSS).
  const lowPower = !isSmall && lowPowerGpu();
  document.documentElement.classList.toggle("low-power", lowPower);
  try {
    if (!canvas.getContext("webgl2")) throw new Error("WebGL2 unavailable");
    const { createWorld } = await import("./scene/world.js");
    world = await createWorld({
      canvas,
      stopCount: roadStops,
      returnTo,
      // What stands beside the road at each stop: a model, or a basecamp with the logo.
      cameos: climb.slice(0, roadStops).map((job) => ({ model: job.cameo, logo: job.logo })),
      returnCameo: returnTo >= 0 ? climb[climb.length - 1].cameo ?? null : null,
      frameCover,
      quality: isSmall
        ? { segments: 200, shadowSize: 2048, pixelRatio: Math.min(window.devicePixelRatio, 1.5), snow: 900, minPixelRatio: 0.6 }
        : lowPower
          ? { segments: 260, shadowSize: 2048, pixelRatio: Math.min(window.devicePixelRatio, 1), snow: 1100, hardShadows: true, minPixelRatio: 0.5 }
          : { segments: 320, shadowSize: 4096, pixelRatio: Math.min(window.devicePixelRatio, 1.5), snow: 1600 },
      onProgress: (fraction, label) => loader.set(fraction * 0.95, label),
    });
  } catch (error) {
    console.error(error);
    document.documentElement.classList.add("no-webgl");
  }

  loader.set(1, "Ready");
  gsap.ticker.remove(loaderTicker);
  loader.shown = 1;
  loader.tick();
  // Section headings split in the real font too.
  await Promise.race([headingFonts.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1500))]);
  // Before the scene shows, so its preview's WebGL setup happens while scrolling is still locked.
  if (world) initGame(world, lenis);
  showWorld();
  document.removeEventListener("click", holdLinks, true);
  sectionReveals();
  warmProjectImages();
  lenis?.start();

  if (!world) return;
  document.documentElement.classList.add("has-world");
  if (new URLSearchParams(location.search).has("debug")) Object.assign(window, { __world: world, __lenis: lenis });

  const sections = {
    hero: $(".hero"),
    experience: $("[data-experience]"),
    projects: $("#projects"),
    contact: $("#contact"),
  };
  sections.roles = $("#roles");
  sections.experience.style.setProperty("--chapters", String(CHAPTERS));

  const showCard = createCard();
  renderRoles($("[data-roles]"), [...climb].reverse(), { setLogo, dateText, isCurrent });

  // ---------- Scroll rest points & snapping ----------
  // Layout position, not on-screen position: entrance animations (the projects panel slides
  // up 80px) must not move a rest point while they run.
  const pageY = (el) => {
    let y = 0;
    for (let node = el; node; node = node.offsetParent) y += node.offsetTop;
    return y;
  };
  /** scrollY where chapter i (a role, or the return flight) is parked and readable. */
  const chapterPoint = (i) => {
    const total = sections.experience.offsetHeight - window.innerHeight;
    const flightChapter = flightChapters && i === climb.length - 1;
    const units = flightChapter ? roadStops + FLIGHT_SHARE + 0.15 : i + DRIVE_SHARE + (1 - DRIVE_SHARE) / 2;
    return pageY(sections.experience) + (units / CHAPTERS) * total;
  };
  /** Centre a panel in the viewport, or, if it is taller, align its top just under the header. */
  const headerClearance = () => $(".header").offsetHeight + 12;
  const centred = (el) => pageY(el) - Math.max(headerClearance(), (window.innerHeight - el.offsetHeight) / 2);
  /** Heading + table as one block, centred in the space under the header (top-aligned if taller). */
  const rolesPoint = () => {
    const head = $(".roles__head");
    const roles = $("[data-roles]");
    const block = pageY(roles) + roles.offsetHeight - pageY(head);
    const room = window.innerHeight - headerClearance();
    return pageY(head) - headerClearance() - Math.max(0, (room - block) / 2);
  };
  const getPoints = () => [
    0,
    ...climb.map((_, i) => chapterPoint(i)),
    rolesPoint(),
    centred($(".projects__panel")),
    document.documentElement.scrollHeight - window.innerHeight,
  ];
  // Touch devices scroll natively; Lenis only smooths wheel and trackpad input.
  const snapper = createSnapper({
    lenis: coarsePointer ? null : lenis,
    getPoints,
    // Off while a dialog is open or the game is running (__noSnap: ?debug testing).
    isEnabled: () => !document.querySelector("dialog[open]") && !document.documentElement.classList.contains("is-playing") && !window.__noSnap,
    // A panel taller than the room under the header scrolls freely from its top to its bottom.
    getFreeRanges: () => {
      const tall = (top, height) => {
        const from = top - headerClearance();
        const to = top + height + 16 - window.innerHeight;
        return to > from ? [from, to] : null;
      };
      const head = $(".roles__head");
      const roles = $("[data-roles]");
      const panel = $(".projects__panel");
      return [tall(pageY(head), pageY(roles) + roles.offsetHeight - pageY(head)), tall(pageY(panel), panel.offsetHeight)].filter(Boolean);
    },
  });
  if (new URLSearchParams(location.search).has("debug")) window.__snapPoints = getPoints;
  const goToChapter = (i) => snapper.snapTo(chapterPoint(i));
  // Header links (and "Say hi") glide to their section instead of jumping.
  const destinations = {
    top: () => 0,
    // Straight to the "Every stop" summary; the climb is still there by scrolling up.
    experience: () => rolesPoint(),
    projects: () => centred($(".projects__panel")),
    contact: () => document.documentElement.scrollHeight - window.innerHeight,
  };
  for (const link of document.querySelectorAll("[data-go]")) {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      snapper.snapTo(destinations[link.dataset.go]());
    });
  }
  const timeline = buildTimeline(goToChapter);
  const placePins = createPins(world, goToChapter);
  const navLinks = [...document.querySelectorAll("[data-nav]")];
  // Stop shots frame around the job card and timeline, which are laid out only now.
  world.resize();
  headingFonts.catch(() => {}).then(() => world.resize());


  window.addEventListener("resize", () => world.resize());
  window.addEventListener("pointermove", (event) => {
    world.state.pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
    world.state.pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
  });

  let last = performance.now();
  let summitBlend = 0;
  let halfRate = false;
  gsap.ticker.add(() => {
    const now = performance.now();
    // A full-screen photo viewer hides the scene: stop drawing it (and re-blurring the
    // backdrop behind the viewer) until it closes.
    if (document.querySelector("dialog.spread[open], dialog.lightbox[open]")) {
      last = now;
      return;
    }
    // On integrated graphics, parked on the projects panel (the camera still, only snow and
    // clouds drifting behind it), the scene redraws every other frame: the live arm and the
    // panels in front get the GPU time instead.
    const parked = lowPower && world.state.projects > 0.98 && world.state.contact < 0.02 && Math.abs(lenis?.velocity ?? 0) < 0.01;
    halfRate = parked && !halfRate;
    if (halfRate) return;
    const elapsed = (now - last) / 1000;
    const dt = Math.min(0.05, elapsed);
    last = now;

    // ?debug: set window.__freeze = { hero, trip, ... } to hold a scroll state.
    const s = window.__freeze ? { ...readScroll(world, sections), stageVisible: true, ...window.__freeze } : readScroll(world, sections);
    const follow = followCar(world, world.shownTrip());
    s.active = follow.active;
    s.pinActive = follow.pinActive;
    s.focus = follow.focus;
    const summit = s.atSummit && world.shownTrip() > 0.999 && world.shownFlight() === 0 ? 1 : 0;
    summitBlend += (summit - summitBlend) * Math.min(1, dt * 1.5);
    Object.assign(world.state, {
      hero: s.hero,
      trip: s.trip,
      flight: s.flight ?? 0,
      focus: s.focus,
      summit: summitBlend,
      overview: (s.roles ?? 0) * (1 - s.projects),
      projects: s.projects,
      contact: s.contact,
    });
    // The car uses real elapsed time, so a slow frame rate never slows the drive itself.
    world.update(dt, { reducedMotion, driveDt: Math.min(0.25, elapsed), instant: Boolean(window.__instantDrive), adapt: !parked });
    timeline.update(follow.progress, s.active);
    showCard(s.stageVisible ? s.active : -1);
    placePins(s);
    document.body.classList.toggle("in-trip", s.stageVisible);
    const current = s.contact > 0.5 ? "#contact" : s.projects > 0.5 ? "#projects" : s.hero > 0.6 ? "#experience" : "";
    navLinks.forEach((link) => link.classList.toggle("is-current", link.getAttribute("href") === current));
  });
}

boot();
