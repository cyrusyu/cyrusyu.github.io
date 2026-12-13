// Receives Stripe events. Deploy with --no-verify-jwt: Stripe signs requests itself, and every
// request is checked against STRIPE_WEBHOOK_SECRET before anything is written.
import { json } from '../_shared/core.js';
import { verifyWebhook } from '../_shared/stripe.js';
import { admin } from '../_shared/clients.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const raw = await req.text();
  let event;
  try {
    event = await verifyWebhook(raw, req.headers.get('Stripe-Signature'), Deno.env.get('STRIPE_WEBHOOK_SECRET'));
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
  const db = admin();
  const obj = event.data?.object ?? {};

  switch (event.type) {
    case 'identity.verification_session.verified': {
      // Only the outcome is stored: Lintel never keeps ID images or document numbers.
      const uid = obj.metadata?.user_id;
      if (uid) {
        await db.from('verifications').upsert({
          user_id: uid, kind: 'identity', status: 'verified', provider: 'stripe_identity', provider_ref: obj.id,
          detail: {}, verified_at: new Date().toISOString(),
        });
      }
      break;
    }
    case 'identity.verification_session.requires_input':
    case 'identity.verification_session.canceled': {
      const uid = obj.metadata?.user_id;
      if (uid) {
        await db.from('verifications').upsert({
          user_id: uid, kind: 'identity', status: 'failed', provider: 'stripe_identity', provider_ref: obj.id,
          detail: { reason: obj.last_error?.code ?? event.type.split('.').pop() },
        });
      }
      break;
    }
    case 'invoice.paid':
      await db.from('invoices').update({ status: 'paid' }).eq('stripe_invoice_id', obj.id);
      break;
    case 'invoice.voided':
      await db.from('invoices').update({ status: 'void' }).eq('stripe_invoice_id', obj.id);
      break;
  }
  return json({ received: true });
});
