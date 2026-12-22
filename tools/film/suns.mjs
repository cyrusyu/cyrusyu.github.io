// Which sun positions light each stop ("#" lit), azimuth 0-345 in steps of 15: node tools/film/suns.mjs
import { openPage } from "./browser.mjs";
const page = await openPage("tools/film/film.html");
await page.evaluate("setup(320,180)");
for (const s of await page.evaluate("suns()")) console.log(s.stop, "camera at 0/90/180/270:", s.camera.join(" "), Object.entries(s.rows).map(([e, l]) => `\n   ${e} ${l}`).join(""));
await page.close();
