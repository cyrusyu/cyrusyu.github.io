// Bills the landlord's commission through Stripe once a lease is signed. Called by a Supabase
// Database Webhook on INSERT into public.invoices, with the header x-lintel-secret set to
// LINTEL_HOOK_SECRET. Deploy with --no-verify-jwt.
//
// Legal: a commission on a rental in California is broker compensation (B&P 10131(b)). Do not turn
// this on until a licensed broker of record is in place. See LEGAL-CHECKLIST.md.
import { json, invoiceFromLease } from '../_shared/core.js';
import { stripeApi, safeEqual } from '../_shared/stripe.js';
import { admin } from '../_shared/clients.ts';

Deno.serve(async (req) => {
  const hook = Deno.env.get('LINTEL_HOOK_SECRET') ?? '';
  if (!hook || !safeEqual(req.headers.get('x-lintel-secret') ?? '', hook)) return json({ error: 'Forbidden.' }, 403);
  const key = Deno.env.get('STRIPE_SECRET_KEY');
  if (!key) return json({ error: 'Stripe is not connected yet.' }, 501);

  const payload = await req.json().catch(() => ({}));
  const id = payload.record?.id ?? payload.invoice_id;
  const db = admin();
  const { data: inv } = await db.from('invoices')
    .select('id, landlord_id, rate, status, stripe_invoice_id, applications(listing_id, listings(rent, address, city))')
    .eq('id', id).maybeSingle();
  if (!inv) return json({ error: 'Invoice not found.' }, 404);
  if (inv.stripe_invoice_id || inv.status !== 'pending') return json({ skipped: true });

  const listing = inv.applications?.listings;
  const { amountCents, description } = invoiceFromLease({
    rent: Number(listing.rent), rate: Number(inv.rate), address: `${listing.address}, ${listing.city}`,
  });
  const { data: owner } = await db.auth.admin.getUserById(inv.landlord_id);

  try {
    const found = await stripeApi(key, 'customers/search', { query: `metadata['user_id']:'${inv.landlord_id}'` }, 'GET');
    const customer = found.data?.[0] ?? await stripeApi(key, 'customers', {
      email: owner.user?.email, metadata: { user_id: inv.landlord_id },
    });
    await stripeApi(key, 'invoiceitems', { customer: customer.id, amount: amountCents, currency: 'usd', description });
    const invoice = await stripeApi(key, 'invoices', {
      customer: customer.id, collection_method: 'send_invoice', days_until_due: 14,
      pending_invoice_items_behavior: 'include', metadata: { lintel_invoice: inv.id },
    });
    await stripeApi(key, `invoices/${invoice.id}/send`, {});
    await db.from('invoices').update({ status: 'sent', stripe_invoice_id: invoice.id }).eq('id', inv.id);
    return json({ sent: invoice.id });
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
});
