// Stripe webhook verification (the "Stripe-Signature" scheme), with Web Crypto only so the same file
// runs in Supabase Edge Functions (Deno) and in the Node tests.
const enc = new TextEncoder();
export const TOLERANCE_SECONDS = 300;

async function hmacHex(secret, payload) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(payload)));
  return Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifyWebhook(rawBody, sigHeader, secret, now = Math.floor(Date.now() / 1000)) {
  if (!secret) throw new Error('Webhook secret is not set.');
  const parts = String(sigHeader || '').split(',').map((p) => p.trim().split('='));
  const t = Number(parts.find(([k]) => k === 't')?.[1]);
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!Number.isFinite(t) || sigs.length === 0) throw new Error('Missing or malformed signature.');
  const expected = await hmacHex(secret, `${t}.${rawBody}`);
  if (!sigs.some((s) => safeEqual(s, expected))) throw new Error('Signature does not match.');
  if (Math.abs(now - t) > TOLERANCE_SECONDS) throw new Error('Webhook is too old.');
  return JSON.parse(rawBody);
}

// Minimal form-encoded Stripe API call (no SDK needed).
export async function stripeApi(key, path, params = {}, method = 'POST') {
  const body = new URLSearchParams();
  const add = (prefix, v) => {
    if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) add(`${prefix}[${k}]`, x);
    else if (v !== undefined && v !== null) body.append(prefix, String(v));
  };
  for (const [k, v] of Object.entries(params)) add(k, v);
  const qs = method === 'GET' && [...body].length ? `?${body}` : '';
  const res = await fetch(`https://api.stripe.com/v1/${path}${qs}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: method === 'GET' ? undefined : body,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json?.error?.message || `Stripe error ${res.status}`);
  return json;
}
