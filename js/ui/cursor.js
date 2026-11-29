/* Custom cursor + magnetic elements. Plain ES module, no dependencies. */

const HOVER_SELECTOR = "a, button, summary, [data-cursor]";

function isDisabled() {
  return (
    window.matchMedia("(pointer: coarse)").matches ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

let cursorStarted = false;

export function initCursor() {
  if (cursorStarted || isDisabled()) return;
  cursorStarted = true;

  const dot = document.createElement("div");
  dot.className = "cursor-dot";
  const ring = document.createElement("div");
  ring.className = "cursor-ring";
  const label = document.createElement("span");
  label.className = "cursor-ring__label";
  ring.appendChild(label);
  dot.setAttribute("aria-hidden", "true");
  ring.setAttribute("aria-hidden", "true");
  document.body.append(ring, dot);
  document.documentElement.classList.add("has-custom-cursor");

  let tx = -100, ty = -100; // target (pointer)
  let rx = -100, ry = -100; // ring position
  let visible = false;
  let first = true;
  let raf = 0;

  const setVisible = (v) => {
    visible = v;
    dot.classList.toggle("is-hidden", !v);
    ring.classList.toggle("is-hidden", !v);
  };

  const draw = () => {
    rx += (tx - rx) * 0.18;
    ry += (ty - ry) * 0.18;
    if (Math.abs(tx - rx) < 0.05 && Math.abs(ty - ry) < 0.05) {
      rx = tx;
      ry = ty;
      raf = 0;
    } else {
      raf = requestAnimationFrame(draw);
    }
    ring.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%)`;
  };
  const kick = () => {
    if (!raf) raf = requestAnimationFrame(draw);
  };

  document.addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType === "touch") return;
      tx = e.clientX;
      ty = e.clientY;
      dot.style.transform = `translate3d(${tx}px, ${ty}px, 0) translate(-50%, -50%)`;
      if (first) {
        rx = tx;
        ry = ty;
        first = false;
      }
      if (!visible) setVisible(true);
      kick();
    },
    { passive: true }
  );

  document.addEventListener("pointerover", (e) => {
    const el = e.target instanceof Element ? e.target.closest(HOVER_SELECTOR) : null;
    if (!el) return;
    label.textContent = el.getAttribute("data-cursor-label") || "";
    ring.classList.toggle("has-label", !!label.textContent);
    ring.classList.add("is-hover");
  });

  document.addEventListener("pointerout", (e) => {
    const from = e.target instanceof Element ? e.target.closest(HOVER_SELECTOR) : null;
    if (from) {
      const to = e.relatedTarget instanceof Element ? e.relatedTarget.closest(HOVER_SELECTOR) : null;
      if (to !== from) {
        ring.classList.remove("is-hover", "has-label");
        if (!to) label.textContent = "";
      }
    }
    if (!e.relatedTarget) setVisible(false);
  });

  document.addEventListener("pointerdown", () => ring.classList.add("is-down"));
  const up = () => ring.classList.remove("is-down");
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
  document.documentElement.addEventListener("mouseleave", () => setVisible(false));
  document.documentElement.addEventListener("mouseenter", () => {
    if (!first) setVisible(true);
  });
  window.addEventListener("blur", up);
}

let magneticBound = new WeakSet();

export function initMagnetic(selector = "[data-magnetic]") {
  if (isDisabled()) return;
  const MAX = 14;
  const STRENGTH = 0.3;

  document.querySelectorAll(selector).forEach((el) => {
    if (magneticBound.has(el)) return;
    magneticBound.add(el);
    const inner = el.querySelector("[data-magnetic-inner]");
    const spring = "transform 0.5s cubic-bezier(.2,.8,.2,1)";

    const clamp = (v) => Math.max(-MAX, Math.min(MAX, v));
    const apply = (x, y, transition) => {
      el.style.transition = transition;
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      if (inner) {
        inner.style.transition = transition;
        inner.style.transform = `translate3d(${x * 1.5}px, ${y * 1.5}px, 0)`;
      }
    };

    el.addEventListener("pointerenter", () => {
      el.style.willChange = "transform";
      if (inner) inner.style.willChange = "transform";
    });
    el.addEventListener(
      "pointermove",
      (e) => {
        const r = el.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height / 2);
        apply(clamp(dx * STRENGTH), clamp(dy * STRENGTH), "transform 0.15s cubic-bezier(.2,.8,.2,1)");
      },
      { passive: true }
    );
    el.addEventListener("pointerleave", () => {
      apply(0, 0, spring);
    });
  });
}
