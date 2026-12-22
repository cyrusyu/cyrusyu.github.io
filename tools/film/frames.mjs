// Single frames of the film: node tools/film/frames.mjs <w> <h> <samples> <out dir> <s:seconds or frame,...> ['{"look":"override"}']
import { mkdirSync, writeFileSync } from "node:fs";
import { openPage } from "./browser.mjs";
const [w, h, samples, out, list, over = "{}"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const page = await openPage("tools/film/film.html"); await page.evaluate(`setup(${w},${h})`); const cut = await page.evaluate("cut()");
for (const x of list.split(",")) { const [s, t] = x.split(":"), i = t === undefined ? +s : Math.min(cut[+s].from + cut[+s].frames, cut[+s].from + Math.round(+t * 30)); const { info, url } = await page.evaluate(`frame(${i},${samples},${over})`); writeFileSync(`${out}/${x.replace(":", "-")}.jpg`, Buffer.from(url.split(",")[1], "base64")); console.log(x, i, info.ms, JSON.stringify(info.spent)); }
await page.close();
