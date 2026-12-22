// The real site at given stops, to compare with the film: node tools/film/live.mjs <w> <h> <out dir> <stop,...>   (writes live<stop>.jpg, prints what the page covers)
import { mkdirSync, writeFileSync } from "node:fs";
import { openPage } from "./browser.mjs";
const [w, h, out, stops] = process.argv.slice(2); mkdirSync(out, { recursive: true });
const page = await openPage("index.html", { ready: "document.querySelectorAll('[data-timeline] button,[data-timeline] a').length > 0" });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
await page.send("Emulation.setDeviceMetricsOverride", { width: +w, height: +h, deviceScaleFactor: 1, mobile: +w < 700 });
await page.evaluate("location.reload()").catch(() => {}); await wait(9000);
for (const s of stops.split(",")) {
  await page.evaluate(`document.querySelectorAll('[data-timeline] button,[data-timeline] a')[${s - 1}].click()`); await wait(8000);
  console.log(s, await page.evaluate(`(() => { const r = (q) => { const b = document.querySelector(q).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }; return JSON.stringify({ stage: r(".stage"), card: r("[data-stop-card]"), bar: r("[data-timeline]"), header: r(".header") }); })()`));
  writeFileSync(`${out}/live${s}.jpg`, Buffer.from((await page.send("Page.captureScreenshot", { format: "jpeg", quality: 85 })).data, "base64"));
}
await page.close();
