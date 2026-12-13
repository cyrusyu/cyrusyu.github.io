// Starts a Stripe Identity check (government ID + matching selfie) for the signed-in user and
// returns the hosted verification URL. The result arrives later through stripe-webhook.
import { json, cors } from '../_shared/core.js';
import { stripeApi } from '../_shared/stripe.js';
import { admin, callerId } from '../_shared/clients.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) return json({ error: 'ID verification is not connected yet.' }, 501);
  const uid = await callerId(req);
  if (!uid) return json({ error: 'Sign in first.' }, 401);

  const site = Deno.env.get('SITE_URL') ?? '';
  try {
    const session = await stripeApi(key, 'identity/verification_sessions', {
      type: 'document',
      metadata: { user_id: uid },
      options: { document: { require_matching_selfie: 'true' } },
      ...(site.startsWith('https://') ? { return_url: `${site}#/renter` } : {}),
    });
    await admin().from('verifications').upsert({
      user_id: uid, kind: 'identity', status: 'pending', provider: 'stripe_identity', provider_ref: session.id, detail: {},
    });
    return json({ url: session.url });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
});
