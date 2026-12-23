import { createPlayer } from "./player.js";
import { createReel } from "./reel.js";
import { createStage } from "./stage.js";

/**
 * The climb as a film. The page says where along it the visitor has scrolled to; the playhead follows at an
 * even pace, forwards or backwards, and every screen refresh gets a picture of its own (see stage.js).
 *
 * This is the page's side of it: the still pictures under the film, the window's size, and the player, which runs on
 * a thread of its own, or right here in browsers where it can't.
 *
 * Browsers that can't decode it frame by frame (no WebCodecs or WebGL2), and visitors who asked for reduced
 * motion or to save data, get the same stops as still pictures that fade from one to the next.
 *
 * @param {Object} o
 * @param {HTMLCanvasElement} o.canvas
 * @param {HTMLElement} o.stills  Holds the still picture already on the page, under the canvas.
 * @param {Object} o.index  assets/film/index.json
 * @param {string} o.base  Where the film's files are.
 * @param {string} o.version  Cache-busting tag.
 * @param {() => { left?: number, top?: number, bottom?: number }} o.cover  What the page covers at a stop, as shares of the screen.
 * @param {boolean} o.still  Still pictures only.
 * @param {boolean} o.light  A machine or connection to go easy on: the smaller film.
 * @param {boolean} o.fullHd  Draw at no more than full HD (integrated graphics, phones).
 */
export function createFilm({ canvas, stills, index, base, version, cover, still = false, light = false, fullHd = false, snow = true }) {
  const rests = [...index.pieces.map((piece) => piece.from), index.total];
  let player = null; // here, or null while it plays on the other thread
  let thread = null;
  let state = { stats: { shown: 0, aim: 0, speed: 0, starved: 0, size: light ? "lo" : "hi", leap: false }, still, film: "" };

  // ---------- Still pictures ----------
  let picture = stills.querySelector("img");
  let current = { rest: 0, shape: "" };
  let covering = 0;
  function place([x, y, w, h]) {
    const px = w >= 1 ? 50 : (x / (1 - w)) * 100;
    const py = h >= 1 ? 50 : ((1 - y - h) / (1 - h)) * 100;
    picture.style.objectPosition = `${px.toFixed(2)}% ${py.toFixed(2)}%`;
  }
  const page = {
    still({ rest, shape, url, place: at }) {
      const same = rest === current.rest && (shape === current.shape || !current.shape);
      current = { rest, shape };
      if (same) return picture && place(at);
      const mine = current;
      const next = new Image();
      next.alt = "";
      next.decoding = "async";
      next.fetchPriority = "high";
      next.src = url;
      next.decode().catch(() => {}).then(() => {
        if (current.rest !== mine.rest || current.shape !== mine.shape) return;
        const old = picture;
        picture = next;
        place(at);
        stills.append(next);
        if (player) player.pictured(rest, shape);
        else tell({ type: "pictured", rest, shape });
        next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: "ease-in-out" }).finished.catch(() => {}).then(() => old?.remove());
      });
    },
    film(on) {
      clearTimeout(covering);
      canvas.style.opacity = on ? "1" : "0";
      stills.style.visibility = "";
      // Once the film has faded in over it, the picture underneath is only more for the graphics chip to carry.
      if (on) covering = setTimeout(() => (stills.style.visibility = "hidden"), 900);
    },
  };

  // ---------- The player ----------
  function screen() {
    const width = window.innerWidth;
    const height = Math.max(1, window.innerHeight, stills.clientHeight);
    return { width, height, ratio: window.devicePixelRatio, covers: cover?.() ?? {}, shape: width / height < index.turn ? "tall" : "wide" };
  }
  const options = () => ({ index, base: new URL(base, document.baseURI).href, version, still, light, fullHd, snow, screen: screen() });
  function playHere() {
    player = createPlayer({ ...options(), canvas, createReel, createStage, page });
  }
  const tell = (order, hand = []) => thread?.postMessage(order, hand);
  let sent = NaN;
  let sentScreen = "";
  let started = 0;
  /** The other thread is no good on this browser: play it here after all, on a new canvas (the old one was given away). */
  function comeBack(reason) {
    if (!thread) return;
    console.warn("Playing the film on the page's own thread.", reason);
    clearTimeout(started);
    thread.terminate();
    thread = null;
    const fresh = canvas.cloneNode();
    canvas.replaceWith(fresh);
    canvas = fresh;
    page.film(false);
    playHere();
  }
  function playApart() {
    const drawing = canvas.transferControlToOffscreen();
    thread = new Worker(new URL(`./worker.js?v=${version}`, import.meta.url), { type: "module" });
    thread.onerror = (event) => comeBack(event.message);
    thread.onmessage = ({ data }) => {
      if (data.type === "state") state = data;
      else if (data.type === "still") page.still(data.picture);
      else if (data.type === "film") page.film(data.on);
      else if (data.type === "ready") clearTimeout(started);
      else if (data.type === "failed") comeBack(data.reason);
    };
    started = setTimeout(() => comeBack("It did not start"), 8000);
    const mine = options();
    sentScreen = JSON.stringify(mine.screen);
    tell({ type: "open", options: { ...mine, canvas: drawing } }, [drawing]);
  }
  const able = "transferControlToOffscreen" in HTMLCanvasElement.prototype && "VideoDecoder" in window && "DecompressionStream" in window;
  if (able && !still) {
    try {
      playApart();
    } catch (error) {
      if (thread) comeBack(error);
      else playHere();
    }
  } else playHere();

  const now = () => (player ? { stats: player.stats, still: player.still, film: player.film } : state);
  return {
    rests,
    get still() { return player ? player.still : state.still; },
    get frame() { return player ? player.frame : state.stats.shown; },
    get film() { return now().film; },
    get stats() { return { ...now().stats, apart: !player }; },
    /** Whether it needs an `update` at every refresh, rather than only when the target changes. */
    get driven() { return Boolean(player) && !player.still; },
    /** Nobody has touched the page for a while (or someone has again). */
    doze: (on) => (player ? player.doze(on) : tell({ type: "doze", on })),
    resize() {
      const next = screen();
      if (player) return player.resize(next);
      if (sentScreen === (sentScreen = JSON.stringify(next))) return;
      tell({ type: "resize", screen: next });
    },
    /** A link or timeline dot is taking the visitor to `frame`: if that's stops away, fade there now. */
    leapTo: (frame) => (player ? player.leapTo(frame) : tell({ type: "leap", frame })),
    /** Something covers the whole screen: stop drawing until the next `update`. */
    pause() {
      if (player || Number.isNaN(sent)) return;
      sent = NaN;
      tell({ type: "pause" });
    },
    /** Lets go of the film's graphics memory while a game has the screen. */
    sleep() {
      sent = NaN;
      if (player) player.sleep();
      else tell({ type: "sleep" });
    },
    wake: () => (player ? player.wake() : tell({ type: "wake" })),
    /** Moves the playhead towards `target` and draws. `time` is the screen refresh's own time, in ms. */
    update(target, time) {
      if (player) return player.update(target, time);
      if (target !== sent) tell({ type: "target", to: (sent = target) });
      return state.stats.shown;
    },
  };
}
