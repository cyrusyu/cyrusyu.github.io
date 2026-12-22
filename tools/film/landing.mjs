// Screenshots the real landing page with a rendered still in place of the live scene, plus the snowfall.
// node tools/film/landing.mjs <image, repo path> <width> <height> <scale> <out.jpg>
import { writeFileSync } from "node:fs";
import { openPage } from "./browser.mjs";
const [image, w, h, scale, out] = process.argv.slice(2);
const page = await openPage("tools/film/still.html", { log: false });
await page.send("Emulation.setDeviceMetricsOverride", { width: +w, height: +h, deviceScaleFactor: +scale, mobile: +w < 700 });
const origin = await page.evaluate("location.origin");
await page.send("Page.navigate", { url: `${origin}/index.html` });
for (let i = 0; i < 100; i += 1) { await new Promise((r) => setTimeout(r, 300)); if (await page.evaluate("document.body?.classList.contains('world-ready')").catch(() => false)) break; }
await page.evaluate(`(async()=>{ const css=document.createElement('style'); css.textContent='.vignette,.grain{display:none}.hero__school,.hero__scroll{color:#fff;text-shadow:0 1px 10px rgba(11,26,42,.55)}.hero__scroll-line{background:rgba(255,255,255,.45)}html{scrollbar-width:none}'; document.head.append(css); const c=document.querySelector("[data-scene]"); const i=new Image(); i.src="/${image}"; await i.decode(); i.style.cssText="position:fixed;inset:0;width:100%;height:100%;object-fit:cover;z-index:0"; c.after(i); c.style.visibility="hidden";
  const s=document.createElement("canvas"); s.style.cssText="position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none"; i.after(s); const { createSnowfall }=await import("/js/film/snowfall.js"); const f=createSnowfall(s,{count:${+w < 700 ? 110 : 220}}); f.update(.016); await new Promise(r=>setTimeout(r,2500)); f.update(.016); })()`);
const { data } = await page.send("Page.captureScreenshot", { format: "jpeg", quality: 92 });
writeFileSync(out, Buffer.from(data, "base64"));
await page.close();
