/** Loaded only if it's needed on this thread; with the page's release tag, as the film's own thread has no import map. */
const unpackMotion = async (...args) => (await import(`./unpack.js${new URL(import.meta.url).search}`)).unpackMotion(...args);

/**
 * Fetches the film a piece at a time and keeps the frames around the playhead decoded and on the graphics card.
 *
 * A piece (one drive between two stops) is a file: "FILM", the header's length, a JSON header, then groups of up
 * to 8 pictures. A group stands alone: its motion grids (deflated), then its H.264 pictures, the first a key picture.
 * Each file repeats the next one's first picture at its end, so arriving at a stop never waits for the next file.
 */
const GROUP = 8;
const MOST_IN_FLIGHT = 6;
const ENOUGH = 1.7e6; // bytes a second that keep the full-size film ahead of the playhead

/** Unpacks motion grids on another thread, or on this one where that isn't possible. */
function createUnpacker(version) {
  const jobs = new Map();
  let worker = null;
  let last = 0;
  const giveUp = () => {
    worker?.terminate();
    worker = null;
    for (const { args, yes, no } of jobs.values()) unpackMotion(...args).then(yes, no);
    jobs.clear();
  };
  try {
    worker = new Worker(new URL(`./unpack.js?v=${version}`, import.meta.url), { type: "module" });
    worker.onerror = giveUp;
    worker.onmessage = ({ data: { id, list, error } }) => {
      const job = jobs.get(id);
      jobs.delete(id);
      if (list) job?.yes(list);
      else job?.no(new Error(error));
    };
  } catch {
    worker = null;
  }
  return {
    unpack(...args) {
      if (!worker) return unpackMotion(...args);
      return new Promise((yes, no) => {
        last += 1;
        jobs.set(last, { args, yes, no });
        worker.postMessage({ id: last, args });
      });
    },
    close: () => worker?.terminate(),
  };
}

export function createReel({ stage, index, base, version, slots = 20, onTrouble, onSlow }) {
  const { gl } = stage;
  const pieces = index.pieces.map((piece) => ({ ...piece, state: "idle", header: null, groups: [], tries: 0 }));
  const ring = Array.from({ length: slots }, () => ({ frame: -1, picture: stage.texture(), motion: stage.texture(), cover: stage.texture(), flows: null }));
  const unpacker = createUnpacker(version);
  const flows = new Map(); // "piece:group" -> Float32Array[] | Promise
  let film = null; // which edit of the film: "wide-hi", "tall-lo", ...
  let edition = 0;
  let decoder = null;
  let config = "";
  let feed = []; // pictures waiting to go to the decoder
  let inFlight = new Set();
  let waiting = []; // decoded pictures not yet on the graphics card
  let lastOutput = 0;
  let loading = 0;
  let busySince = 0; // when the current stretch of downloading began, and what it has brought in
  let brought = 0;
  let troubles = 0;
  let closed = false;

  const pieceAt = (frame) => {
    let i = pieces.length - 1;
    while (i > 0 && frame < pieces[i].from) i -= 1;
    return i;
  };
  const slotOf = (frame) => ring.find((slot) => slot.frame === frame) ?? null;

  // ---------- Fetching ----------
  async function fetchPiece(i) {
    const piece = pieces[i];
    const mine = edition;
    piece.state = "loading";
    piece.film = film;
    const run = (piece.run = {}); // this download; a newer one for the same piece takes its place
    if (!loading) {
      busySince = performance.now();
      brought = 0;
    }
    loading += 1;
    piece.stop = new AbortController();
    try {
      const response = await fetch(`${base}${piece.film}-${String(i).padStart(2, "0")}.film?v=${version}`, { signal: piece.stop.signal });
      if (!response.ok) throw new Error(`Film piece ${i}: ${response.status}`);
      const reader = response.body.getReader();
      let held = new Uint8Array(Math.max(1 << 20, Number(response.headers.get("content-length")) || 0));
      let length = 0;
      let at = 0;
      let header = null;
      let next = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (mine !== edition || piece.run !== run) return;
        if (value) {
          if (length + value.length > held.length) {
            const bigger = new Uint8Array(Math.max(held.length * 2, length + value.length));
            bigger.set(held.subarray(0, length));
            held = bigger;
          }
          held.set(value, length);
          length += value.length;
          brought += value.length;
          const seconds = (performance.now() - busySince) / 1000;
          if (seconds > 1.6 && brought / seconds < ENOUGH) onSlow?.();
        }
        if (!header && length >= 8) {
          const size = new DataView(held.buffer).getUint32(4, true);
          if (length >= 8 + size) {
            header = JSON.parse(new TextDecoder().decode(held.subarray(8, 8 + size)));
            header.description = Uint8Array.from(atob(header.description), (c) => c.charCodeAt(0));
            piece.header = header;
            at = 8 + size;
          }
        }
        // Hand over each group as soon as all of it is here.
        while (header && next < header.groups.length) {
          const { motion, pictures } = header.groups[next];
          const size = pictures.reduce((sum, n) => sum + n, motion);
          if (length < at + size) break;
          const group = { motion: held.slice(at, at + motion), pictures: [] }; // (a copy: it goes to the other thread)
          at += motion;
          for (const n of pictures) {
            group.pictures.push(held.subarray(at, at + n));
            at += n;
          }
          piece.groups[next] = group;
          next += 1;
        }
        if (done) break;
      }
      if (!header || next < header.groups.length) throw new Error(`Film piece ${i} was cut short`);
      piece.state = "ready";
    } catch (error) {
      if (mine !== edition || piece.run !== run) return;
      piece.state = "idle";
      if (error.name === "AbortError") return void Object.assign(piece, { header: null, groups: [] });
      piece.tries += 1;
      piece.retryAt = performance.now() + Math.min(8000, 500 * 2 ** piece.tries);
      if (piece.tries > 6) onTrouble?.(error);
    } finally {
      if (mine === edition) loading -= 1;
    }
  }
  /** Fetches the pieces in `order`, two at a time; `only` drops any other download to make room for them. */
  function load(order, only = false) {
    if (only) for (const [i, piece] of pieces.entries()) if (piece.state === "loading" && !order.includes(i)) piece.stop.abort();
    for (const i of order) {
      if (loading >= 2) return;
      const piece = pieces[i];
      if (piece?.state === "idle" && !(piece.retryAt > performance.now())) fetchPiece(i);
    }
  }

  // ---------- Decoding ----------
  function openDecoder(header) {
    decoder?.state !== "closed" && decoder?.close();
    const mine = (decoder = new VideoDecoder({
      output(picture) {
        if (mine !== decoder || closed) return picture.close();
        lastOutput = performance.now();
        const frame = Math.round(picture.timestamp / 1000);
        inFlight.delete(frame);
        waiting.push({ frame, picture });
      },
      error(error) {
        if (mine !== decoder) return;
        console.warn("Film decoder:", error);
        dropWork();
        config = "";
        decoder = null;
        troubles += 1;
        if (troubles > 3) onTrouble?.(error);
      },
    }));
    decoder.configure({ codec: header.codec, codedWidth: header.width, codedHeight: header.height, description: header.description, optimizeForLatency: true, ...(header.colorSpace && { colorSpace: header.colorSpace }) });
  }
  function dropWork() {
    feed = [];
    inFlight = new Set();
    for (const { picture } of waiting) picture.close();
    waiting = [];
  }
  function pump() {
    while (feed.length && inFlight.size + waiting.length < MOST_IN_FLIGHT) {
      const { frame, data, key, header, film: from } = feed[0];
      if (key) {
        const wanted = `${from}:${header.codec}:${header.description.join()}`;
        if (config !== wanted || !decoder || decoder.state !== "configured") {
          if (inFlight.size) return; // let the last pictures of the old settings out first
          config = wanted;
          openDecoder(header);
        }
      } else if (!decoder || decoder.state !== "configured") {
        feed.shift();
        continue;
      }
      feed.shift();
      inFlight.add(frame);
      if (inFlight.size === 1) lastOutput = performance.now();
      decoder.decode(new EncodedVideoChunk({ type: key ? "key" : "delta", timestamp: frame * 1000, data }));
    }
    // Some decoders hold their last pictures back until told that no more are coming.
    if (!feed.length && inFlight.size && !decoder.flushing && performance.now() - lastOutput > 50) {
      const mine = decoder;
      mine.flushing = true;
      mine.flush().catch(() => {}).finally(() => {
        mine.flushing = false;
        if (mine === decoder) inFlight.clear();
      });
    }
  }

  // ---------- Keeping the right frames ----------
  function motionOf(i, g) {
    const key = `${pieces[i].film}:${i}:${g}`;
    if (!flows.has(key)) {
      const { header, groups } = pieces[i];
      const count = Math.min(GROUP, pieces[i].frames - g * GROUP);
      const work = unpacker.unpack(groups[g].motion, count, header.gw, header.gh, header.step).then((list) => flows.has(key) && flows.set(key, list)).catch(() => flows.delete(key));
      flows.set(key, work);
      if (flows.size > 12) flows.delete(flows.keys().next().value);
    }
    const list = flows.get(key);
    return Array.isArray(list) ? list : null;
  }
  const groupsAround = (frame, dir) => {
    // [piece, group] pairs in the order they will be needed.
    const list = [];
    let f = Math.floor(frame);
    for (let n = 0; n < 2; n += 1) {
      if (f < 0 || f > index.total) break;
      const i = pieceAt(f);
      const g = Math.floor((f - pieces[i].from) / GROUP);
      list.push([i, g]);
      const start = pieces[i].from + g * GROUP;
      f = dir < 0 ? start - 1 : Math.min(start + GROUP, i < pieces.length - 1 ? pieces[i + 1].from : Infinity);
    }
    return list;
  };

  return {
    pieces,
    pieceAt,
    get film() { return film; },
    get size() { return ring[0].picture; },
    /**
     * Switches to another edit (shape or size) of the same film; the frame numbers are the same in all of them.
     * `gently`: only the size differs, so what has already arrived is still good, and nothing on screen changes.
     */
    choose(name, gently = false) {
      if (name === film) return;
      film = name;
      if (gently) {
        for (const piece of pieces) {
          if (piece.state !== "loading") continue;
          piece.stop?.abort();
          Object.assign(piece, { state: "idle", run: null, header: null, groups: [], tries: 0, retryAt: 0 });
        }
        return;
      }
      edition += 1;
      loading = 0;
      dropWork();
      flows.clear();
      for (const piece of pieces) {
        piece.stop?.abort();
        Object.assign(piece, { state: "idle", header: null, groups: [], tries: 0, retryAt: 0 });
      }
      for (const slot of ring) slot.stale = true; // still shown until the new ones arrive
    },
    load,
    /** Starts whatever is missing for playing from `frame` in direction `dir`. True when only decoding is behind. */
    want(frame, dir) {
      const first = Math.floor(frame);
      const plan = groupsAround(frame, dir);
      const keepFrom = dir < 0 ? first - 2 * GROUP : first - 1;
      const keepTo = dir < 0 ? first + 2 : first + 2 * GROUP + 1;
      // Drop queued work that is no longer near the playhead (whole groups only: pictures build on each other).
      if (feed.length && (feed[0].last < keepFrom || feed[0].first > keepTo)) feed = [];
      let behind = false;
      for (const [i, g] of plan) {
        const piece = pieces[i];
        const group = piece.groups[g];
        if (!group) continue;
        motionOf(i, g);
        const start = piece.from + g * GROUP;
        const from = dir < 0 ? start : Math.max(start, first);
        const to = Math.min(start + group.pictures.length - 1, dir < 0 ? first + 1 : Infinity);
        let missing = false;
        for (let f = from; f <= to; f += 1) {
          const slot = slotOf(f);
          if ((!slot || slot.stale) && !inFlight.has(f) && !waiting.some((w) => w.frame === f) && !feed.some((w) => w.frame === f)) missing = true;
        }
        if (missing && !feed.some((w) => w.first === start)) {
          group.pictures.forEach((data, k) => feed.push({ frame: start + k, data, key: k === 0, header: piece.header, film: piece.film, first: start, last: start + group.pictures.length - 1 }));
        }
        behind ||= missing;
      }
      pump();
      return behind;
    },
    /** Moves decoded pictures onto the graphics card, a few per screen refresh so none of them is held up. */
    settle(frame, dir, most = 2) {
      const first = Math.floor(frame);
      // With the next few pictures in place there is no hurry: one at a time, so no refresh carries three.
      let ready = 0;
      while (ready < 4 && slotOf(first + (dir < 0 ? -ready : 1 + ready))?.stale === false) ready += 1;
      if (ready >= 4) most = 1;
      else if (ready >= 2) most = Math.min(most, 2);
      const score = (f) => (f < 0 ? Infinity : dir < 0 ? (f > first + 1 ? 1000 + f - first : first - f) : f < first ? 1000 + first - f : f - first);
      let moved = 0;
      while (waiting.length && moved < most) {
        const { frame: f, picture } = waiting.shift();
        const mine = slotOf(f);
        let slot = mine;
        if (!slot) {
          slot = ring.reduce((worst, s) => (score(s.stale ? -1 : s.frame) > score(worst.stale ? -1 : worst.frame) ? s : worst));
          // Never give up the frame on screen, or one needed sooner than this one.
          if (score(slot.stale ? -1 : slot.frame) <= score(f)) slot = null;
        }
        if (slot && (!mine || mine.stale)) {
          stage.picture(slot.picture, picture, picture.displayWidth, picture.displayHeight);
          Object.assign(slot, { frame: f, flows: null, stale: false });
          moved += 1;
        }
        picture.close();
      }
      pump();
    },
    /** The textures for frame `f`, or null when it isn't ready. */
    frame(f) {
      const slot = slotOf(f);
      return slot && !(slot.stale && ring.some((s) => s.frame >= 0 && !s.stale)) ? slot : null;
    },
    /** How frame `f` moves into the next one, as a texture; null until it is unpacked. */
    motion(f) {
      const slot = slotOf(f);
      if (!slot) return null;
      if (!slot.flows) {
        const i = pieceAt(f);
        const g = Math.floor((f - pieces[i].from) / GROUP);
        const list = pieces[i].groups[g] && motionOf(i, g);
        const one = list?.[f - pieces[i].from - g * GROUP];
        if (!one) return null;
        const { gw, gh } = pieces[i].header;
        stage.vectors(slot.motion, slot.cover, one, gw, gh);
        slot.flows = { grid: [gw, gh], car: one.rides && one.car };
      }
      return slot;
    },
    close() {
      closed = true;
      unpacker.close();
      edition += 1;
      dropWork();
      if (decoder && decoder.state !== "closed") decoder.close();
      for (const piece of pieces) piece.stop?.abort();
      void gl;
    },
  };
}
