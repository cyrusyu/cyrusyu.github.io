// node render.mjs timeline.json out.mp4
// Steps the director through every frame in headless Chromium and pipes JPEG frames into ffmpeg.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [tlPath, out] = process.argv.slice(2);
const tl = JSON.parse(readFileSync(tlPath, "utf8"));
const total = Math.round(tl.duration * tl.fps);

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"].filter(
    (a) => process.env.MZ_GPU !== "1" || !a.includes("swiftshader")),
});
const page = await browser.newPage({ viewport: { width: tl.w, height: tl.h } });
page.on("pageerror", (e) => { console.error("page error:", e.message); process.exitCode = 1; });
await page.setContent(`<html><body style="margin:0;background:#000"><canvas id="c" width="${tl.w}" height="${tl.h}"></canvas></body></html>`);
await page.addScriptTag({ path: join(here, "node_modules/three/build/three.min.js") });
await page.addScriptTag({ path: join(here, "director.js") });
await page.evaluate((t) => window.MZ.init(t), tl);

if (process.env.MZ_STILLS) {  // preview: MZ_STILLS="1.5,8,20" writes out-1.5.jpg ... and exits
  const { writeFileSync } = await import("node:fs");
  for (const t of process.env.MZ_STILLS.split(",").map(Number)) {
    const url = await page.evaluate((x) => window.MZ.frame(x), t);
    writeFileSync(out.replace(/\.mp4$/, `-${t}.jpg`), Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
  }
  await browser.close();
  process.exit(process.exitCode || 0);
}

const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-framerate", String(tl.fps), "-i", "-",
  "-vf", "scale=1080:1920:flags=lanczos", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", out],
  { stdio: ["pipe", "inherit", "inherit"] });

const started = Date.now();
for (let f = 0; f < total; f++) {
  const url = await page.evaluate((t) => window.MZ.frame(t), f / tl.fps);
  const buf = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
  if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
  if (f % 150 === 0) console.log(`frame ${f}/${total} (${((Date.now() - started) / 1000).toFixed(0)}s)`);
}
ff.stdin.end();
await new Promise((r) => ff.on("close", r));
await browser.close();
console.log(`video done in ${((Date.now() - started) / 1000).toFixed(0)}s`);
