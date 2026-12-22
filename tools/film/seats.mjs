// How the car stands at each stop: node tools/film/seats.mjs
import { openPage } from "./browser.mjs";
const page = await openPage("tools/film/film.html");
await page.evaluate(`setup(320,180)`);
for (const r of await page.evaluate(`seats()`)) console.log(JSON.stringify(r));
await page.close();
