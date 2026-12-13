// Browser storage that never throws. Sandboxed frames (such as an embedded preview) can block
// localStorage and IndexedDB; the app then keeps its data in memory for the visit instead.
const memory = new Map();

function memoryStorage(kind) {
  if (!memory.has(kind)) {
    const m = new Map();
    memory.set(kind, { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, clear: () => m.clear() });
  }
  return memory.get(kind);
}

export function safeStorage(kind = 'localStorage', scope = globalThis) {
  try {
    const s = scope[kind];
    s.setItem('lintel.probe', '1');
    s.removeItem('lintel.probe');
    return s;
  } catch {
    return memoryStorage(kind);
  }
}

// Resolves true when IndexedDB can actually open a database here.
export function indexedDbWorks() {
  return new Promise((resolve) => {
    try {
      const req = globalThis.indexedDB.open('lintel-probe');
      req.onsuccess = () => { req.result.close(); resolve(true); };
      req.onerror = () => resolve(false);
      req.onblocked = () => resolve(false);
    } catch { resolve(false); }
  });
}
