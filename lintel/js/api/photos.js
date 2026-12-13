// Photos: resized in the browser before upload, so a phone photo of several MB becomes a
// ~300 KB JPEG. Demo mode keeps them in IndexedDB; live mode in Supabase Storage.
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_BYTES = 5 * 1024 * 1024;

export async function resizeImage(file, max = 1600, quality = 0.85) {
  if (!PHOTO_TYPES.includes(file.type)) throw new Error('Use a JPEG, PNG or WebP photo.');
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), hgt = Math.round(bmp.height * scale);
  const canvas = new OffscreenCanvas(w, hgt);
  canvas.getContext('2d').drawImage(bmp, 0, 0, w, hgt);
  bmp.close?.();
  return canvas.convertToBlob({ type: 'image/jpeg', quality });
}

let seq = 0;
const newRef = () => `local:${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function memoryPhotoStore() {
  const m = new Map();
  return {
    async put(blob) { const ref = newRef(); m.set(ref, blob); return ref; },
    async url(ref) { return m.has(ref) ? `memory:${ref}` : ''; },
    async remove(ref) { m.delete(ref); },
    async clear() { m.clear(); },
  };
}

export function idbPhotoStore(dbName = 'lintel-photos') {
  const urls = new Map();
  const open = () => new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('photos');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction('photos', mode);
      const out = fn(t.objectStore('photos'));
      t.oncomplete = () => { db.close(); resolve(out?.result); };
      t.onerror = () => { db.close(); reject(t.error); };
    });
  };
  return {
    async put(blob) { const ref = newRef(); await tx('readwrite', (s) => s.put(blob, ref)); return ref; },
    async url(ref) {
      if (urls.has(ref)) return urls.get(ref);
      const blob = await tx('readonly', (s) => s.get(ref));
      if (!blob) return '';
      const u = URL.createObjectURL(blob);
      urls.set(ref, u);
      return u;
    },
    async remove(ref) { await tx('readwrite', (s) => s.delete(ref)); },
    async clear() { await tx('readwrite', (s) => s.clear()); },
  };
}
