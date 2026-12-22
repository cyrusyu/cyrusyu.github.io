// Works the motion grids out again without drawing the frames again:  node tools/film/flows.mjs <wide|tall> [segment,...] ["redo"]
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { openPage } from "./browser.mjs";
const [name, only = "", redo] = process.argv.slice(2), dir = `.film-cache/frames/${name}`, { gw, gh, cut } = JSON.parse(readFileSync(`${dir}/cut.json`)), [w, h] = name === "wide" ? [480, 270] : [240, 480];
const page = await openPage("tools/film/film.html", { log: false }); await page.evaluate(`setup(${w},${h})`); let n = 0; const began = Date.now();
for (const s of only ? only.split(",").map(Number) : cut.map((_, i) => i)) for (let i = cut[s].from; i <= cut[s].from + cut[s].frames; i++) { const file = `${dir}/${String(i).padStart(4, "0")}.flow`; if (!existsSync(file.replace(".flow", ".jpg"))) continue; if (!redo && existsSync(file) && statSync(file).size === gw * gh * 5) continue;
  writeFileSync(file, Buffer.from(await page.evaluate(`(async()=>{ shoot(${i},1); const m=motion(${i},${gw},${gh}); return new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result.split(",")[1]);f.readAsDataURL(new Blob([m]));}); })()`), "base64")); if (++n % 100 === 0) console.log(i, ((Date.now() - began) / n | 0) + " ms each"); }
console.log("grids", n); await page.close();
