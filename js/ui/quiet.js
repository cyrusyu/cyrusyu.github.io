/**
 * Heavy one-off work (building a 3D view, decoding a batch of photos) can hold up a frame. It waits here
 * until nothing on the page has moved for a moment, and is done one piece at a time.
 */
let movedAt = performance.now();
const queue = [];
let timer = 0;
export let settle; // call once the first screens are in

/** Call whenever something is moving: scrolling, or the film playing. */
export const stir = () => (movedAt = performance.now());

function next() {
  timer = 0;
  if (!queue.length) return;
  const still = performance.now() - movedAt;
  if (still < queue[0].after || document.hidden) {
    timer = setTimeout(next, Math.max(60, queue[0].after - still));
    return;
  }
  const { work } = queue.shift();
  Promise.resolve().then(work).catch((error) => console.warn(error)).finally(() => {
    if (queue.length && !timer) timer = setTimeout(next, queue[0].after < 100 ? 16 : 120);
  });
}
/** Runs `work` once the page has been still for `after` ms. */
export function whenQuiet(work, after = 450) {
  queue.push({ work, after });
  if (!timer) timer = setTimeout(next, Math.min(60, after));
}
/** Resolves in the page's next still moment: splits a long build into pieces that never hold up a scroll. */
export const stillness = (after = 40) => new Promise((resolve) => {
  queue.unshift({ work: resolve, after }); // already under way: ahead of anything still waiting its turn
  if (timer) clearTimeout(timer);
  timer = setTimeout(next, 16);
});

/** What the first screens need (the film's first pieces) has arrived: the rest of the site may load. */
export const settled = new Promise((resolve) => (settle = resolve));

for (const type of ["scroll", "wheel", "touchstart", "touchmove", "keydown"]) window.addEventListener(type, stir, { capture: true, passive: true });
