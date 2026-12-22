// Contact sheet: node tools/film/sheet.mjs <out.jpg> <columns> <cell width> <image...>
import { writeFileSync } from "node:fs";
import { openPage } from "./browser.mjs";
const [out, cols, w, ...files] = process.argv.slice(2);
const page = await openPage("tools/film/sheet.html");
writeFileSync(out, Buffer.from((await page.evaluate(`sheet(${JSON.stringify(files)},${cols},${w})`)).split(",")[1], "base64"));
await page.close();
