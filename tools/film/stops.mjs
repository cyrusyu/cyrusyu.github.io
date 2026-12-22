// Stills of resting points: node tools/film/stops.mjs <w> <h> <samples> <out dir> <stop,stop,...> ['{"look":"override"}']
import { mkdirSync, writeFileSync } from "node:fs";
import { openPage } from "./browser.mjs";
const [w, h, samples, out, stops, over = "{}"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const page = await openPage("tools/film/film.html");
console.log(JSON.stringify(await page.evaluate(`setup(${w},${h})`)));
for (const s of stops.split(",")) { const { info, url } = await page.evaluate(`still(${s},${samples},${over})`); writeFileSync(`${out}/stop${s}.jpg`, Buffer.from(url.split(",")[1], "base64")); console.log(s, JSON.stringify(info)); }
await page.close();
