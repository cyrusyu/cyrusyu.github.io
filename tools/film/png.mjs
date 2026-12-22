// Minimal 8-bit PNG reader (RGB, RGBA or palette-free grey), so the film tools need no packages.
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
export function readPng(path) {
  const b = readFileSync(path), idat = []; let p = 8, width, height, type, depth, lace;
  while (p < b.length) {
    const n = b.readUInt32BE(p), t = b.toString("latin1", p + 4, p + 8), d = b.subarray(p + 8, p + 8 + n);
    if (t === "IHDR") { width = d.readUInt32BE(0); height = d.readUInt32BE(4); depth = d[8]; type = d[9]; lace = d[12]; }
    if (t === "IDAT") idat.push(d);
    p += 12 + n;
  }
  const ch = { 0: 1, 2: 3, 4: 2, 6: 4 }[type];
  if (depth !== 8 || !ch || lace) throw new Error(`Unsupported PNG: depth ${depth}, type ${type}`);
  const raw = inflateSync(Buffer.concat(idat)), row = width * ch, out = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (row + 1)], s = y * (row + 1) + 1, o = y * row;
    for (let i = 0; i < row; i++) {
      const a = i >= ch ? out[o + i - ch] : 0, u = y ? out[o + i - row] : 0, c = y && i >= ch ? out[o + i - row - ch] : 0;
      const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c);
      out[o + i] = raw[s + i] + [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][f];
    }
  }
  return { width, height, channels: ch, data: out };
}
