// Contact sheet of 3D models: node tools/film/props.mjs <out.jpg> <yaw> <model.glb...>
import { writeFileSync } from "node:fs";
import { openPage } from "./browser.mjs";
const [out, yaw, ...names] = process.argv.slice(2);
const page = await openPage("tools/film/props.html");
const { info, url } = await page.evaluate(`sheet(${JSON.stringify(names)},${yaw})`);
writeFileSync(out, Buffer.from(url.split(",")[1], "base64")); for (const [k, v] of Object.entries(info)) console.log(k, JSON.stringify(v).slice(0, 900));
await page.close();
