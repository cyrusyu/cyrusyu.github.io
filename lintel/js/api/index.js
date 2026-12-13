// Picks the backend: Supabase when configured (js/config.js or #/setup), the in-browser demo
// otherwise. Views only ever talk to `api`.
import { readConfig } from '../config.js';
import { createLocalBackend } from './local.js';
import { memoryPhotoStore } from './photos.js';
import { indexedDbWorks } from '../safeStorage.js';

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.append(s);
  });
}

export async function createApi() {
  const cfg = readConfig();
  if (!cfg.live) return createLocalBackend(await indexedDbWorks() ? {} : { photos: memoryPhotoStore() });
  await loadScript(new URL('../../vendor/supabase/supabase.js', import.meta.url).href);
  const { createSupabaseBackend } = await import('./supabase.js');
  const client = globalThis.supabase.createClient(cfg.url, cfg.key, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });
  return createSupabaseBackend(client);
}
