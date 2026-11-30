// Gentle scroll snapping to "rest points" (job chapters, section starts).
// Settles after the user stops scrolling; never fights active input.

const IDLE_MS = 140;
const NEAR_PX = 2;
const DOWN_THRESHOLD = 0.22;
const UP_THRESHOLD = 0.78;
const MAX_DIST_VIEWPORTS = 1.25;
const MIN_DURATION = 0.45;
const MAX_DURATION = 1.1;
const GRACE_MS = 80;

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

const SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  " ",
  "Spacebar",
  "Home",
  "End",
]);

/**
 * @param {Object} o
 * @param {import("lenis").default | null} o.lenis
 * @param {() => number[]} o.getPoints  Absolute scrollY rest points, ascending. Recomputed on each call (layout may change).
 * @param {() => boolean} [o.isEnabled]  Return false to pause snapping (for example while a dialog is open).
 * @param {() => [number, number][]} [o.getFreeRanges]  scrollY ranges left alone: a panel taller than
 *   the screen has to be scrolled through to be read, so snapping inside it would fight the reader.
 * @returns {{ snapTo(y: number, opts?: { duration?: number }): void, destroy(): void }}
 */
export function createSnapper({ lenis, getPoints, isEnabled = () => true, getFreeRanges = () => [] }) {
  let destroyed = false;
  let idleTimer = null;
  let snapTimer = null;
  let snapping = false;
  let snapId = 0;
  let graceUntil = 0;
  let pending = false; // user scrolled since the last snap decision
  let dir = 0; // last movement: 1 down, -1 up, 0 unknown
  let pointerDown = false;
  let touchDown = false;
  let unsubLenis = null;

  const now = () => performance.now();
  const getY = () => (lenis ? lenis.scroll : window.scrollY);
  let lastY = getY();

  const reducedMotion = () => {
    try {
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (e) {
      return false;
    }
  };

  const getLimit = () => {
    if (lenis && Number.isFinite(lenis.limit)) return Math.max(0, lenis.limit);
    const de = document.documentElement;
    const h = Math.max(de.scrollHeight, document.body ? document.body.scrollHeight : 0);
    return Math.max(0, h - window.innerHeight);
  };

  /** Sorted, finite, de-duplicated points clamped to the reachable range. */
  const readPoints = () => {
    let raw;
    try {
      raw = getPoints();
    } catch (e) {
      return [];
    }
    if (!Array.isArray(raw) || raw.length === 0) return [];
    const limit = getLimit();
    if (limit <= 0) return [];
    const out = [];
    const sorted = raw
      .filter((p) => typeof p === "number" && Number.isFinite(p))
      .map((p) => Math.min(Math.max(p, 0), limit))
      .sort((a, b) => a - b);
    for (const p of sorted) {
      if (out.length === 0 || p - out[out.length - 1] > 0.5) out.push(p);
    }
    return out;
  };

  const durationFor = (dist) =>
    Math.min(
      MAX_DURATION,
      Math.max(MIN_DURATION, MIN_DURATION + 0.6 * Math.min(1, dist / Math.max(1, window.innerHeight)))
    );

  const clearIdle = () => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  const clearSnapTimer = () => {
    if (snapTimer !== null) {
      clearTimeout(snapTimer);
      snapTimer = null;
    }
  };

  const scheduleIdle = () => {
    clearIdle();
    idleTimer = setTimeout(onIdle, IDLE_MS);
  };

  function finishSnap(id) {
    if (id !== snapId || !snapping) return;
    clearSnapTimer();
    snapping = false;
    pending = false;
    graceUntil = now() + GRACE_MS; // swallow trailing scroll events from our own snap
    lastY = getY();
  }

  function startSnap(target, duration) {
    clearIdle();
    clearSnapTimer();
    const id = ++snapId;
    snapping = true;
    pending = false;
    const reduce = reducedMotion();
    const dur = reduce ? 0 : duration;

    if (lenis) {
      if (dur <= 0) {
        lenis.scrollTo(target, { immediate: true, lock: false });
      } else {
        lenis.scrollTo(target, {
          duration: dur,
          easing: easeOutCubic,
          lock: false,
          onComplete: () => finishSnap(id),
        });
      }
      snapTimer = setTimeout(() => finishSnap(id), dur * 1000 + 100);
    } else {
      window.scrollTo({ top: target, behavior: dur <= 0 ? "auto" : "smooth" });
      // Native smooth scroll has its own, browser-chosen duration; scrollend ends it early.
      const ms = dur <= 0 ? 100 : Math.max(dur * 1000 + 100, 900);
      snapTimer = setTimeout(() => finishSnap(id), ms);
    }
  }

  function cancelSnap() {
    if (!snapping) return;
    snapId++; // invalidate pending onComplete / timer callbacks
    clearSnapTimer();
    snapping = false;
    lastY = getY();
    if (lenis) lenis.scrollTo(lenis.scroll, { immediate: true });
  }

  function pickTarget(y, direction) {
    const pts = readPoints();
    if (pts.length === 0) return null;
    for (const p of pts) if (Math.abs(p - y) <= NEAR_PX) return null;
    for (const [from, to] of getFreeRanges()) if (y >= from - NEAR_PX && y <= to + NEAR_PX) return null;

    let prev = null;
    let next = null;
    for (const p of pts) {
      if (p <= y) prev = p;
      else if (next === null) next = p;
    }

    let target;
    if (prev === null && next === null) return null;
    else if (prev === null) target = next;
    else if (next === null) target = prev;
    else {
      const frac = (y - prev) / (next - prev);
      if (direction > 0) target = frac > DOWN_THRESHOLD ? next : prev;
      else if (direction < 0) target = frac < UP_THRESHOLD ? prev : next;
      else target = frac > 0.5 ? next : prev;
    }

    if (Math.abs(target - y) > MAX_DIST_VIEWPORTS * window.innerHeight) return null;
    return target;
  }

  function onIdle() {
    idleTimer = null;
    if (destroyed || snapping || !pending || document.hidden) return;
    if (pointerDown || touchDown) return; // re-armed on release
    if (lenis && lenis.isScrolling === "smooth") {
      scheduleIdle(); // still gliding
      return;
    }
    pending = false;
    if (!isEnabled()) return;
    const y = getY();
    const target = pickTarget(y, dir);
    if (target === null) return;
    startSnap(target, durationFor(Math.abs(target - y)));
  }

  function onScroll() {
    if (destroyed || document.hidden) return;
    const y = getY();
    if (snapping || now() < graceUntil) {
      lastY = y;
      return;
    }
    const d = y - lastY;
    lastY = y;
    if (Math.abs(d) > 0.5) dir = d > 0 ? 1 : -1;
    else if (lenis && Math.abs(lenis.velocity) > 0.01) dir = lenis.velocity > 0 ? 1 : -1;
    pending = true;
    scheduleIdle();
  }

  const rearmIfPending = () => {
    if (pending && !pointerDown && !touchDown) scheduleIdle();
  };

  const onWheel = () => cancelSnap();
  const onPointerDown = () => {
    pointerDown = true;
  };
  const onPointerUp = () => {
    pointerDown = false;
    rearmIfPending();
  };
  const onTouchStart = () => {
    touchDown = true;
    cancelSnap();
  };
  const onTouchEnd = () => {
    touchDown = false;
    rearmIfPending();
  };
  const onBlur = () => {
    pointerDown = false;
    touchDown = false;
    rearmIfPending();
  };
  const onVisibility = () => {
    if (document.hidden) {
      clearIdle();
      pending = false;
    } else {
      lastY = getY();
    }
  };
  const onScrollEnd = () => {
    if (snapping && !lenis) finishSnap(snapId);
  };

  function onKeyDown(e) {
    if (destroyed || e.defaultPrevented) return;
    const key = e.key;
    if (!SCROLL_KEYS.has(key)) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const isSpace = key === " " || key === "Spacebar";
    if (e.shiftKey && !isSpace) return;

    const t = e.target instanceof Element ? e.target : document.activeElement;
    if (t && t instanceof Element) {
      if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (isSpace && t.closest("button, a, summary, [role='button']")) return;
    }

    // A real scroll key: always hand control back to the user.
    const wasSnapping = snapping;
    if (wasSnapping && e.repeat) {
      // Held key during our own jump: keep the animation going, suppress native scroll.
      if (isEnabled()) e.preventDefault();
      return;
    }
    cancelSnap();
    if (!isEnabled()) return;

    const pts = readPoints();
    if (pts.length === 0) return;
    const y = getY();
    let target = null;

    if (key === "Home") {
      target = pts[0];
    } else if (key === "End") {
      target = pts[pts.length - 1];
    } else {
      const forward = key === "ArrowDown" || key === "PageDown" || (isSpace && !e.shiftKey);
      if (forward) {
        for (const p of pts) {
          if (p > y + NEAR_PX) {
            target = p;
            break;
          }
        }
      } else {
        for (let i = pts.length - 1; i >= 0; i--) {
          if (pts[i] < y - NEAR_PX) {
            target = pts[i];
            break;
          }
        }
      }
    }

    if (target === null || Math.abs(target - y) <= NEAR_PX) return; // let native handle it
    e.preventDefault();
    dir = target > y ? 1 : -1;
    startSnap(target, durationFor(Math.abs(target - y)));
  }

  /** Smooth move to an absolute scrollY (e.g. from timeline dots). */
  function snapTo(y, opts) {
    if (destroyed || typeof y !== "number" || !Number.isFinite(y)) return;
    const target = Math.min(Math.max(y, 0), getLimit());
    const cur = getY();
    if (Math.abs(target - cur) < 1) return;
    if (snapping) cancelSnap();
    dir = target > cur ? 1 : -1;
    const custom = opts && typeof opts.duration === "number" && opts.duration >= 0 ? opts.duration : null;
    startSnap(target, custom !== null ? custom : durationFor(Math.abs(target - cur)));
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    clearIdle();
    clearSnapTimer();
    snapId++;
    snapping = false;
    if (unsubLenis) {
      unsubLenis();
      unsubLenis = null;
    } else {
      window.removeEventListener("scroll", onScroll);
    }
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    window.removeEventListener("touchstart", onTouchStart);
    window.removeEventListener("touchend", onTouchEnd);
    window.removeEventListener("touchcancel", onTouchEnd);
    window.removeEventListener("blur", onBlur);
    window.removeEventListener("scrollend", onScrollEnd);
    document.removeEventListener("visibilitychange", onVisibility);
  }

  if (lenis) {
    unsubLenis = lenis.on("scroll", onScroll);
    if (typeof unsubLenis !== "function") unsubLenis = null;
  }
  if (!lenis || !unsubLenis) {
    // Native scrolling (or a Lenis build whose on() returns nothing: fall back to window).
    window.addEventListener("scroll", onScroll, { passive: true });
  }
  window.addEventListener("wheel", onWheel, { passive: true });
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("pointerdown", onPointerDown, { passive: true });
  window.addEventListener("pointerup", onPointerUp, { passive: true });
  window.addEventListener("pointercancel", onPointerUp, { passive: true });
  window.addEventListener("touchstart", onTouchStart, { passive: true });
  window.addEventListener("touchend", onTouchEnd, { passive: true });
  window.addEventListener("touchcancel", onTouchEnd, { passive: true });
  window.addEventListener("blur", onBlur);
  window.addEventListener("scrollend", onScrollEnd, { passive: true });
  document.addEventListener("visibilitychange", onVisibility);

  return { snapTo, destroy };
}
