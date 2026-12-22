// Enlarged part of a picture: node tools/film/crop.mjs <out.jpg> <image> <x> <y> <w> <h> <scale>
import { writeFileSync } from "node:fs";
import { openPage } from "./browser.mjs";
const [out, file, ...n] = process.argv.slice(2), [x, y, w, h, k] = n.map(Number);
const page = await openPage("tools/film/sheet.html");
writeFileSync(out, Buffer.from((await page.evaluate(`(async()=>{const i=new Image();i.src=${JSON.stringify("/" + file)};await i.decode();const c=document.createElement("canvas");c.width=${w * k};c.height=${h * k};c.getContext("2d").drawImage(i,${x},${y},${w},${h},0,0,c.width,c.height);return c.toDataURL("image/jpeg",.92)})()`)).split(",")[1], "base64"));
await page.close();
