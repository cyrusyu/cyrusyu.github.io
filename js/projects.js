import gsap from "gsap";
import { stillness, whenQuiet } from "./ui/quiet.js";
import { projects } from "../data/projects.js";

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** How far a photo may be enlarged past its pixel size before it turns visibly soft. */
const MAX_UPSCALE = 2.4;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function paragraphs(text) {
  return text
    .split(/\n\s*\n/)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => element("p", "", chunk));
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** "5 photos", or "5 photos · 1 video" when some are videos. */
const photoCount = (images) => {
  const videos = images.filter((photo) => photo.video).length;
  const stills = plural(images.length - videos, "photo");
  return videos ? `${stills} · ${plural(videos, "video")}` : stills;
};
/** An animated image's still first frame when the visitor prefers reduced motion. */
const srcOf = (photo) => (reducedMotion && photo.still) || photo.src;

/**
 * A muted, looping clip for a photo that's a video (`src` is its poster). With reduced
 * motion it doesn't start on its own; `controls` adds the player bar for the lightbox.
 */
function videoFor(photo, { controls = false } = {}) {
  const video = element("video");
  Object.assign(video, { muted: true, loop: true, playsInline: true, autoplay: !reducedMotion, controls, poster: photo.src, preload: "metadata" });
  video.setAttribute("muted", ""); // iOS reads the attribute when deciding whether autoplay is allowed
  video.setAttribute("aria-label", photo.alt);
  video.src = photo.video;
  return video;
}

/** Full-screen single-photo viewer, opened from the spread. */
function createLightbox(dialog) {
  const image = dialog.querySelector("[data-lightbox-image]");
  const caption = dialog.querySelector("[data-lightbox-caption]");
  const counter = dialog.querySelector("[data-lightbox-counter]");
  let images = [];
  let index = 0;

  let video = null;
  const stopVideo = () => {
    video?.pause();
    video?.remove();
    video = null;
  };
  dialog.addEventListener("close", stopVideo);

  function show(next) {
    index = (next + images.length) % images.length;
    const current = images[index];
    stopVideo();
    image.hidden = Boolean(current.video);
    if (current.video) {
      // Videos play in the same frame, with the player bar so they can be paused or unmuted.
      video = videoFor(current, { controls: true });
      video.className = "lightbox__video";
      // The frame keeps the clip's shape: as wide as the screen, the upscale limit and 82% of
      // the screen's height all allow, so a portrait video is never letterboxed.
      const shape = current.w / current.h;
      Object.assign(video.style, {
        width: `min(100%, ${current.w * MAX_UPSCALE}px, ${(82 * shape).toFixed(2)}svh)`,
        height: "auto",
        aspectRatio: `${current.w} / ${current.h}`,
      });
      image.after(video);
    } else {
      image.src = srcOf(current);
      image.alt = current.alt ?? "";
      // Small source photos are enlarged, but only so far: past that they just look blurry.
      image.style.width = current.w ? `${current.w * MAX_UPSCALE}px` : "";
    }
    caption.textContent = current.caption ?? "";
    counter.textContent = `${index + 1} / ${images.length}`;
    dialog.classList.toggle("has-many", images.length > 1);
  }

  dialog.querySelector("[data-lightbox-prev]").addEventListener("click", () => show(index - 1));
  dialog.querySelector("[data-lightbox-next]").addEventListener("click", () => show(index + 1));
  dialog.querySelector("[data-lightbox-close]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("keydown", (event) => {
    if (images.length < 2) return;
    if (event.key === "ArrowLeft") show(index - 1);
    if (event.key === "ArrowRight") show(index + 1);
  });
  // Swipe between photos on touch screens.
  let swipe = null;
  dialog.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse") swipe = { x: event.clientX, y: event.clientY };
  });
  dialog.addEventListener("pointerup", (event) => {
    if (!swipe || images.length < 2) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    swipe = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) show(index + (dx < 0 ? 1 : -1));
  });
  dialog.addEventListener("pointercancel", () => (swipe = null));

  return {
    open(list, start) {
      images = list;
      show(start);
      dialog.showModal();
    },
  };
}

/**
 * Splits photos (in order) into `rows` rows whose aspect-ratio sums are as even as a
 * greedy pass can make them. Returns null if they can't fill that many rows.
 */
function partition(items, rows) {
  const target = items.reduce((sum, item) => sum + item.a, 0) / rows;
  const out = [];
  let row = [];
  let acc = 0;
  items.forEach((item, i) => {
    const left = items.length - i;
    const rowsLeft = rows - out.length;
    const overshoots = Math.abs(acc + item.a - target) > Math.abs(acc - target);
    if (row.length && rowsLeft > 1 && (overshoots || left <= rowsLeft - 1)) {
      out.push(row);
      row = [];
      acc = 0;
    }
    row.push(item);
    acc += item.a;
  });
  out.push(row);
  return out.length === rows ? out : null;
}

/**
 * Lays every photo out in justified rows that fit inside width x height without
 * scrolling, choosing the row count that shows the photos largest.
 * @returns {{ x: number, y: number, w: number, h: number }[]} in the input order
 */
function spreadLayout(images, width, height, gap) {
  const items = images.map((image, i) => ({ i, a: image.w / image.h, h: image.h }));
  let best = null;
  for (let rows = 1; rows <= items.length; rows++) {
    const parts = partition(items, rows);
    if (!parts) continue;
    let heights = parts.map((row) => {
      const fit = (width - gap * (row.length - 1)) / row.reduce((sum, item) => sum + item.a, 0);
      return Math.min(fit, MAX_UPSCALE * Math.min(...row.map((item) => item.h)));
    });
    // Only the photos shrink to fit; the gaps between rows stay the same size.
    const gaps = gap * (rows - 1);
    const scale = Math.min(1, (height - gaps) / heights.reduce((sum, h) => sum + h, 0));
    heights = heights.map((h) => h * scale);
    const area = parts.reduce((sum, row, r) => sum + row.reduce((s, item) => s + heights[r] * heights[r] * item.a, 0), 0);
    if (!best || area > best.area) best = { parts, heights, area };
  }
  const boxes = [];
  const used = best.heights.reduce((sum, h) => sum + h, 0) + gap * (best.parts.length - 1);
  let y = (height - used) / 2;
  best.parts.forEach((row, r) => {
    const h = best.heights[r];
    const rowWidth = row.reduce((sum, item) => sum + item.a * h, 0) + gap * (row.length - 1);
    let x = (width - rowWidth) / 2;
    for (const item of row) {
      boxes[item.i] = { x, y, w: item.a * h, h };
      x += item.a * h + gap;
    }
    y += h + gap;
  });
  return boxes;
}

/**
 * The spread: every photo of one project at once, flying out of the card's stack and
 * back into it. Clicking a photo opens it on its own in the lightbox.
 */
function createSpread(dialog, lightbox) {
  const title = dialog.querySelector("[data-spread-title]");
  const count = dialog.querySelector("[data-spread-count]");
  const grid = dialog.querySelector("[data-spread-grid]");
  const veil = dialog.querySelector(".spread__veil");
  const head = dialog.querySelector(".spread__head");
  let current = null; // { project, stack }
  let closing = false;

  function place() {
    const gap = window.innerWidth < 600 ? 8 : 14;
    const room = grid.getBoundingClientRect();
    const boxes = spreadLayout(current.project.images, Math.floor(room.width), Math.floor(room.height), gap);
    [...grid.children].forEach((item, i) => {
      const box = boxes[i];
      Object.assign(item.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
    });
  }

  /** Offsets that put each photo back over the card's stack (for the fly-in and fly-out). */
  function toStack(items) {
    // From the cover print, or from the Photos button on a card with a live model.
    const from = (current.stack.querySelector('.pcard__photo[data-depth="0"]') ?? current.stack).getBoundingClientRect();
    if (!from?.width || from.bottom < 0 || from.top > window.innerHeight) return null;
    return items.map((item, i) => {
      const to = item.getBoundingClientRect();
      return {
        x: from.left + from.width / 2 - (to.left + to.width / 2),
        y: from.top + from.height / 2 - (to.top + to.height / 2),
        scale: Math.min(from.width / to.width, from.height / to.height),
        rotation: [0, -5, 4][i] ?? (i % 2 ? -3 : 3),
        opacity: i < 3 ? 1 : 0,
      };
    });
  }

  function open(project, stack) {
    current = { project, stack };
    closing = false;
    title.textContent = project.title;
    count.textContent = photoCount(project.images);
    grid.replaceChildren(
      ...project.images.map((photo, i) => {
        const item = element("li", "spread__item");
        const button = element("button", "spread__photo");
        button.type = "button";
        button.setAttribute("aria-label", `${photo.caption ?? `Photo ${i + 1}`}: open larger`);
        let media;
        if (photo.video) {
          media = videoFor(photo);
          media.setAttribute("aria-hidden", "true"); // the button already names it
        } else {
          media = element("img");
          media.src = srcOf(photo);
          media.alt = photo.alt;
          media.draggable = false;
        }
        media.width = photo.w;
        media.height = photo.h;
        button.append(media);
        if (photo.caption) button.append(element("span", "spread__caption", photo.caption));
        button.addEventListener("click", () => lightbox.open(project.images, i));
        item.append(button);
        return item;
      }),
    );
    dialog.showModal();
    place();

    const items = [...grid.children];
    gsap.killTweensOf([veil, head, ...items]);
    gsap.fromTo([veil, head], { autoAlpha: 0 }, { autoAlpha: 1, duration: reducedMotion ? 0.2 : 0.45, ease: "power2.out" });
    const offsets = reducedMotion ? null : toStack(items);
    if (offsets) {
      items.forEach((item, i) => {
        gsap.fromTo(item, offsets[i], { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, duration: 0.8, delay: 0.03 * i, ease: "expo.out" });
      });
    } else {
      gsap.fromTo(items, { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.35, stagger: 0.03, ease: "power2.out" });
    }
  }

  function close() {
    if (!dialog.open || closing) return;
    closing = true;
    const items = [...grid.children];
    gsap.killTweensOf([veil, head, ...items]);
    const offsets = reducedMotion ? null : toStack(items);
    const done = () => {
      dialog.close();
      grid.replaceChildren(); // stops any video in it
      closing = false;
      current?.stack.focus({ preventScroll: true });
    };
    gsap.to([veil, head], { autoAlpha: 0, duration: 0.35, ease: "power2.in" });
    if (offsets) {
      items.forEach((item, i) => {
        gsap.to(item, { ...offsets[i], duration: 0.42, delay: 0.02 * (items.length - 1 - i), ease: "power3.in" });
      });
      gsap.delayedCall(0.45 + 0.02 * items.length, done);
    } else {
      gsap.to(items, { autoAlpha: 0, duration: 0.25, onComplete: done });
    }
  }

  dialog.querySelector("[data-spread-close]").addEventListener("click", close);
  // Esc animates closed instead of vanishing.
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    close();
  });
  // A click on the empty space around the photos closes it too.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog || event.target === grid || event.target === veil) close();
  });
  window.addEventListener("resize", () => dialog.open && !closing && place());

  return { open };
}

/** The stack's 4:3 box, and the share of it a print may fill (room is left for the fanned prints). */
const STACK_ASPECT = 4 / 3;
const PRINT_MAX = { w: 0.84, h: 0.84 };

/**
 * Sizes a print to its own photo's shape, as large as fits and centred, so the whole photo
 * shows instead of being cropped to the box. Returns its box in percent of the stack.
 */
function printBox(photo) {
  const room = (PRINT_MAX.w * STACK_ASPECT) / PRINT_MAX.h; // aspect of the space a print can use
  const aspect = photo.w / photo.h;
  const w = aspect >= room ? PRINT_MAX.w : (PRINT_MAX.h * aspect) / STACK_ASPECT;
  const h = aspect >= room ? (PRINT_MAX.w * STACK_ASPECT) / aspect : PRINT_MAX.h;
  return { left: ((1 - w) / 2) * 100, top: ((1 - h) / 2) * 100, width: w * 100, height: h * 100 };
}

/** Plays a video over its own picture, and only while it can be seen. */
function playOnCard(photo, poster) {
  if (reducedMotion) return;
  let video = null;
  let visible = false;
  const wanted = () => visible && !document.hidden && !paused();
  const update = () => {
    if (!wanted()) video?.pause();
    else if (video) video.play().catch(() => {}); // refused (a phone saving power): the picture stays
    else {
      stillness(150).then(() => { // once the scroll that brought it here has ended, ahead of the 3D models
        if (video || !wanted()) return;
        video = videoFor(photo);
        video.className = "pcard__video";
        video.setAttribute("aria-hidden", "true"); // the picture under it has the description
        poster.after(video);
        update();
      });
    }
  };
  new IntersectionObserver((entries) => {
    visible = entries.at(-1).intersectionRatio >= 0.4;
    update();
  }, { threshold: [0, 0.4] }).observe(poster);
  document.addEventListener("visibilitychange", update);
  new MutationObserver(update).observe(document.documentElement, { attributeFilter: ["class"] }); // the game, or nobody there
  new MutationObserver(update).observe(document.body, { attributeFilter: ["open"], subtree: true }); // a photo viewer over it
}

/** A project led by a video: it plays across the card, with the links and the photos' button under it. */
function videoStage(project, spread) {
  const [cover] = project.images;
  const stage = element("div", "pcard__stage pcard__stage--video");
  stage.style.aspectRatio = `${cover.w} / ${cover.h}`;
  const poster = element("img", "pcard__poster");
  Object.assign(poster, { src: cover.src, alt: cover.alt, width: cover.w, height: cover.h, loading: "lazy", decoding: "async", draggable: false });
  stage.append(poster);
  const photos = element("button", "pcard__badge pcard__photos");
  photos.type = "button";
  photos.setAttribute("aria-label", `Show all ${photoCount(project.images)} of ${project.title}`);
  photos.append(element("span", "pcard__badge-icon"), photoCount(project.images.slice(1))); // the video is already playing
  for (const each of [stage, photos]) each.addEventListener("click", () => spread.open(project, photos));
  const bar = element("div", "pcard__bar");
  if (project.links?.length) bar.append(linkButtons(project.links));
  bar.append(photos);
  const media = element("div", "pcard__media pcard__media--video");
  media.append(stage, bar);
  playOnCard(cover, poster);
  return media;
}

function linkButtons(list) {
  const links = element("p", "pcard__links");
  for (const link of list) {
    const anchor = element("a", "", link.label);
    const arrow = element("span", "", "↗");
    arrow.setAttribute("aria-hidden", "true");
    anchor.append(arrow);
    anchor.href = link.href;
    anchor.target = "_blank";
    anchor.rel = "noopener";
    links.append(anchor);
  }
  return links;
}

function stackButton(project, spread) {
  const button = element("button", "pcard__stack");
  button.type = "button";
  button.setAttribute("aria-label", `Show all ${photoCount(project.images)} of ${project.title}`);
  const pct = (v) => `${v.toFixed(2)}%`;
  // Back to front, so the cover ends up on top.
  project.images
    .slice(0, 3)
    .reverse()
    .forEach((photo, i, list) => {
      const img = element("img", "pcard__photo");
      img.src = srcOf(photo);
      img.alt = "";
      img.width = photo.w;
      img.height = photo.h;
      img.loading = "lazy";
      img.decoding = "async";
      img.draggable = false;
      img.dataset.depth = String(list.length - 1 - i);
      const box = printBox(photo);
      Object.assign(img.style, { left: pct(box.left), top: pct(box.top), width: pct(box.width), height: pct(box.height) });
      button.append(img);
    });
  // The photo count sits in the cover's bottom-right corner, whatever its shape.
  const cover = printBox(project.images[0]);
  const badge = element("span", "pcard__badge");
  badge.style.right = `calc(${pct(cover.left)} + 10px)`;
  badge.style.bottom = `calc(${pct(cover.top)} + 10px)`;
  badge.append(element("span", "pcard__badge-icon"), photoCount(project.images));
  button.append(badge);
  button.addEventListener("click", () => spread.open(project, button));
  return button;
}

function projectCard(project, spread) {
  const card = element("li", "pcard");
  card.id = `project-${project.id}`;
  const body = element("div", "pcard__body");
  body.append(element("h3", "pcard__title", project.title));
  if (project.summary) body.append(element("p", "pcard__summary", project.summary));
  if (project.tags?.length) {
    const tags = element("ul", "pcard__tags");
    tags.setAttribute("aria-label", "Topics");
    for (const tag of project.tags) tags.append(element("li", "", tag));
    body.append(tags);
  }
  const text = element("div", "pcard__text");
  text.id = `project-${project.id}-text`;
  text.append(...paragraphs(project.description));
  const more = element("button", "pcard__more", "Read more");
  more.type = "button";
  more.hidden = true;
  more.setAttribute("aria-controls", text.id);
  more.setAttribute("aria-expanded", "false");
  more.addEventListener("click", () => {
    const open = card.classList.toggle("is-expanded");
    more.textContent = open ? "Show less" : "Read more";
    more.setAttribute("aria-expanded", String(open));
  });
  body.append(text, more);
  const led = !project.interactive && Boolean(project.images[0]?.video);
  if (project.links?.length && !led) body.append(linkButtons(project.links));
  const media = led ? videoStage(project, spread) : project.interactive?.module === "part" ? partStage(project, spread) : project.interactive ? liveStage(project, spread) : project.images.length ? stackButton(project, spread) : element("div");
  card.append(media, body);
  return card;
}

/**
 * A live 3D model in place of the photo stack. The cover photo stands in until the model
 * has loaded (it only starts loading as the card nears the screen) and stays if it can't.
 */
function liveStage(project, spread) {
  const stage = element("div", "pcard__stage");
  const poster = element("img", "pcard__poster");
  // The stand-in until the 3D model loads: the first still photo (the render, not the GIF).
  const cover = project.images.find((photo) => !photo.still && !photo.video) ?? project.images[0];
  poster.src = cover.src;
  poster.alt = cover.alt;
  poster.width = cover.w;
  poster.height = cover.h;
  poster.loading = "lazy";
  const canvas = element("canvas", "pcard__canvas");
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", `Interactive 3D model of the ${project.title.toLowerCase()}`);
  const hint = element("p", "pcard__hint");
  hint.setAttribute("aria-hidden", "true");
  const photos = element("button", "pcard__badge pcard__photos");
  photos.type = "button";
  photos.setAttribute("aria-label", `Show all ${photoCount(project.images)} of ${project.title}`);
  photos.append(element("span", "pcard__badge-icon"), photoCount(project.images));
  photos.addEventListener("click", () => spread.open(project, photos));
  stage.append(poster, canvas, hint, photos);

  let started = false;
  const start = async () => {
    if (started) return;
    started = true;
    try {
      const { createRobotArm } = await import("./ui/robot-arm.js");
      const arm = await createRobotArm(canvas, {
        url: project.interactive.model,
        reducedMotion,
        paused,
        onHint: (text) => (hint.textContent = text),
      });
      stage.classList.add("is-live");
      if (new URLSearchParams(location.search).has("debug")) window.__arm = arm;
    } catch (error) {
      console.warn("Robot arm model unavailable:", error);
    }
  };
  if (!("WebGL2RenderingContext" in window)) return stage;
  // Computers build it one stop ahead, in still moments: setting it up as it scrolls into view would
  // stall the scroll for a few frames. Phones wait until it's near: their browsers have little
  // graphics memory, and three WebGL views at once can freeze scrolling.
  if (!window.matchMedia("(pointer: coarse)").matches) {
    nearby.then(() => whenQuiet(start));
  }
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    whenQuiet(start, 150); // once the scroll that brought it here has ended
  }, { rootMargin: "300px" });
  observer.observe(stage);
  return stage;
}

/**
 * The visitor has come as far as the summary before the projects. Starting a 3D view holds up the page while the
 * graphics card answers, so none is started on the way up the mountain; pictures stand in until they are ready.
 */
const nearby = new Promise((resolve) => {
  const watch = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    watch.disconnect();
    resolve();
  });
  for (const id of ["roles", "projects", "contact"]) watch.observe(document.getElementById(id));
});

/** Nothing in 3D is drawn while a photo viewer or the game covers it, or while nobody is there to see it. */
const dialogs = document.getElementsByTagName("dialog"); // a live list: nothing to search for on every refresh
const paused = () => {
  const { classList } = document.documentElement;
  return classList.contains("is-playing") || classList.contains("is-dozing") || Array.prototype.some.call(dialogs, (dialog) => dialog.open);
};

/** The 3D parts' viewer, shared by all their cards. Loaded once: when the page is still, or as the first card comes near. */
let viewer = null;
const partViewer = () => (viewer ??= import("./parts/viewer.js").then(({ createViewer }) => {
  const made = createViewer({ reducedMotion, paused });
  if (new URLSearchParams(location.search).has("debug")) window.__parts = made;
  return made;
}));

/** A 3D part that moves: a picture of it until its model has loaded, with a button to work it and one for the photos. */
function partStage(project, spread) {
  const stage = element("div", "pcard__stage pcard__stage--part");
  const poster = element("img", "pcard__poster");
  Object.assign(poster, { src: `assets/projects/${project.id}/model.webp`, alt: project.interactive.alt, width: 1040, height: 780, loading: "lazy", decoding: "async", draggable: false });
  const work = element("button", "pcard__work");
  work.type = "button";
  const photos = element("button", "pcard__badge pcard__photos");
  photos.type = "button";
  photos.setAttribute("aria-label", `Show all ${photoCount(project.images)} of ${project.title}`);
  photos.append(element("span", "pcard__badge-icon"), photoCount(project.images));
  photos.addEventListener("click", () => spread.open(project, photos));
  stage.append(poster);
  const bar = element("div", "pcard__bar"); // under the picture, so neither button hides any of the part
  bar.append(work, photos);
  const media = element("div", "pcard__media");
  media.append(stage, bar);
  if (!("WebGL2RenderingContext" in window && "DecompressionStream" in window)) return media;

  let started = false;
  const start = () => !started && (started = true) && partViewer()
    .then((made) => made.add({ id: project.id, url: `assets/projects/${project.id}/model.bin`, stage, button: work }))
    .catch((error) => console.warn("3D parts unavailable:", error));
  if (!window.matchMedia("(pointer: coarse)").matches) {
    nearby.then(() => whenQuiet(start));
  }
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    whenQuiet(start, 150); // once the scroll that brought it here has ended
  }, { rootMargin: "300px" });
  observer.observe(stage);
  return media;
}

/** Shows "Read more" only on cards whose text is cut off at the current width. */
function watchOverflow(cards) {
  const check = () => {
    for (const card of cards) {
      if (card.classList.contains("is-expanded")) continue;
      const text = card.querySelector(".pcard__text");
      const cut = text.scrollHeight > text.clientHeight + 2;
      card.classList.toggle("is-overflowing", cut);
      card.querySelector(".pcard__more").hidden = !cut;
    }
  };
  new ResizeObserver(check).observe(cards[0].parentElement);
  document.fonts?.ready.then(check);
  document.fonts?.addEventListener?.("loadingdone", check); // the web fonts can arrive after the first layout
  check();
}

/** Prev/next buttons, the 01 / 13 counter, and mouse dragging for the card row. */
function createSlider(track, controls) {
  const prev = controls.querySelector("[data-project-prev]");
  const next = controls.querySelector("[data-project-next]");
  const counter = controls.querySelector("[data-project-count]");
  const cards = [...track.children];
  const pad = () => parseFloat(getComputedStyle(track).scrollPaddingInlineStart) || 0;
  const pad2 = (n) => String(n).padStart(2, "0");
  let index = 0;

  const nearest = () => {
    const left = track.scrollLeft + pad();
    let best = 0;
    cards.forEach((card, i) => {
      if (Math.abs(card.offsetLeft - left) < Math.abs(cards[best].offsetLeft - left)) best = i;
    });
    return best;
  };
  const atEnd = () => track.scrollLeft >= track.scrollWidth - track.clientWidth - 2;
  function update() {
    index = atEnd() ? cards.length - 1 : nearest();
    counter.textContent = `${pad2(index + 1)} / ${pad2(cards.length)}`;
    prev.disabled = track.scrollLeft <= 2;
    next.disabled = atEnd();
  }
  function go(i, behavior = "smooth") {
    const target = cards[Math.max(0, Math.min(cards.length - 1, i))];
    track.scrollTo({ left: target.offsetLeft - pad(), behavior: reducedMotion ? "auto" : behavior });
  }

  prev.addEventListener("click", () => go(nearest() - 1));
  next.addEventListener("click", () => go(nearest() + 1));
  let pending = 0;
  track.addEventListener("scroll", () => {
    if (!pending) pending = requestAnimationFrame(() => ((pending = 0), update()));
  }, { passive: true });
  new ResizeObserver(update).observe(track); // also the first count, once the page has been laid out

  // Mouse drag (touch and trackpads already scroll it natively).
  let drag = null;
  let suppressClick = 0;
  track.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    if (event.target.closest(".pcard__canvas, .pcard__stage--part")) return; // the 3D models take their own drags
    drag = { x: event.clientX, left: track.scrollLeft, start: nearest(), moved: false, id: event.pointerId };
  });
  track.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) > 6) {
      drag.moved = true;
      track.classList.add("is-dragging");
      track.setPointerCapture(drag.id);
    }
    if (drag.moved) track.scrollLeft = drag.left - dx;
  });
  const endDrag = (event) => {
    if (!drag) return;
    const { moved, start, x } = drag;
    drag = null;
    if (!moved) return;
    track.classList.remove("is-dragging");
    suppressClick = performance.now() + 80;
    const dx = event.clientX - x;
    go(Math.abs(dx) > 60 ? start + (dx < 0 ? 1 : -1) : start);
  };
  track.addEventListener("pointerup", endDrag);
  track.addEventListener("pointercancel", endDrag);
  // The click that ends a drag shouldn't open the photos under the cursor.
  track.addEventListener("click", (event) => {
    if (performance.now() < suppressClick) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, true);

  return { go: (i) => go(i, "auto"), cards };
}

export function renderProjects(section) {
  const track = section.querySelector("[data-project-list]");
  const empty = section.querySelector("[data-project-empty]");
  const controls = section.querySelector("[data-project-controls]");

  if (projects.length === 0) {
    empty.hidden = false;
    track.hidden = true;
    return;
  }

  const lightbox = createLightbox(document.querySelector("[data-lightbox]"));
  const spread = createSpread(document.querySelector("[data-spread]"), lightbox);
  track.replaceChildren(...projects.map((project) => projectCard(project, spread)));
  empty.hidden = true;
  track.hidden = false;
  controls.hidden = false;
  const slider = createSlider(track, controls);
  watchOverflow(slider.cards);

  // #project-<id> links scroll to the section and slide that card into view.
  const openFromHash = () => {
    const i = slider.cards.findIndex((card) => `#${card.id}` === decodeURIComponent(location.hash));
    if (i < 0) return;
    section.scrollIntoView({ block: "start" });
    slider.go(i);
  };
  window.addEventListener("hashchange", openFromHash);
  openFromHash();
}
