import { safeStorage } from './safeStorage.js';

// Live mode: paste your Supabase project URL and its publishable ("anon") key here, or on the
// #/setup page (which keeps them in this browser only). Leave both empty for demo mode.
// The anon key is designed to be public; row level security protects the data. Never put the
// service_role key here or anywhere in this folder.
export const SUPABASE_URL = '';
export const SUPABASE_ANON_KEY = '';

const LOCAL = 'lintel.config';

export function readConfig(storage = safeStorage()) {
  let local = {};
  try { local = JSON.parse(storage?.getItem(LOCAL) || '{}') || {}; } catch { /* ignore */ }
  const url = local.url || SUPABASE_URL;
  const key = local.key || SUPABASE_ANON_KEY;
  return { url, key, live: Boolean(url && key), fromBrowser: Boolean(local.url && local.key) };
}

export function validateConfig(url, key) {
  const errors = [];
  let u;
  try { u = new URL(url); } catch { /* handled */ }
  if (!u || u.protocol !== 'https:') errors.push('The project URL starts with https:// (find it in Supabase under Project Settings → API).');
  if (!key || key.length < 20) errors.push('Paste the publishable (anon) key.');
  // A service_role key bypasses every security rule. Refuse it outright.
  if (/service_role/.test(decodeJwtRole(key)) || /^sb_secret_/.test(key)) errors.push('That is a secret service_role key. Use the publishable (anon) key instead, and rotate the secret key if it was shared.');
  return errors;
}

function decodeJwtRole(key) {
  try { return JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role || ''; } catch { return ''; }
}

export function saveConfig(url, key, storage = safeStorage()) {
  storage.setItem(LOCAL, JSON.stringify({ url: url.trim(), key: key.trim() }));
}
export function clearConfig(storage = safeStorage()) { storage.removeItem(LOCAL); }
