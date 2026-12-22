// Packs the drawn frames into the files the site plays: assets/film/<edit>-<piece>.film, plus assets/film/index.json.
//   node tools/film/encode.mjs <wide|tall> [piece,piece,...]      (js/film/reel.js reads what this writes)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { openPage } from "./browser.mjs";
const EDITS = { wide: [["hi", 1920, 1080, 29], ["lo", 1280, 720, 29]], tall: [["hi", 900, 1800, 29], ["lo", 600, 1200, 29]] }; // name, size, compression at a gentle pace (lower is finer; fast frames get 4 more, stops 5 less)
const GROUP = 8, STEP = 3, [name, only = ""] = process.argv.slice(2), dir = `.film-cache/frames/${name}`, out = "assets/film", id = (i) => String(i).padStart(4, "0");
const { gw, gh, cut, pins } = JSON.parse(readFileSync(`${dir}/cut.json`)); mkdirSync(out, { recursive: true });
/** Stores each motion value as its difference from what its neighbours predict, low bytes then high, then deflates. */
function pack(frames, riders) {
  const cells = gw * gh, plane = frames.length * cells * 2, raw = new Uint8Array(plane * 2);
  frames.forEach((v, f) => { for (let a = 0; a < 2; a++) for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const i = (y * gw + x) * 2 + a, q = (k) => Math.round(v[k] / STEP), l = x ? q(i - 2) : 0, u = y ? q(i - gw * 2) : 0, d = q(i) - (x && y ? l + u - q(i - gw * 2 - 2) : x ? l : u), z = (d << 1) ^ (d >> 31), at = (f * 2 + a) * cells + y * gw + x; raw[at] = z & 255; raw[plane + at] = (z >> 8) & 255; } });
  return deflateRawSync(Buffer.concat([raw, ...riders]), { level: 9 });
}
/** How far the picture moves from each frame to the next, on average, in 1/1000ths of its width. */
const vectors = (b) => { if (b.length !== gw * gh * 5) throw new Error("old motion grid: run tools/film/flows.mjs"); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + gw * gh * 4)); };
const pace = (b) => { const v = vectors(b); let sum = 0; for (let i = 0; i < v.length; i += 2) sum += Math.hypot(v[i], v[i + 1]); return sum / (v.length / 2) / 16.384; };
const page = await openPage("tools/film/sheet.html"), todo = only ? only.split(",").map(Number) : cut.map((_, i) => i);
for (const s of todo) {
  const { from, frames } = cut[s], ids = Array.from({ length: frames + 1 }, (_, k) => from + k); const lacking = ids.filter((i) => !existsSync(`${dir}/${id(i)}.jpg`) || !existsSync(`${dir}/${id(i)}.flow`)); if (lacking.length) { console.log(`piece ${s}: ${lacking.length} frames not drawn yet`); continue; }
  const starts = []; for (let k = 0; k < frames; k += GROUP) starts.push(k);
  const grids = ids.map((i) => readFileSync(`${dir}/${id(i)}.flow`)), motion = starts.map((k) => { const g = grids.slice(k, Math.min(k + GROUP, frames)); return pack(g.map(vectors), g.map((b) => b.subarray(gw * gh * 4))); });
  const paces = grids.map(pace);
  for (const [size, w, h, q] of EDITS[name]) {
    const r = await page.evaluate(`(async()=>{ const files=${JSON.stringify(ids.map((i) => `/${dir}/${id(i)}.jpg`))}, quality=${JSON.stringify(paces.map((p, k) => Math.max(16, (frames > 200 ? -5 : 0) /* the flight is mostly open sky, where blocks show and cost little to avoid */ + (k < 3 || k > paces.length - 4 ? q - 5 : Math.round(q + 4 * Math.min(1, Math.max(0, (p - 5) / 12)))))))}, starts=new Set(${JSON.stringify(starts)}), chunks=[]; let config=null, wrong=null;
      const e=new VideoEncoder({ output:(c,m)=>{ const b=new Uint8Array(c.byteLength); c.copyTo(b); chunks.push(b); if(m?.decoderConfig) config=m.decoderConfig; }, error:(x)=>{ wrong=x; } });
      e.configure({ codec:${w * h > 1e6 ? '"avc1.640028"' : '"avc1.64001f"'}, width:${w}, height:${h}, framerate:30, hardwareAcceleration:"prefer-hardware", latencyMode:"quality", bitrateMode:"quantizer", avc:{format:"avc"} });
      const canvas=new OffscreenCanvas(${w},${h}), g=canvas.getContext("2d",{willReadFrequently:true});
      // Snow is nearly grey, and H.264 is careless with faint colours. They are stored about twice as strong; js/film/stage.js undoes it.
      const enrich=()=>{ const p=g.getImageData(0,0,${w},${h}), d=p.data; for(let i=0;i<d.length;i+=4){ const r=d[i]/255,e=d[i+1]/255,b=d[i+2]/255,y=.2126*r+.7152*e+.0722*b,R=r-y,G=e-y,B=b-y,m=Math.max(Math.abs(R),Math.abs(G),Math.abs(B)),k=2.2/(1+1.2*m),Y=.045+.91*y; d[i]=(Y+R*k)*255; d[i+1]=(Y+G*k)*255; d[i+2]=(Y+B*k)*255; } g.putImageData(p,0,0); }; g.imageSmoothingQuality="high";
      for(let k=0;k<files.length;k++){ const pic=await createImageBitmap(await (await fetch(files[k])).blob()); g.drawImage(pic,0,0,${w},${h}); pic.close(); enrich(); const f=new VideoFrame(canvas,{timestamp:k*33333}); e.encode(f,{keyFrame:starts.has(k),avc:{quantizer:quality[k]}}); f.close(); while(e.encodeQueueSize>4) await new Promise(r=>setTimeout(r,4)); if(wrong) throw wrong; }
      await e.flush(); const all=new Blob(chunks), text=await new Promise(r=>{const f=new FileReader();f.onload=()=>r(f.result.split(",")[1]);f.readAsDataURL(all);}); const d=new Uint8Array(config.description.buffer??config.description), cs=config.colorSpace; let s=""; for(const b of d) s+=String.fromCharCode(b);
      return { sizes:chunks.map(c=>c.length), text, codec:config.codec, description:btoa(s), colorSpace: cs ? { primaries:cs.primaries, transfer:cs.transfer, matrix:cs.matrix, fullRange:cs.fullRange } : null }; })()`);
    const pictures = Buffer.from(r.text, "base64"), groups = starts.map((k, g) => ({ motion: motion[g].length, pictures: r.sizes.slice(k, g === starts.length - 1 ? undefined : k + GROUP) }));
    const header = Buffer.from(JSON.stringify({ codec: r.codec, width: w, height: h, description: r.description, colorSpace: r.colorSpace, gw, gh, step: STEP, pins: ids.map((i) => pins[i]), groups })), body = []; let at = 0;
    groups.forEach((o, g) => { const n = o.pictures.reduce((a, b) => a + b, 0); body.push(motion[g], pictures.subarray(at, at + n)); at += n; });
    const top = Buffer.alloc(8); top.write("FILM"); top.writeUInt32LE(header.length, 4); const file = Buffer.concat([top, header, ...body]); writeFileSync(`${out}/${name}-${size}-${String(s).padStart(2, "0")}.film`, file);
    console.log(`piece ${s} ${size}: ${(file.length / 1048576).toFixed(1)} MB (motion ${(motion.reduce((a, m) => a + m.length, 0) / 1048576).toFixed(2)}), ${Math.round(file.length / (frames + 1) / 1024)} kB a frame`);
  }
}
await page.close();
