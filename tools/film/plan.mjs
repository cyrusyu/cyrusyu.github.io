// Exports the live site's camera bearings and parking spots for the film: node tools/film/plan.mjs
import { writeFileSync } from "node:fs";
import { openPage } from "./browser.mjs";
const page = await openPage("tools/film/film.html");
writeFileSync("tools/film/plan.json", JSON.stringify(await page.evaluate("window.live = true, setup(1440,810)"), null, 1));
await page.close();
