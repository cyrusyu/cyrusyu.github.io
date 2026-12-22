import { createReel } from "./reel.js";
import { createStage } from "./stage.js";

/**
 * The climb as a film. The page says where along it the visitor has scrolled to; the playhead follows at an
 * even pace, forwards or backwards, and every screen refresh gets a picture of its own (see stage.js).
 *
 * Browsers that can't decode it frame by frame (no WebCodecs or WebGL2), and visitors who asked for reduced
 * motion or to save data, get the same stops as still pictures that fade from one to the next.
 */
const PACE = 34; // film frames a second at ordinary speed (it was drawn at 30)
const LEAP = 3; // this many stops or more between the playhead and the page: fade across instead of racing there
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * @param {Object} o
 * @param {HTMLCanvasElement} o.canvas
 * @param {HTMLElement} o.stills  Holds the still picture already on the page, under the canvas.
 * @param {Object} o.index  assets/film/index.json
 * @param {string} o.base  Where the film's files are.
 * @param {string} o.version  Cache-busting tag.
 * @param {() => { left?: number, top?: number, bottom?: number }} o.cover  What the page covers at a stop, as shares of the screen.
 * @param {boolean} o.still  Still pictures only.
 * @param {boolean} o.light  A machine or connection to go easy on: the smaller film.
 * @param {boolean} o.fullHd  Draw at no more than full HD (integrated graphics).
 */
export function createFilm({ canvas, stills, index, base, version, cover, still = false, light = false, fullHd = false, snow = true }) {
  const rests = [...index.pieces.map((piece) => piece.from), index.total];
  const restBefore = (frame) => {
    let i = rests.length - 1;
    while (i > 0 && frame < rests[i]) i -= 1;
    return i;
  };
  let width = 1;
  let height = 1;
  let shape = "wide";
  let size = light ? "lo" : "hi";
  let covers = {};
  let stage = null;
  let reel = null;
  let shown = 0; // the playhead, in film frames
  let speed = 0;
  let aim = 0;
  let leap = null; // { from: texture, to: frame, clock }
  let aimSpeed = 0;
  let lastTarget = NaN;
  let parked = 0; // seconds since the page last moved
  let starved = 0;
  let waited = 0; // how long the film has been held up by its download
  let ahead = false; // gone on in still pictures, until the download catches up
  let clock = Math.random() * 100;
  let drift = 0;
  let last = 0;
  let visible = false;
  let kept = null; // texture for the picture being left in a leap
  let sharp = null; // { rest, texture, ready }
  let restingFor = 0;
  let switchOff = null; // WEBGL_lose_context, to hand the graphics memory back
  let drawn = null; // what was last drawn

  // ---------- Still pictures ----------
  const stillUrl = (rest) => `${base}${shape}-stop-${String(rest).padStart(2, "0")}.webp?v=${version}`;
  let picture = stills.querySelector("img");
  let pictureRest = 0;
  /** The film steps aside only once the picture under it is the right one. */
  function uncover() {
    if (!ahead || canvas.style.opacity === "0") return;
    visible = false;
    canvas.style.opacity = "0";
  }
  function showStill(rest) {
    if (rest === pictureRest) {
      if (picture?.complete) uncover();
      return;
    }
    pictureRest = rest;
    const next = new Image();
    next.alt = "";
    next.decoding = "async";
    next.fetchPriority = "high";
    next.src = stillUrl(rest);
    next.decode().catch(() => {}).then(() => {
      if (pictureRest !== rest) return;
      const old = picture;
      picture = next;
      frameStill();
      stills.append(next);
      uncover();
      next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: "ease-in-out" }).finished.catch(() => {}).then(() => old?.remove());
    });
  }
  function frameStill() {
    if (!picture) return;
    const [x, y, w, h] = viewAt(rests[pictureRest]);
    const px = w >= 1 ? 50 : (x / (1 - w)) * 100;
    const py = h >= 1 ? 50 : ((1 - y - h) / (1 - h)) * 100;
    picture.style.objectPosition = `${px.toFixed(2)}% ${py.toFixed(2)}%`;
  }

  // ---------- Framing ----------
  /** The part of the film's picture that fills the screen: [x, y, w, h], y from the bottom, all 0..1. */
  function viewAt(frame) {
    const { aspect, focus } = index.shapes[shape];
    const screen = width / height;
    const w = Math.min(1, screen / aspect);
    const h = Math.min(1, aspect / screen);
    const i = Math.min(restBefore(frame), rests.length - 2);
    const f = smooth(0, 1, (frame - rests[i]) / (rests[i + 1] - rests[i]));
    // Where each stop's subject should sit: the middle of the part of the screen the page leaves free.
    const place = (n) => {
      const spot = focus[n];
      if (!spot) return [(1 - w) / 2, (1 - h) / 2];
      const freeX = ((covers.left ?? 0) + 1) / 2;
      const freeY = 1 - ((covers.top ?? 0) + (covers.bottom ?? 1)) / 2;
      // ... without cutting off its far side, nor its near one when it can't all fit.
      const far = Math.max(spot[0] - freeX * w, spot[0] + spot[2] / 2 - w * 0.97);
      const x = Math.min(far, spot[0] - spot[2] / 2 - w * 0.04);
      // The car's wheels stay clear of a card below, even if a tall companion then loses its top.
      const foot = 1 - spot[1] - spot[3] / 2 - (1 - (covers.bottom ?? 1) + 0.05) * h;
      return [clamp(x, 0, 1 - w), clamp(Math.min(1 - spot[1] - freeY * h, foot), 0, 1 - h)];
    };
    const a = place(i);
    const b = place(i + 1);
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, w, h];
  }
  function choose() {
    reel?.choose(`${shape}-${size}`);
  }
  function resize() {
    width = window.innerWidth;
    height = Math.max(window.innerHeight, stills.clientHeight);
    covers = cover?.() ?? {};
    const next = width / height < index.turn ? "tall" : "wide";
    if (next !== shape) {
      shape = next;
      sharp = null;
      const old = pictureRest;
      pictureRest = -1;
      showStill(old);
      choose();
    }
    if (stage) {
      const most = light || fullHd ? 1920 * 1080 : 2560 * 1440;
      const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(most / (width * height)));
      const w = Math.round(width * ratio);
      const h = Math.round(height * ratio);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      restingFor = 0;
    }
    frameStill();
  }

  // ---------- Setting up ----------
  function giveUp(reason) {
    if (!reel && still) return;
    console.warn("Showing still pictures instead of the film.", reason);
    still = true;
    reel?.close();
    reel = null;
    stage = null;
    leap = null;
    showStill(nearest(aim));
    canvas.style.opacity = "0";
  }
  /** Changes to the smaller film: a connection or a machine that can't keep up with the full one. */
  function shrink() {
    if (size === "lo") return;
    size = "lo";
    starved = 0;
    choose();
  }
  function open() {
    stage = createStage(canvas, { flakes: snow ? (light ? 150 : 260) : 0 });
    reel = createReel({ stage, index, base, version, slots: light || width * height < 5e5 ? 18 : 22, onTrouble: giveUp, onSlow: shrink });
    kept = stage.texture();
    drawn = null;
    switchOff = stage.gl.getExtension("WEBGL_lose_context");
    sharp = null;
    choose();
  }
  if (!still && !("VideoDecoder" in window && "DecompressionStream" in window)) still = true;
  shape = window.innerWidth / Math.max(1, window.innerHeight) < index.turn ? "tall" : "wide";
  if (!still) {
    try {
      open();
      canvas.addEventListener("webglcontextlost", (event) => {
        event.preventDefault();
        reel?.close();
        reel = stage = null;
        visible = false;
        canvas.style.opacity = "0";
        showStill(nearest(shown));
      });
      canvas.addEventListener("webglcontextrestored", () => {
        if (still) return;
        try {
          open();
          resize();
        } catch (error) {
          giveUp(error);
        }
      });
    } catch (error) {
      giveUp(error);
    }
  }
  resize();

  function nearest(frame) {
    const i = restBefore(frame);
    return i < rests.length - 1 && frame - rests[i] > rests[i + 1] - frame ? i + 1 : i;
  }
  /** Stops strictly between two places in the film. */
  const between = (a, b) => rests.filter((r) => r > Math.min(a, b) + 1 && r < Math.max(a, b) - 1).length;

  /** The sharper picture of a stop, laid over the film once it has come to rest there. */
  function sharpen(rest) {
    if (sharp?.rest === rest || canvas.width * canvas.height < 1.2e6) return;
    const mine = (sharp = { rest, texture: sharp?.texture ?? stage.texture(), ready: false, amount: 0 });
    fetch(stillUrl(rest))
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(r.status))))
      .then((blob) => createImageBitmap(blob))
      .then((bitmap) => {
        if (sharp === mine && stage) {
          stage.picture(mine.texture, bitmap, bitmap.width, bitmap.height);
          mine.ready = true;
        }
        bitmap.close();
      })
      .catch(() => {});
  }

  /** Keeps the picture on screen, to fade away from. (The canvas itself is emptied after every refresh.) */
  function capture() {
    if (drawn) stage.draw({ ...drawn, snowfall: null });
    stage.keep(kept);
  }

  function follow(dt) {
    const distance = aim - shown;
    const passing = between(shown, aim);
    if (!leap && passing >= LEAP) leap = { to: aim, clock: 0, held: false, ready: false };
    if (leap && !leap.ready) {
      // Wait for a fast scroll to settle somewhere, so it is one fade and not a string of them.
      if (Math.abs(aimSpeed) < 150) leap.settled = (leap.settled ?? 0) + dt;
      else leap.settled = 0;
      if (between(shown, aim) < LEAP && !leap.held) leap = null;
      else if (leap.settled > 0.05 && !leap.held) {
        leap.held = true;
        capture();
        shown = aim;
        speed = 0;
      }
    }
    if (leap?.held) {
      leap.age = (leap.age ?? 0) + dt;
      if (leap.fixed && (Math.abs(aim - leap.to) < 2 || leap.age > 2.5)) leap.fixed = false;
      if (!leap.fixed) shown = aim;
      return;
    }
    const fastest = PACE * (1 + 2.2 * Math.min(passing, LEAP)) * (distance < 0 ? 1.25 : 1);
    const wanted = Math.sign(distance) * Math.min(fastest, Math.abs(distance) * 5);
    speed += (wanted - speed) * (1 - Math.exp(-dt * 20)); // four times the 5 above: settles without swinging past
    let next = shown + speed * dt;
    if ((distance > 0 && next > aim) || (distance < 0 && next < aim) || Math.abs(aim - next) < 0.01) {
      next = aim;
      if (Math.abs(aimSpeed) < 1) speed = 0;
    }
    // Never past what has been decoded: a slow connection pauses the film, it doesn't skip it.
    const here = Math.floor(shown);
    if (next > shown) {
      let limit = here;
      while (limit < Math.ceil(next) && reel.frame(limit + 1)) limit += 1;
      if (next > limit) next = Math.max(shown, limit);
    } else if (next < shown) {
      let limit = Math.ceil(shown);
      while (limit > Math.floor(next) && reel.frame(limit - 1)) limit -= 1;
      if (next < limit) next = Math.min(shown, limit);
    }
    const moved = next - shown;
    if (Math.abs(moved) < Math.abs(speed * dt) * 0.2 && Math.abs(distance) > 0.5) speed *= 0.8;
    shown = next;
    // Held up by the download for a moment too long: go on in still pictures until it catches up.
    if (Math.abs(distance) > 8 && Math.abs(moved) < PACE * dt * 0.4) waited += dt;
    else waited = Math.max(0, waited - dt);
    if (waited > 1.2) {
      waited = 0;
      ahead = true;
    }
  }

  return {
    rests,
    get still() { return still; },
    get frame() { return shown; },
    get film() { return reel?.film ?? `${shape} stills`; },
    get stats() { return { shown, aim, speed, starved, size, leap: Boolean(leap), loaded: reel?.pieces.map((p) => p.state) }; },
    resize,
    /** A link or timeline dot is taking the visitor to `frame`: if that's stops away, fade there now. */
    leapTo(frame) {
      if (still || !stage || !visible || between(shown, frame) < LEAP - 1) return;
      leap = { to: clamp(frame, 0, index.total), clock: 0, age: 0, held: true, fixed: true };
      capture();
      shown = leap.to;
      speed = 0;
    },
    /** Lets go of the film's graphics memory while a game has the screen. */
    sleep() {
      reel?.close();
      reel = null;
      switchOff?.loseContext();
    },
    wake() {
      last = 0;
      if (still) return;
      if (switchOff) switchOff.restoreContext();
      else open();
    },
    /**
     * Moves the playhead towards `target` and draws. `now` is the screen refresh's own time, in ms.
     * Returns the playhead.
     */
    update(target, now) {
      const dt = last ? clamp((now - last) / 1000, 0, 0.1) : 0;
      last = now;
      const before = aim;
      aim = clamp(target, 0, index.total);
      // The page has stopped: rest on a frame that was filmed, never on a picture made up between two.
      parked = target === lastTarget ? parked + dt : 0;
      lastTarget = target;
      if (parked > 0.1) aim = Math.round(aim);
      if (dt) aimSpeed += ((aim - before) / dt - aimSpeed) * Math.min(1, dt * 20);
      if (still || !reel) {
        // Stills: the page's own cards and timeline still need to know where along the climb we are.
        shown = aim;
        const rest = nearest(aim);
        if (dt) showStill(rest);
        return shown;
      }
      if (ahead) {
        shown = aim;
        speed = 0;
        leap = null;
        showStill(nearest(aim));
        // Back to the film once there's enough of it here to go on with.
        ahead = !(Math.abs(aimSpeed) < 1 && reel.frame(Math.floor(shown)) && reel.pieces[reel.pieceAt(Math.min(shown, index.total - 0.001))].state === "ready");
      } else follow(dt);

      const dir = aim < shown - 0.01 || (leap && aim < shown) ? -1 : 1;
      const here = reel.pieceAt(Math.min(shown, index.total - 0.001));
      const there = reel.pieceAt(Math.min(aim, index.total - 0.001));
      const order = [here, there];
      if (ahead) order.length = 1; // the line is slow: all of it for where the visitor is
      else if (reel.pieces[here].header && shown > 0.5) order.push(there + 1, there + 2, there - 1);
      else order.push(there + 1);
      reel.load([...new Set(order)].filter((i) => i >= 0 && i < reel.pieces.length), ahead);
      const behind = reel.want(shown, dir);
      reel.settle(shown, dir, dt > 0.012 ? 3 : 2);

      const f = Math.min(Math.floor(shown), index.total);
      const t = shown - f;
      const a = reel.frame(f);
      const b = t > 0 ? reel.frame(f + 1) : null;
      // A machine that keeps running out of pictures it already has the data for gets the smaller film.
      if (behind && visible && Math.abs(aim - shown) > 2 && Math.abs(speed) < PACE * 0.5) starved += dt;
      else starved = Math.max(0, starved - dt * 0.2);
      if (starved > 0.7) shrink();
      if (!a || ahead) return shown;

      if (leap?.held) {
        leap.ready = true;
        leap.clock += dt;
        if (leap.clock > 0.75 && !leap.fixed) leap = null;
      }
      const moving = t > 0 ? reel.motion(f) : null;
      // At rest on a stop: ease in its sharper picture. It goes again as soon as the film moves off.
      const rest = rests.indexOf(Math.round(shown));
      const off = rest >= 0 ? Math.abs(shown - rests[rest]) : 9;
      restingFor = off < 0.01 && !leap ? restingFor + dt : 0;
      if (restingFor > 0.35) sharpen(rest);
      if (sharp) {
        const on = sharp.rest === rest && sharp.ready;
        sharp.amount = on && restingFor > 0 ? Math.min(1, sharp.amount + dt * 2.2) : on && off < 3 ? sharp.amount * (1 - smooth(0, 3, off)) : 0;
      }
      clock += dt;
      drift += speed * dt * 0.9;
      const scale = canvas.height / height;
      drawn = {
        a: a.picture,
        b: b?.picture,
        motion: moving?.motion,
        cover: moving?.cover,
        grid: moving?.flows.grid,
        car: moving?.flows.car,
        t: b && moving ? t : 0,
        view: viewAt(shown),
        looks: light || fullHd ? 3 : 5,
        old: leap?.held ? kept : null,
        leaving: leap ? 1 - smooth(0, 0.75, leap.clock) : 0,
        still: sharp?.amount > 0 ? sharp.texture : null,
        resting: sharp?.amount ?? 0,
        snowfall: snow ? { clock, scale, x: -drift * 1.4, y: drift * 0.5 } : null,
      };
      stage.draw(drawn);
      if (!visible) {
        visible = true;
        canvas.style.opacity = "1";
      }
      return shown;
    },
  };
}
