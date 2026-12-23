/**
 * The film on a thread of its own: decoding, copying pictures to the graphics card and drawing never hold up the
 * page's scrolling and clicks, nor the other way round. film.js is the other end of the line.
 */
const tag = new URL(import.meta.url).search; // the same release as the page: import maps don't reach in here
let player = null;
let target = 0;
let paused = true;
let running = false;
let pause = 0; // the timer between two unhurried pictures
let told = "";

function tick(now) {
  if (paused) return void (running = false);
  player.update(target, now);
  tell();
  const { rest } = player;
  if (rest === Infinity) running = false; // nothing moves: until the next order
  else if (rest) pause = setTimeout(next, rest);
  else requestAnimationFrame(tick);
}
function next() {
  pause = 0;
  requestAnimationFrame(tick);
}
/** Where the playhead is, for the page's card and timeline: only when something changed. */
function tell() {
  const { stats, still } = player;
  const news = JSON.stringify([stats.shown, stats.size, stats.leap, stats.aim, stats.loaded, still]);
  if (news === told) return;
  told = news;
  postMessage({ type: "state", stats, still, film: player.film });
}
function run() {
  paused = false;
  if (pause) {
    clearTimeout(pause);
    next();
  }
  if (running) return;
  running = true;
  requestAnimationFrame(tick);
}

const orders = {
  async open({ options }) {
    const [{ createPlayer }, { createReel }, { createStage }] = await Promise.all(["player", "reel", "stage"].map((name) => import(`./${name}.js${tag}`)));
    player = createPlayer({
      ...options,
      createReel,
      createStage,
      page: { still: (picture) => postMessage({ type: "still", picture }), film: (on) => postMessage({ type: "film", on }), again: run },
    });
    if (player.still) throw new Error("The film can't play on a thread of its own here");
    postMessage({ type: "ready" });
    run();
  },
  target({ to }) {
    target = to;
    run();
  },
  pause: () => (paused = true),
  resize({ screen }) {
    player.resize(screen);
    if (!paused) run();
  },
  leap({ frame }) {
    player.leapTo(frame);
    if (!paused) run();
  },
  doze({ on }) {
    player.doze(on);
    if (!paused) run();
  },
  pictured: ({ rest, shape }) => player.pictured(rest, shape),
  sleep() {
    paused = true;
    player.sleep();
  },
  wake: () => player.wake(),
};
let line = Promise.resolve(); // orders are carried out in turn, the first one taking a moment
addEventListener("message", ({ data }) => {
  line = line.then(() => orders[data.type](data)).catch((error) => postMessage({ type: "failed", reason: String(error?.message ?? error) }));
});
