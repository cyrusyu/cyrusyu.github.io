// node tools/film/still.mjs <width> <height> <samples> <out dir> '<json: {name: look}>'
import { mkdirSync, writeFileSync } from "node:fs";
import { openPage } from "./browser.mjs";
const [w, h, samples, out, looks] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const page = await openPage("tools/film/still.html");
for (const [name, look] of Object.entries(JSON.parse(looks))) {
  const { info, url } = await page.evaluate(`still(${w},${h},${JSON.stringify(look)},${samples})`);
  writeFileSync(`${out}/${name}.jpg`, Buffer.from(url.split(",")[1], "base64")); console.log(name, JSON.stringify(info));
}
await page.close();
