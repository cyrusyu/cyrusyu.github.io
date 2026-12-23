// Runs on its own thread: unpacks a part's file (tools/parts/pack.mjs) and joins the bodies that move together, so
// neither ever holds up the page.
const files = new Map();

async function unpack(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const raw = new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
  const length = new DataView(raw.buffer).getUint32(0, true);
  const { meshes, parts } = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + length)));
  const data = raw.subarray(4 + length);
  const shapes = meshes.map(({ n, i: count, wide, min, step, at }) => {
    const position = new Float32Array(n * 3);
    const normal = new Int8Array(n * 3);
    for (let c = 0; c < 3; c += 1) for (let i = 0, v = 0, d = 0; i < n; i += 1) {
      const k = at + c * n + i;
      const zig = data[k] | (data[k + n * 3] << 8);
      v = (v + ((zig >>> 1) ^ -(zig & 1))) & 0xffff;
      position[i * 3 + c] = min[c] + v * step;
      d = (d + data[at + n * 6 + c * n + i]) & 0xff;
      normal[i * 3 + c] = d;
    }
    const index = new Uint32Array(count);
    const from = at + n * 9;
    for (let i = 0, top = 0; i < count; i += 1) {
      let back = 0;
      for (let k = 0; k < wide; k += 1) back |= data[from + k * count + i] << (8 * k);
      index[i] = top - back;
      if (!back) top += 1;
    }
    return { position, normal, index };
  });
  return parts.map((part) => ({ ...part, shape: shapes[part.mesh] }));
}

/** Each piece: a body, the matrix that puts it in its group (column by column), its colour and its finish. */
function join(parts, pieces) {
  const shapes = pieces.map((piece) => parts[piece.body].shape);
  const count = shapes.reduce((sum, shape) => sum + shape.position.length / 3, 0);
  const position = new Float32Array(count * 3);
  const normal = new Int8Array(count * 4);
  const color = new Uint8Array(count * 4);
  const finish = new Uint8Array(count * 4);
  const index = new (count > 65535 ? Uint32Array : Uint16Array)(shapes.reduce((sum, shape) => sum + shape.index.length, 0));
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let at = 0;
  let from = 0;
  pieces.forEach(({ matrix: m, scale: s, tint, feel }, k) => {
    const { position: p, normal: n, index: order } = shapes[k];
    const vertices = p.length / 3;
    for (let i = 0; i < vertices; i += 1) {
      const [x, y, z] = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
      const [a, b, c] = [n[i * 3] / s[0], n[i * 3 + 1] / s[1], n[i * 3 + 2] / s[2]];
      const to = at + i;
      const size = 127 / (Math.hypot(a, b, c) || 1);
      for (let r = 0; r < 3; r += 1) {
        const v = m[r] * x + m[r + 4] * y + m[r + 8] * z + m[r + 12];
        position[to * 3 + r] = v;
        if (v < min[r]) min[r] = v;
        if (v > max[r]) max[r] = v;
        normal[to * 4 + r] = Math.round(((m[r] / s[0]) * a + (m[r + 4] / s[1]) * b + (m[r + 8] / s[2]) * c) * size);
      }
      color.set(tint, to * 4);
      finish.set(feel, to * 4);
    }
    for (let i = 0; i < order.length; i += 1) index[from + i] = order[i] + at;
    at += vertices;
    from += order.length;
  });
  const center = min.map((v, r) => (v + max[r]) / 2);
  let far = 0;
  for (let i = 0; i < position.length; i += 3) far = Math.max(far, (position[i] - center[0]) ** 2 + (position[i + 1] - center[1]) ** 2 + (position[i + 2] - center[2]) ** 2);
  return { position, normal, color, finish, index, center, radius: Math.sqrt(far) };
}

onmessage = async ({ data: { id, url, plan } }) => {
  try {
    if (!plan) {
      const parts = await unpack(url);
      files.set(url, parts);
      postMessage({ id, result: parts.map(({ name, color, offset }) => ({ name, color, offset })) });
      return;
    }
    const result = plan.map((pieces) => join(files.get(url), pieces));
    files.delete(url);
    postMessage({ id, result }, result.flatMap((shape) => [shape.position, shape.normal, shape.color, shape.finish, shape.index].map((array) => array.buffer)));
  } catch (error) {
    postMessage({ id, error: String(error) });
  }
};
