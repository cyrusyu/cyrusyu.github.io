// The sharp picture of every resting point, and assets/film/index.json:  node tools/film/stills.mjs <wide|tall> [stop,stop,...]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { openPage } from "./browser.mjs";
const [name, only = ""] = process.argv.slice(2), [w, h] = name === "wide" ? [2560, 1440] : [1080, 2160], out = "assets/film", file = `${out}/index.json`; mkdirSync(out, { recursive: true });
const page = await openPage("tools/film/film.html"); await page.evaluate(`setup(${w},${h})`); const cut = await page.evaluate("cut()"), total = cut.at(-1).from + cut.at(-1).frames;
const index = existsSync(file) ? JSON.parse(readFileSync(file)) : { shapes: {} };
Object.assign(index, { total, turn: 0.95, pieces: cut }); index.shapes[name] = { aspect: w / h, focus: await page.evaluate("focus()") }; writeFileSync(file, JSON.stringify(index)); console.log(JSON.stringify(index.shapes[name].focus));
const ends = [...cut.map((c) => c.from), total]; for (const [n, i] of ends.entries()) { if (only && !only.split(",").includes(String(n))) continue;
  const r = await page.evaluate(`(async()=>{ const o=shoot(${i},8); const b=await new Promise(r=>document.getElementById("c").toBlob(r,"image/webp",.84)); return { ms:o.ms, poster: ${n===0} ? await (async()=>{ const [pw,ph]=${name==="wide"}?[1600,900]:[720,1440], k=new OffscreenCanvas(pw,ph), g=k.getContext("2d"); g.imageSmoothingQuality="high"; g.drawImage(document.getElementById("c"),0,0,pw,ph); const p=await k.convertToBlob({type:"image/webp",quality:.8}); return new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result.split(",")[1]);f.readAsDataURL(p);}); })() : null, text: await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result.split(",")[1]);f.readAsDataURL(b);}) }; })()`);
  if (r.poster) writeFileSync(`${out}/${name}-poster.webp`, Buffer.from(r.poster, "base64"));
  const data = Buffer.from(r.text, "base64"); writeFileSync(`${out}/${name}-stop-${String(n).padStart(2, "0")}.webp`, data); console.log(n, Math.round(data.length / 1024) + " kB", Math.round(r.ms / 1000) + " s"); }
await page.close();
