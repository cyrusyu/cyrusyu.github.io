// Draws every frame of the film to .film-cache/frames/<name>/, coarsest pass first so problems show early.
// Stop it whenever you like: it carries on from the frames already there.
//   node tools/film/render.mjs <wide|tall> [stride, default 12] [segment,segment,...]
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { openPage } from "./browser.mjs";
export const SIZES = { wide: { w: 1920, h: 1080, gw: 160, gh: 90 }, tall: { w: 900, h: 1800, gw: 90, gh: 180 } };
const [name, stride = "12", only = ""] = process.argv.slice(2), { w, h, gw, gh } = SIZES[name], dir = `.film-cache/frames/${name}`, SAMPLES = 4;
mkdirSync(dir, { recursive: true });
const file = (i, ext) => `${dir}/${String(i).padStart(4, "0")}.${ext}`, save = (path, text) => { writeFileSync(`${path}.part`, Buffer.from(text, "base64")); renameSync(`${path}.part`, path); };
const done = (i) => existsSync(file(i, "jpg")) && existsSync(file(i, "flow"));
const open = async () => { const page = await openPage("tools/film/film.html", { log: false, exit: false }); await page.evaluate(`setup(${w},${h})`); return page; };
let page = await open(), failures = 0, drawn = 0; const cut = await page.evaluate("cut()"), total = cut.at(-1).from + cut.at(-1).frames + 1, began = Date.now();
writeFileSync(`${dir}/cut.json`, JSON.stringify({ w, h, gw, gh, total, cut, pins: await page.evaluate("pins()") }));
const wanted = only ? only.split(",").map(Number) : null, all = Array.from({ length: total }, (_, i) => i).filter((i) => !wanted || wanted.some((s) => i >= cut[s].from && i <= cut[s].from + cut[s].frames));
const coarse = all.filter((i) => i % +stride === 0 || cut.some((c) => c.from === i) || i === total - 1), passes = process.env.COARSE ? [coarse] : +stride > 1 ? [coarse, all] : [all];
for (const pass of passes) {
  for (const i of pass) {
    if (done(i)) continue;
    for (;;) {
      try {
        const work = page.evaluate(`(async()=>{ const o = shoot(${i},${SAMPLES}), m = motion(${i},${gw},${gh}); const c = document.getElementById("c"), blob = await new Promise((r) => c.toBlob(r, "image/jpeg", .97)); if (film.studio.renderer.getContext().isContextLost()) throw new Error("graphics reset"); const text = (b) => new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(b); }); return { ms: o.ms, samples: o.samples, picture: await text(blob), flow: await text(new Blob([m])) }; })()`);
        const out = await Promise.race([work, new Promise((_, no) => setTimeout(() => no(new Error("stuck")), 180000))]);
        if (out.picture.length < 60000) throw new Error("empty picture");
        save(file(i, "flow"), out.flow); save(file(i, "jpg"), out.picture); drawn++; failures = 0;
        if (drawn % 10 === 0) console.log(`${i} ${out.samples} samples ${(out.ms / 1000).toFixed(1)} s; ${drawn} drawn, ${((Date.now() - began) / drawn / 1000).toFixed(1)} s each`);
        break;
      } catch (error) {
        console.log(`frame ${i}: ${error.message.slice(0, 200)}`); if (++failures > 4) { console.log("giving up"); process.exit(1); }
        await page.close().catch(() => {}); await new Promise((r) => setTimeout(r, 5000)); page = await open();
      }
    }
  }
  console.log(`pass done: ${all.filter(done).length} of ${all.length}`);
}
await page.close(); console.log("finished"); process.exit(0);
