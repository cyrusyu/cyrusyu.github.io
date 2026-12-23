import gsap from "gsap";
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
import { settle, settled, stir, whenQuiet } from "./ui/quiet.js";
import { createFilm } from "./film/film.js";

gsap.registerPlugin(SplitText);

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
const DOZE_AFTER = 60e3; // ms without any input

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
 * Integrated laptop graphics (Intel UHD / Iris and the like) get the film at no more than
 * full HD, no live blur behind the big panels, and Summit Run with lighter settings.
 * Browsers that hide the GPU name get the normal settings.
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

// ---------- Intro ----------

const EXPO_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";
const POWER3_OUT = "cubic-bezier(0.215, 0.61, 0.355, 1)";
/** Slides an element in from an offset (Web Animations: runs on the compositor). */
const rise = (el, from, { duration, delay = 0, easing = POWER3_OUT, fade = true }) =>
  el.animate([{ transform: from, ...(fade && { opacity: 0 }) }, { transform: "none", ...(fade && { opacity: 1 }) }], { duration, delay, easing, fill: "backwards" });

/**
 * The intro: the name rises letter by letter, then the rest of the hero and the header.
 * It uses Web Animations, which run on the compositor, so the page's own start-up work cannot
 * make it stutter.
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
  rise($(".hero__scroll"), "translateY(24px)", { duration: 900, delay: 700 });
}

/** Runs `play` once, when the top of `el` has come up to `share` of the way down the screen. */
function whenReached(el, share, play) {
  const watch = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting || entry.boundingClientRect.top < 0)) return;
    watch.disconnect();
    play();
  }, { rootMargin: `0px 0px ${Math.round((share - 1) * 100)}% 0px` });
  watch.observe(el);
}
/**
 * The sections' entrances. Like the intro they run on the compositor. Until their turn they wait at their start in
 * plain styles: an animation held there would keep a layer of its own for every letter, all the way up the climb.
 */
function sectionReveals() {
  const wait = (el, styles) => {
    Object.assign(el.style, styles);
    return () => Object.keys(styles).forEach((name) => (el.style[name] = ""));
  };
  for (const heading of document.querySelectorAll("section:not(.hero) [data-split]")) {
    const split = unclip(SplitText.create(heading, { type: "words,chars", mask: "chars" }));
    const ready = split.chars.map((char) => wait(char, { transform: "translateY(110%)" }));
    whenReached(heading, 0.85, () => {
      const letters = split.chars.map((char, i) => rise(char, "translateY(110%)", { duration: 1000, delay: i * 25, easing: EXPO_OUT, fade: false }));
      ready.forEach((go) => go());
      letters.at(-1)?.finished.then(() => split.revert(), () => {});
    });
  }
  // Nearly transparent rather than hidden: a hidden panel is never painted ahead of time, so
  // its first paint (photos, shadows) all landed in one frame as it appeared.
  const enter = (el, from, duration, delay = 0) => {
    const go = wait(el, { transform: `translateY(${from}px)`, opacity: "0.01" });
    return () => {
      el.animate([{ transform: `translateY(${from}px)`, opacity: 0.01 }, { transform: "none", opacity: 1 }], { duration, delay, easing: EXPO_OUT, fill: "backwards" });
      go();
    };
  };
  const panel = enter($(".projects__panel"), 80, 1200);
  whenReached($(".projects"), 0.7, panel);
  // The wrappers, not the pills: those have a transform of their own on hover.
  const contact = [...document.querySelectorAll(".contact__email, .contact__links, .arcade")].map((el, i) => enter(el, 40, 1000, i * 80));
  whenReached($(".contact"), 0.6, () => contact.forEach((go) => go()));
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

// ---------- Scroll -> film ----------

/**
 * Where the page is, and the film frame that belongs there. The film's pieces run: landing to
 * the first stop, stop to stop, the return flight, then the recap, projects and contact shots.
 * Layout is measured only when it changes (`measure`), never while scrolling.
 */
function createGuide(film, sections, pageY, getRests, getClimb) {
  const rests = film.rests;
  const flightPiece = flightChapters ? roadStops : -1;
  const recap = roadStops + flightChapters; // the piece that leads to the recap
  let m = null;
  function measure() {
    const vh = window.innerHeight;
    const box = (el) => ({ top: pageY(el), height: el.offsetHeight });
    const exp = box(sections.experience);
    const chapter = (exp.height - vh) / CHAPTERS;
    const end = document.documentElement.scrollHeight - vh;
    const rolesTop = pageY(sections.roles);
    const projectsTop = pageY(sections.projects);
    const contactTop = pageY(sections.contact);
    // [scroll where a piece of film starts, where it ends], in order.
    const spans = Array.from({ length: roadStops }, (_, i) => [exp.top + i * chapter, exp.top + (i + DRIVE_SHARE) * chapter]);
    spans[0][0] = 0;
    if (flightPiece >= 0) spans.push([exp.top + roadStops * chapter, exp.top + (roadStops + FLIGHT_SHARE) * chapter]);
    spans.push([rolesTop - vh, rolesTop - vh * 0.08], [projectsTop - vh, projectsTop - vh * 0.08], [contactTop - vh, Math.max(contactTop - vh + 1, Math.min(contactTop, end) - vh * 0.04)]);
    // The film stands still for as long as the recap or the projects are being read.
    getRests().forEach((y, i) => {
      const next = spans[recap + 1 + i];
      next[0] = Math.min(Math.max(next[0], y), next[1] - vh * 0.3);
    });
    // The card and timeline come and go in place, while the stage is pinned, so they never ride up
    // the screen over the landing or the recap.
    const [first, last] = getClimb();
    const hud = [exp.top + (first - exp.top) * 0.2, exp.top + (first - exp.top) * 0.75, last + vh * 0.06, last + Math.min(vh * 0.4, exp.top + exp.height - vh - last - 2)];
    m = { vh, hud, hero: sections.hero.offsetHeight, spans };
  }
  const share = (span, y) => Math.min(1, Math.max(0, (y - span[0]) / (span[1] - span[0])));
  return {
    measure,
    /** The film frame for a scroll position. */
    frameAt: (y) => m.spans.reduce((frame, span, i) => frame + share(span, y) * (rests[i + 1] - rests[i]), 0),
    read(y) {
      const { hud, hero, spans } = m;
      return {
        hero: Math.min(1, Math.max(0, y / (hero * 0.85))),
        roles: share(spans[recap], y),
        projects: share(spans[recap + 1], y),
        contact: share(spans[recap + 2], y),
        hud: Math.min(share([hud[0], hud[1]], y), 1 - share([hud[2], hud[3]], y)),
      };
    },
  };
}

/**
 * The active stop comes from where the film actually is (it trails the scroll while driving),
 * so the card and the timeline never get ahead of the car.
 */
function followCar(film) {
  const { rests, frame } = film;
  let i = 1;
  while (i < roadStops + flightChapters && frame > rests[i]) i += 1;
  const f = Math.min(1, Math.max(0, (frame - rests[i - 1]) / (rests[i] - rests[i - 1])));
  const near = rests.findIndex((r) => Math.abs(frame - r) < (film.still ? 40 : 7));
  const active = near >= 1 && near <= roadStops + flightChapters ? near - 1 : -1;
  return { active, progress: i === 1 ? 0 : i - 2 + f * f * (3 - 2 * f) };
}

/**
 * Summit Run is the only part of the page that needs the live 3D world, so the world is built
 * when someone presses Play and never by visitors who don't. Its files are fetched ahead of
 * time once the card is near, so Play has little left to wait for.
 */
function initGame({ film, lenis, lowPower, awake }) {
  const card = $("[data-arcade]");
  const play = $("[data-play]");
  const cameo = (id) => climb.find((job) => job.id === id)?.cameo;
  const models = { lfa: cameo("toyota"), model3: cameo("tesla-project-management") };
  if (!models.lfa || !models.model3 || !("WebGL2RenderingContext" in window)) return null;
  card.hidden = false;
  const status = $("[data-arcade-status]");
  const running = { world: null, playing: false };
  let turntable = null;
  let building = null;
  const buildWorld = () => (building ??= (async () => {
    const canvas = $("[data-scene]");
    const { createWorld } = await import("./scene/world.js");
    const world = await createWorld({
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
      onProgress: (fraction) => (status.textContent = `Setting up the mountain… ${Math.round(fraction * 100)}%`),
    });
    Object.assign(world.state, { hero: 1, trip: 1, flight: flightChapters, focus: 1, projects: 1, contact: 1 });
    running.world = world;
    if (new URLSearchParams(location.search).has("debug")) window.__world = world;
    return world;
  })().catch((error) => {
    building = null; // a failed download is retried on the next tap rather than remembered
    throw error;
  }));
  /** Phones give a page little graphics memory: hand the world's back when the game closes. */
  const dropWorld = () => {
    const canvas = $("[data-scene]");
    canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
    canvas.replaceWith(Object.assign(canvas.cloneNode(), { width: 1, height: 1 }));
    running.world = null;
    building = null;
  };
  // The spinning Miata: its own small renderer, drawing only while on screen. Built in a still
  // moment, because setting up a 3D view in the middle of a scroll holds up a frame.
  const buildPreview = async () => {
    const [{ createTurntable }, { createCar }] = await Promise.all([import("./ui/turntable.js"), import("./scene/car.js")]);
    const car = await createCar();
    turntable = await createTurntable($("[data-arcade-preview]"), car.object, {
      reducedMotion,
      paused: () => ["is-playing", "is-dozing"].some((name) => document.documentElement.classList.contains(name)),
    });
  };
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    whenQuiet(buildPreview);
    for (const file of ["./game/race.js", "./scene/world.js"]) whenQuiet(() => import(file));
    whenQuiet(() => Promise.all(["assets/terrain/terrain.png", models.lfa.model, models.model3.model].filter(Boolean).map((url) => fetch(url, { priority: "low" }).then((r) => r.blob()))));
  }, { rootMargin: "150% 0px" }); // from the Projects panel on, so the car is there before the visitor is
  observer.observe(card);
  $("[data-arcade-preview]").addEventListener("click", () => play.click());
  play.addEventListener("click", async () => {
    play.disabled = true;
    status.textContent = "Setting up the mountain…";
    try {
      const [{ startGame }, world] = await Promise.all([import("./game/race.js"), buildWorld()]);
      status.textContent = "";
      play.disabled = false; // so focus can return to it when the game closes
      running.playing = true;
      awake();
      film.sleep();
      document.documentElement.classList.add("has-world");
      world.resize();
      await startGame({ world, lenis, stops: climb.slice(0, roadStops), models, returnFocus: play });
    } catch (error) {
      play.disabled = false;
      status.textContent = "The race couldn't start. Check your connection and try again.";
      console.error("Summit Run failed to start.", error);
    }
    if (!running.playing) return;
    running.playing = false;
    document.documentElement.classList.remove("has-world");
    film.wake();
    awake();
    if (coarsePointer) dropWorld();
    turntable?.wake();
  });
  return running;
}

/**
 * Shares of the screen the page covers over a stop shot: the header above, the job
 * card beside (wide layouts) or below (stacked layouts), and the timeline bar below.
 * The film is framed so each stop's car and its companion sit in what's left.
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
 * iPhones: Safari draws nothing fixed behind its bottom bar, so the page's own colour shows there, under the film.
 * It follows the film: one colour for each stop, between those of the picture's top and bottom edges (Safari may use
 * it behind the clock as well), and the film's last strip melts into it (.film-edge).
 */
const EDGES = [[138,147,166],[182,183,186],[138,145,160],[157,158,163],[152,147,147],[131,133,142],[95,102,123],[122,136,163],[105,123,154],[174,176,181],[137,144,159],[82,99,131],[110,127,164]];
function createEdge(rests) {
  if (!CSS.supports("-webkit-touch-callout", "none")) return () => {};
  const strip = $("[data-film-edge]");
  const tint = $('meta[name="theme-color"]');
  let shown = "";
  let at = -1e9;
  return (frame, now) => {
    if (now - at < 100) return; // small steps, a few a second: nothing to repaint in between
    at = now;
    let i = rests.length - 2;
    while (i > 0 && frame < rests[i]) i -= 1;
    const share = Math.min(1, Math.max(0, (frame - rests[i]) / (rests[i + 1] - rests[i])));
    const colour = `rgb(${EDGES[i].map((v, k) => Math.round(v + (EDGES[i + 1][k] - v) * share)).join(", ")})`;
    if (colour === shown) return;
    shown = colour;
    document.body.style.background = strip.style.backgroundColor = tint.content = colour;
  };
}

/**
 * Fetches and decodes the project cards' photos while the visitor is still on the mountain,
 * a few at a time in still moments, so the panel's first paint has nothing left to decode.
 */
function warmProjectImages() {
  const queue = [...document.querySelectorAll('#projects img[loading="lazy"]')];
  const next = () => {
    const batch = queue.splice(0, 3);
    if (!batch.length) return;
    Promise.all(batch.map((img) => {
      img.loading = "eager";
      return img.decode().catch(() => {});
    })).then(() => whenQuiet(next));
  };
  settled.then(() => whenQuiet(next));
}

// ---------- Boot ----------

async function boot() {
  // Ask for the heading fonts now, so they download alongside the film instead of after it.
  const fontSheet = $("[data-fonts]");
  const headingFonts = new Promise((resolve) => {
    if (!fontSheet || fontSheet.media === "all") return resolve();
    fontSheet.addEventListener("load", resolve);
    fontSheet.addEventListener("error", resolve);
  }).then(() => Promise.all([document.fonts.load('800 1em "Inter Tight"'), document.fonts.load('600 1em "Inter Tight"')])).then(() => document.fonts.ready);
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

  let snapper = null;
  const lenis = reducedMotion ? null : new Lenis({ lerp: 0.12, wheelMultiplier: 1, touchMultiplier: 1, virtualScroll: (input) => snapper?.onWheel(input) ?? true });
  if (lenis) {
    gsap.ticker.add((time) => lenis.raf(time * 1000));
    gsap.ticker.lagSmoothing(0);
  }
  // The page's clock stops once nothing moves (see the end of boot), and starts again before anything can.
  let asleep = false;
  let restful = 0; // seconds that nothing has moved
  const awake = () => {
    restful = 0;
    if (!asleep) return;
    asleep = false;
    gsap.ticker.wake();
  };
  for (const type of ["wheel", "scroll", "touchstart", "touchmove", "pointerdown", "pointerup", "click", "keydown", "resize", "focus", "hashchange"])
    window.addEventListener(type, awake, { capture: true, passive: true });
  document.addEventListener("visibilitychange", awake);
  if (lenis) {
    const scrollTo = lenis.scrollTo.bind(lenis);
    lenis.scrollTo = (...args) => {
      awake();
      return scrollTo(...args);
    };
  }

  // Split headings only once the web fonts are in, so letters are measured in the real font
  // (capped so a slow font never holds the intro). fonts.ready alone can resolve before the
  // heading weights have even been requested.
  Promise.race([headingFonts.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1500))]).then(playIntro);

  // Integrated graphics: no live blur behind the big panels (CSS), and lighter settings.
  const lowPower = !isSmall && lowPowerGpu();
  document.documentElement.classList.toggle("low-power", lowPower);
  const link = navigator.connection ?? {};
  const weak = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 4;
  const version = new URL(import.meta.url).searchParams.get("v") ?? "0"; // same release as this module
  const index = await (await fetch(`assets/film/index.json?v=${version}`)).json();
  const film = createFilm({
    canvas: $("[data-film]"),
    stills: $("[data-film-still]"),
    index,
    base: "assets/film/",
    version,
    cover: frameCover,
    still: reducedMotion || Boolean(link.saveData),
    light: weak || /2g/.test(link.effectiveType ?? ""),
    fullHd: lowPower || isSmall || coarsePointer,
    snow: !reducedMotion,
  });
  // Section headings split in the real font too.
  Promise.race([headingFonts.catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1500))]).then(sectionReveals);
  warmProjectImages();
  // The rest of the site loads after the film's first two pieces, so nothing competes with the first scroll.
  const began = performance.now();
  const watch = setInterval(() => {
    const [first, second] = film.stats.loaded ?? ["ready", "ready"];
    if ((first !== "ready" || second !== "ready") && performance.now() - began < 20000) return;
    clearInterval(watch);
    settle();
  }, 250);
  const game = initGame({ film, lenis, lowPower, awake });
  if (new URLSearchParams(location.search).has("debug")) Object.assign(window, { __film: film, __lenis: lenis, __game: game });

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
  /** The recap and the projects, when taller than the room under the header, scroll freely from top to bottom. */
  const freeRanges = () => {
    const tall = (top, height) => {
      const from = top - headerClearance();
      const to = top + height + 16 - window.innerHeight;
      return to > from ? [from, to] : null;
    };
    const head = $(".roles__head");
    const roles = $("[data-roles]");
    const panel = $(".projects__panel");
    return [tall(pageY(head), pageY(roles) + roles.offsetHeight - pageY(head)), tall(pageY(panel), panel.offsetHeight)];
  };
  // Touch devices scroll natively; Lenis only smooths wheel and trackpad input.
  snapper = createSnapper({
    lenis: coarsePointer ? null : lenis,
    getRests: () => {
      const tall = freeRanges();
      return getPoints().map((y, i) => tall[i - climb.length - 1] ?? [y, y]);
    },
    // Off while a dialog is open or the game is running (__noSnap: ?debug testing).
    isEnabled: () => !document.querySelector("dialog[open]") && !document.documentElement.classList.contains("is-playing") && !window.__noSnap,
  });
  if (new URLSearchParams(location.search).has("debug")) window.__snapPoints = getPoints;
  const guide = createGuide(film, sections, pageY, () => {
    const [recap, projects] = freeRanges();
    return [recap?.[1] ?? rolesPoint(), projects?.[1] ?? centred($(".projects__panel"))];
  }, () => [chapterPoint(0), chapterPoint(climb.length - 1)]);
  /** Glides the page to `y`; the film fades straight there when it is several stops away. */
  const goTo = (y) => {
    film.leapTo(guide.frameAt(y));
    snapper.snapTo(y);
  };
  const goToChapter = (i) => goTo(chapterPoint(i));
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
      goTo(destinations[link.dataset.go]());
    });
  }
  const timeline = buildTimeline(goToChapter);
  const hud = [$(".stage__head"), $("[data-timeline]")];
  const fader = (elements) => {
    let shown = -1;
    return (share) => {
      const opacity = Math.round(Math.min(1, Math.max(0, share)) * 50) / 50;
      if (opacity === shown) return;
      shown = opacity;
      for (const el of elements) {
        el.style.opacity = opacity;
        el.style.visibility = opacity ? "" : "hidden"; // out of reach of the mouse and the Tab key too
        el.classList.toggle("is-away", !opacity); // and its small animations stop
      }
    };
  };
  const showHud = fader(hud);
  const showHero = fader([sections.hero]);
  const navLinks = [...document.querySelectorAll("[data-nav]")];
  // Stops are framed around the job card and timeline, which are laid out only now.
  const relayout = () => {
    guide.measure();
    film.resize();
    game?.world?.resize();
    awake();
  };
  // Every stop's scroll position depends on the window's size, so a resized or turned screen would
  // otherwise leave the reader at some other stop. The stop they were at is kept instead.
  let seenY = 0; // scroll position at the last refresh, so from before the resize
  let seenLayout = "";
  const layout = () => `${window.innerWidth} ${sections.experience.offsetHeight}`;
  let points = [];
  let ranges = [];
  const remember = () => {
    points = getPoints();
    ranges = freeRanges();
    seenLayout = layout();
  };
  const jumpTo = (y) => {
    if (lenis && !coarsePointer) {
      lenis.resize();
      lenis.scrollTo(y, { immediate: true, force: true });
    } else window.scrollTo({ top: y, behavior: "instant" });
    seenY = y;
  };
  const keepPlace = () => {
    // A phone's address bar sliding away resizes the window, mid-swipe, but not the page: leave that alone.
    const changed = layout() !== seenLayout;
    const reading = ranges.findIndex((range) => range && seenY >= range[0] && seenY <= range[1]);
    const share = reading < 0 ? 0 : (seenY - ranges[reading][0]) / (ranges[reading][1] - ranges[reading][0]);
    const nearest = points.reduce((best, p, i) => (Math.abs(p - seenY) < Math.abs(points[best] - seenY) ? i : best), 0);
    remember();
    if (!changed) return;
    const range = ranges[reading];
    const y = range ? range[0] + share * (range[1] - range[0]) : points[reading < 0 ? nearest : climb.length + 1 + reading];
    jumpTo(y);
  };
  relayout();
  remember();
  // A link straight to a section (…/#projects) lands on that section's stop, not on the bare anchor,
  // and again once the fonts have settled the layout, unless the visitor has already moved.
  const landing = { "#roles": destinations.experience, "#projects": destinations.projects, "#contact": destinations.contact }[location.hash.startsWith("#project-") ? "#projects" : location.hash];
  let moved = !landing;
  for (const type of ["wheel", "touchstart", "keydown", "pointerdown"]) window.addEventListener(type, () => (moved = true), { once: true, passive: true });
  const land = () => moved || jumpTo(landing());
  land();
  if (document.readyState !== "complete") window.addEventListener("load", () => requestAnimationFrame(land), { once: true });
  headingFonts.catch(() => {}).then(() => {
    relayout();
    land();
  });
  window.addEventListener("resize", () => {
    keepPlace();
    relayout();
  });
  new ResizeObserver(() => {
    guide.measure();
    remember();
    awake();
  }).observe($("main"));

  // Nobody has touched the page for a minute: the snow dies down and the 3D views stand still until someone does.
  let dozing = false;
  let touchedAt = performance.now();
  const doze = (on) => {
    dozing = on;
    film.doze(on);
    document.documentElement.classList.toggle("is-dozing", on);
  };
  for (const type of ["pointermove", "wheel", "scroll", "touchstart", "pointerdown", "keydown", "focus"])
    window.addEventListener(type, () => {
      touchedAt = performance.now();
      if (dozing) doze(false);
    }, { capture: true, passive: true });
  setInterval(() => !dozing && !game?.playing && performance.now() - touchedAt > DOZE_AFTER && doze(true), 5000);

  const showEdge = createEdge(film.rests);
  const dialogs = document.getElementsByTagName("dialog"); // a live list: nothing to search for on every refresh
  let shownLink = "";
  let last = performance.now();
  const steady = document.timeline ?? { currentTime: null };
  /** A GSAP animation that is running, or waiting to. */
  const animating = () => gsap.globalTimeline.getChildren(true, true, true).some((tween) => !tween.paused() && tween.totalProgress() < 1);
  let lastY = -1;
  gsap.ticker.add(() => {
    asleep = false;
    // The refresh's own time, not the moment this code runs: motion then steps evenly.
    const now = steady.currentTime ?? performance.now();
    const elapsed = (now - last) / 1000;
    last = now;
    if (game?.playing) {
      game.world.update(Math.min(0.05, elapsed), { reducedMotion, driveDt: Math.min(0.25, elapsed) });
      return;
    }
    // A full-screen photo viewer hides the film: stop drawing it (and re-blurring the
    // backdrop behind the viewer) until it closes.
    for (const dialog of dialogs) if (dialog.open && dialog.matches(".spread, .lightbox")) return film.pause();

    // Lenis knows the scroll position to a fraction of a pixel; the browser may round it.
    const y = lenis && !coarsePointer ? lenis.animatedScroll : window.scrollY;
    seenY = y;
    const before = film.frame;
    const target = guide.frameAt(y);
    film.update(target, now);
    const moving = Math.abs(film.frame - before) > 0.01;
    if (moving) stir();
    // Nothing has moved for a moment: stop until something does. (The film plays on by itself, on its own thread.)
    restful = moving || y !== lastY || film.driven || Math.abs(film.frame - target) > 0.51 || lenis?.isScrolling ? 0 : restful + Math.min(0.1, elapsed); // (the first refresh after a sleep counts as one refresh)
    lastY = y;
    if (restful > 0.6 && !animating()) {
      asleep = true;
      gsap.ticker.sleep();
    }
    showEdge(film.frame, now);
    const s = Object.assign(guide.read(y), followCar(film));
    timeline.update(s.progress, s.active);
    showHud(s.hud);
    showHero((0.46 - s.hero) / 0.26); // gone before the name would slide under the header
    showCard(s.hud > 0.6 ? s.active : -1);
    const current = s.contact > 0.5 ? "#contact" : s.projects > 0.5 ? "#projects" : s.hero > 0.6 ? "#experience" : "";
    if (current === shownLink) return;
    shownLink = current;
    navLinks.forEach((link) => link.classList.toggle("is-current", link.getAttribute("href") === current));
  });
}

// The mountain is painted first; the work of starting up comes right after it. (A hidden tab paints nothing: don't wait.)
const painted = new Promise((resolve) => {
  requestAnimationFrame(() => setTimeout(resolve));
  setTimeout(resolve, 300);
});
painted.then(boot);
