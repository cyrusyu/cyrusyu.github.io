/**
 * Undoes the encoder's packing: each value was stored as its difference from what its neighbours predict.
 * For each frame gives how the scene moves, how the car (and its fire) moves, and which cells the car covers.
 */
export async function unpackMotion(bytes, count, gw, gh, step) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const raw = new Uint8Array(await new Response(stream).arrayBuffer());
  const cells = gw * gh;
  const plane = count * cells * 2;
  const scale = step / 16384;
  return Array.from({ length: count }, (_, f) => {
    const rides = raw.subarray(plane * 2 + f * cells, plane * 2 + (f + 1) * cells);
    const flow = new Float32Array(cells * 4); // the scene's motion, then the car's
    for (let axis = 0; axis < 2; axis += 1) {
      const from = (f * 2 + axis) * cells;
      for (let y = 0; y < gh; y += 1) for (let x = 0; x < gw; x += 1) {
        const at = y * gw + x;
        const i = at * 4 + axis;
        const zig = raw[from + at] | (raw[plane + from + at] << 8);
        const left = x ? flow[i - 4] : 0;
        const up = y ? flow[i - gw * 4] : 0;
        const guess = x && y ? left + up - flow[i - gw * 4 - 4] : x ? left : up;
        flow[i] = guess + ((zig >>> 1) ^ -(zig & 1));
      }
    }
    for (let i = 0; i < flow.length; i += 1) flow[i] *= scale;
    let covered = 0;
    let carX = 0;
    let carY = 0;
    for (let at = 0; at < cells; at += 1) if (rides[at]) {
      covered += 1;
      carX += flow[at * 4];
      carY += flow[at * 4 + 1];
    }
    if (!covered) return { flow, rides: null, car: [0, 0] };
    const car = [carX / covered, carY / covered];
    for (let at = 0; at < cells; at += 1) {
      flow[at * 4 + 2] = rides[at] ? flow[at * 4] : car[0];
      flow[at * 4 + 3] = rides[at] ? flow[at * 4 + 1] : car[1];
    }
    // Behind the car, the scene's motion is filled in from either side of it.
    for (let y = 0; y < gh; y += 1) for (let x = 0; x < gw; x += 1) {
      if (!rides[y * gw + x]) continue;
      let end = x;
      while (end < gw && rides[y * gw + end]) end += 1;
      const a = x ? (y * gw + x - 1) * 4 : (y * gw + Math.min(end, gw - 1)) * 4;
      const b = end < gw ? (y * gw + end) * 4 : a;
      for (let k = x; k < end; k += 1) {
        const t = (k - x + 1) / (end - x + 1);
        const i = (y * gw + k) * 4;
        flow[i] = flow[a] + (flow[b] - flow[a]) * t;
        flow[i + 1] = flow[a + 1] + (flow[b + 1] - flow[a + 1]) * t;
      }
      x = end;
    }
    return { flow, rides: rides.map((v) => v * 255), car };
  });
}

// This file is also run as a worker, so that unpacking never holds up the page.
if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data: { id, args } }) => {
    try {
      const list = await unpackMotion(...args);
      self.postMessage({ id, list }, list.flatMap((one) => (one.rides ? [one.flow.buffer, one.rides.buffer] : [one.flow.buffer])));
    } catch (error) {
      self.postMessage({ id, error: String(error) });
    }
  };
}
