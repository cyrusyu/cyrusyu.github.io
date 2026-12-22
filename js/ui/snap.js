// Scroll snapping: one deliberate push moves one stop, and the page never comes to rest between two.
//
// While the wheel turns or a finger is down the page moves freely. Once the input ends, the page glides
// on in the direction it was pushed, straight from wherever it is, so push and glide read as one motion.
// A nudge too small to mean anything glides back. Panels taller than the screen scroll freely inside.

const WHEEL_IDLE_MS = 110; // the wheel has stopped
const SCROLL_IDLE_MS = 140; // a swipe's momentum, or the scrollbar, has stopped
const NEAR_PX = 2;
const NUDGE_PX = 30; // less than this is a brush of the wheel, not a push
const HIDDEN_PX = 120; // this much of a tall panel still unseen: stop at its edge before moving on
const AGAIN_MS = 350; // a second push during a glide moves on another stop, but no sooner than this
const AGAIN_PX = 60;

/** Leaves softly, then settles for most of the way: no jolt, whether the page was moving or still. */
const ease = (t) => 1 - (1 - t) ** 3 * (1 + 3 * t);

const FORWARD = new Set(["ArrowDown", "PageDown", " ", "Spacebar"]);
const BACK = new Set(["ArrowUp", "PageUp"]);

/**
 * @param {Object} o
 * @param {import("lenis").default | null} o.lenis  Null where the browser scrolls by itself (touch screens).
 * @param {() => [number, number][]} o.getRests  Where the page may rest, as [from, to] scroll positions,
 *   first to last. Both are the same, except for a panel taller than the screen.
 * @param {() => boolean} [o.isEnabled]  False pauses snapping (a dialog is open, the game is on).
 */
export function createSnapper({ lenis, getRests, isEnabled = () => true }) {
  const getY = () => (lenis ? lenis.animatedScroll : window.scrollY);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let glide = null; // { to, dir, at, step }: the move under way
  let glideTimer = 0;
  let idleTimer = 0;
  let dir = 0; // the last push: 1 down, -1 up
  let push = 0; // wheel travel since the glide began, along it
  let lastY = getY();
  let pushedFrom = lastY; // where this push began
  let wheeledAt = 0;
  let touching = false;
  let held = false; // the mouse button is down (the scrollbar, selecting text)

  function readRests() {
    const limit = document.documentElement.scrollHeight - window.innerHeight;
    const rests = [];
    for (const [from, to] of getRests()) {
      const rest = [Math.min(Math.max(from, 0), limit), Math.min(Math.max(to, 0), limit)];
      const last = rests.at(-1);
      if (last && rest[0] - last[1] < NEAR_PX) last[1] = Math.max(last[1], rest[1]);
      else rests.push(rest);
    }
    return rests;
  }
  /** The nearest resting position beyond `y`, that way. */
  const beyond = (y, way) => {
    const rests = readRests();
    if (way > 0) return rests.find((rest) => rest[0] > y + NEAR_PX)?.[0] ?? null;
    return rests.findLast((rest) => rest[1] < y - NEAR_PX)?.[1] ?? null;
  };
  const inTallPanel = (y) => readRests().some(([from, to]) => to - from > NEAR_PX && y >= from - NEAR_PX && y <= to + NEAR_PX);

  function finish() {
    clearTimeout(glideTimer);
    glide = null;
    lastY = getY();
  }
  /** `step`: a snap, so more wheel input steers it. Any other glide is simply interrupted. */
  function start(to, { step = true } = {}) {
    clearTimeout(idleTimer);
    clearTimeout(glideTimer);
    const y = getY();
    const seconds = reducedMotion.matches ? 0 : 0.55 + 0.35 * Math.min(1, Math.abs(to - y) / window.innerHeight);
    const mine = { to, dir: Math.sign(to - y), at: performance.now(), step };
    glide = mine;
    push = 0;
    const done = () => glide === mine && finish();
    if (lenis) lenis.scrollTo(to, seconds ? { duration: seconds, easing: ease, onComplete: done } : { immediate: true });
    else window.scrollTo({ top: to, behavior: seconds ? "smooth" : "instant" });
    // The browser's own smooth scroll takes as long as it likes; "scrollend" ends it early where there is one.
    glideTimer = setTimeout(done, seconds * 1000 + (lenis || !seconds ? 100 : 500));
  }

  /** The input has ended: glide to where it was heading. */
  function settle() {
    if (glide || touching || held || document.hidden || !isEnabled()) return;
    const y = lenis ? lenis.targetScroll : getY(); // where the wheel's own easing would have ended
    const rests = readRests();
    if (rests.some(([from, to]) => y >= from - NEAR_PX && y <= to + NEAR_PX)) return;
    const next = rests.findIndex((rest) => rest[0] > y);
    if (next < 1) return;
    const [before, after] = [rests[next - 1][1], rests[next][0]];
    // A push that began inside a tall panel, with plenty of it unseen, shows its edge first.
    const [top, bottom] = rests[dir > 0 ? next - 1 : next];
    const unseen = pushedFrom < top - NEAR_PX || pushedFrom > bottom + NEAR_PX ? 0 : dir > 0 ? bottom - pushedFrom : pushedFrom - top;
    if (dir && unseen > HIDDEN_PX && (dir > 0 ? y - before : after - y) < (after - before) * 0.4) return start(dir > 0 ? before : after);
    const enough = Math.min(NUDGE_PX, (after - before) / 2);
    const on = dir > 0 ? y - before > enough : dir < 0 ? after - y <= enough : y - before > after - y;
    start(on ? after : before);
  }
  /**
   * On a busy phone the scroll events can come late, and look like the end of a swipe that is still running:
   * snapping then would cut it off with a jerk. So the page must be seen standing still for two refreshes first.
   */
  function settleWhenStill() {
    if (lenis) return settle();
    const y = getY();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (Math.abs(getY() - y) < 1) settle();
      else if (!glide) settleAfter(SCROLL_IDLE_MS);
    }));
  }
  const settleAfter = (ms) => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(settleWhenStill, ms);
  };

  /** Every wheel movement passes through here first (Lenis's `virtualScroll`). False: this one is dealt with. */
  function onWheel({ deltaX, deltaY, event }) {
    if (event.type === "wheel" && !event.ctrlKey && document.querySelector("dialog[open]")) {
      // The page stays put behind an open dialog; anything taller than its box inside still scrolls.
      let el = event.target instanceof Element ? event.target : null;
      while (el && !(el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY) && el.closest("dialog"))) el = el.parentElement;
      const room = el && (deltaY > 0 ? el.scrollHeight - el.clientHeight - el.scrollTop > 1 : el.scrollTop > 0);
      if (!room && event.cancelable) event.preventDefault();
      return false;
    }
    if (event.type !== "wheel" || event.ctrlKey || !deltaY || Math.abs(deltaX) > Math.abs(deltaY) || !isEnabled()) return true;
    if (glide?.step && !(deltaY * glide.dir > 0 && inTallPanel(glide.to))) {
      if (event.cancelable) event.preventDefault();
      push += deltaY * glide.dir;
      const back = push < -NUDGE_PX;
      if (back || (push > AGAIN_PX && performance.now() - glide.at > AGAIN_MS)) {
        dir = back ? -glide.dir : glide.dir;
        const to = beyond(back ? getY() : glide.to, dir);
        if (to === null) push = 0;
        else start(to);
      }
      return false;
    }
    if (glide) finish();
    if (performance.now() - wheeledAt > WHEEL_IDLE_MS * 2) pushedFrom = getY();
    wheeledAt = performance.now();
    dir = Math.sign(deltaY);
    settleAfter(WHEEL_IDLE_MS);
    return true;
  }

  /** Movement that isn't the wheel's: a swipe, the scrollbar, the browser's own keys. */
  function onScroll() {
    if (glide || lenis?.isScrolling === "smooth") return;
    const y = getY();
    if (Math.abs(y - lastY) > 0.5) dir = Math.sign(y - lastY);
    lastY = y;
    settleAfter(SCROLL_IDLE_MS);
  }

  function onKeyDown(event) {
    const { key } = event;
    const way = key === "End" || (FORWARD.has(key) && !(key === " " && event.shiftKey)) ? 1 : key === "Home" || BACK.has(key) || key === " " ? -1 : 0;
    if (!way || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || (event.shiftKey && key !== " ") || !isEnabled()) return;
    const at = event.target instanceof Element ? event.target : null;
    if (at?.closest("input, textarea, select, [contenteditable]") || (key === " " && at?.closest("button, a, summary, [role='button']"))) return;
    if (glide?.step && event.repeat) {
      event.preventDefault(); // a key held down: finish this stop first
      return;
    }
    const y = glide?.step && glide.dir === way ? glide.to : getY();
    const rests = readRests();
    const inside = rests.find(([from, to]) => y >= from - NEAR_PX && y <= to + NEAR_PX);
    let to = key === "Home" ? 0 : key === "End" ? rests.at(-1)[1] : beyond(y, way);
    // Reading a tall panel: the key scrolls as usual until its edge.
    if (inside && key !== "Home" && key !== "End" && (way > 0 ? y < inside[1] - NEAR_PX : y > inside[0] + NEAR_PX)) to = null;
    if (to === null) {
      if (glide) finish();
      return;
    }
    event.preventDefault();
    dir = way;
    start(to);
  }

  const release = () => {
    if (!held && !touching) return;
    held = touching = false;
    settleAfter(SCROLL_IDLE_MS);
  };
  const passive = { passive: true };
  if (lenis) lenis.on("scroll", onScroll);
  else window.addEventListener("scroll", onScroll, passive);
  window.addEventListener("scrollend", () => !lenis && glide && finish(), passive);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("touchstart", () => {
    touching = true; // a finger on the page stops it
    if (glide) finish();
    pushedFrom = getY();
  }, passive);
  window.addEventListener("touchend", release, passive);
  window.addEventListener("touchcancel", release, passive);
  window.addEventListener("pointerdown", (event) => (held = event.pointerType === "mouse"), passive);
  window.addEventListener("pointerup", release, passive);
  // Letting go of the scrollbar isn't always announced; a mouse moving with no button down is.
  window.addEventListener("pointermove", (event) => held && !event.buttons && release(), passive);
  window.addEventListener("blur", release);

  return {
    onWheel,
    /** Glides to any position (header links, the timeline). */
    snapTo(y) {
      const limit = document.documentElement.scrollHeight - window.innerHeight;
      const to = Math.min(Math.max(y, 0), limit);
      if (Math.abs(to - getY()) >= 1) start(to, { step: false });
    },
  };
}
