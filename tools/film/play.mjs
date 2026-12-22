// Drives the real page and reports how smoothly the film follows:
//   node tools/film/play.mjs <w> <h> <out dir> '<step> <step> ...'
// Steps: wait:ms  notch:n (wheel notches down, negative is up)  go:<nav name>  dot:n  shot:name  measure:ms (frame times and playhead steps)  eval:js  press:selector
import { mkdirSync, writeFileSync } from "node:fs";
import { openPage } from "./browser.mjs";
const [w, h, out, steps] = process.argv.slice(2), throttle = +(process.env.SLOW ?? 1), dpr = +(process.env.DPR ?? 1); mkdirSync(out, { recursive: true });
const page = await openPage("index.html?debug", { ready: "true" }), wait = (ms) => new Promise((r) => setTimeout(r, ms));
await page.send("Emulation.setDeviceMetricsOverride", { width: +w, height: +h, deviceScaleFactor: dpr, mobile: +w < 700 }); if (+w < 700) await page.send("Emulation.setTouchEmulationEnabled", { enabled: true });
if (process.env.REDUCED) await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }); if (process.env.NOCODEC) await page.send("Page.addScriptToEvaluateOnNewDocument", { source: "delete window.VideoDecoder" });
if (throttle > 1) await page.send("Emulation.setCPUThrottlingRate", { rate: throttle });
await page.evaluate("location.reload()").catch(() => {}); for (let i = 0; i < 200 && !(await page.evaluate("Boolean(window.__film)").catch(() => false)); i++) await wait(50);
const measure = `(ms) => new Promise((done) => { const rows = []; let t0 = 0, last = 0, was = __film.frame; const tick = (t) => { if (!t0) t0 = t; else rows.push([t - last, __film.frame - was]); last = t; was = __film.frame; if (t - t0 < ms) requestAnimationFrame(tick); else { const d = rows.map((r) => r[0]).sort((a, b) => a - b), m = rows.filter((r) => Math.abs(r[1]) > .001).map((r) => r[1] / r[0] * 1000); let jerk = 0; for (let i = 1; i < m.length; i++) jerk = Math.max(jerk, Math.abs(m[i] - m[i - 1])); done(JSON.stringify({ refreshes: rows.length, typical: +d[d.length >> 1].toFixed(1), worst: +d.at(-1).toFixed(1), over25ms: d.filter((x) => x > 25).length, moving: m.length, "frames/s": [Math.min(...m), Math.max(...m)].map((x) => +x.toFixed(1)), biggestSpeedJump: +jerk.toFixed(1), ...__film.stats, loaded: __film.stats.loaded?.join(" ") })); } }; requestAnimationFrame(tick); })`;
for (const step of steps.split(/\s+(?=\w+:)/)) { const at = step.indexOf(":"), kind = step.slice(0, at), arg = step.slice(at + 1);
  if (kind === "wait") await wait(+arg);
  else if (kind === "notch") for (let i = 0; i < Math.abs(+arg); i++) { await page.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: w / 2, y: h / 2, deltaX: 0, deltaY: 100 * Math.sign(+arg) }); await wait(60); }
  else if (kind === "go") await page.evaluate(`document.querySelector('[data-go="${arg}"]').click()`);
  else if (kind === "dot") await page.evaluate(`document.querySelectorAll('[data-timeline] button,[data-timeline] a')[${arg - 1}].click()`);
  else if (kind === "press") await page.evaluate(`document.querySelector(${JSON.stringify(arg)}).click()`);
  else if (kind === "eval") console.log("eval", await page.evaluate(arg));
  else if (kind === "measure") { const got = await Promise.race([page.evaluate(`(${measure})(${arg})`), wait(+arg + 6000).then(() => null)]); if (got) console.log("measure", got); else console.log("STUCK", await Promise.race([page.evaluate("JSON.stringify([document.visibilityState, document.hidden, performance.now(), __film.stats])"), wait(3000).then(() => "page not answering")]), await Promise.race([page.evaluate("new Promise((r) => { const n = performance.now(); requestAnimationFrame(() => r('next refresh after ' + (performance.now() - n))); })"), wait(3000).then(() => "no refreshes")])); }
  else if (kind === "shot") writeFileSync(`${out}/${arg}.jpg`, Buffer.from((await page.send("Page.captureScreenshot", { format: "jpeg", quality: 85 })).data, "base64")); }
await page.close();
