// Runs the background check for an application, after the landlord's conditional yes and the
// renter's written consent. Only records a California landlord may consider are stored.
import { json, cors, filterConsiderable } from '../_shared/core.js';
import { providerFor } from '../_shared/screening.js';
import { admin, asCaller, callerId } from '../_shared/clients.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  const uid = await callerId(req);
  if (!uid) return json({ error: 'Sign in first.' }, 401);
  const { application_id } = await req.json().catch(() => ({}));
  if (!application_id) return json({ error: 'application_id is required.' }, 400);

  const caller = asCaller(req);
  const { data: app } = await caller.from('applications').select('id, landlord_id, renter_id, status, consent')
    .eq('id', application_id).maybeSingle();
  if (!app || app.landlord_id !== uid) return json({ error: 'Application not found.' }, 404);
  if (app.status !== 'conditional' || !app.consent) {
    return json({ error: 'A check needs a conditional yes and the renter’s consent first.' }, 409);
  }

  const { data: settings } = await caller.from('app_settings').select('demo_checks').single();
  try {
    const provider = providerFor({ demo: settings?.demo_checks !== false });
    const result = await provider.run({ applicantId: app.renter_id });
    const { records, excluded } = filterConsiderable(result.records);
    await admin().from('screening_results').upsert({
      application_id, records, excluded_count: excluded, provider: result.provider,
    });
    const { data: status, error } = await caller.rpc('app_run_check', { p_id: application_id });
    if (error) return json({ error: error.message }, 409);
    return json({ status });
  } catch (e) {
    return json({ error: (e as Error).message }, 501);
  }
});
