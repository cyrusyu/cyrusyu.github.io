// Supabase clients for edge functions. SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY
// are provided by the Edge Functions runtime; the service role key never leaves the server.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.119.2';

const url = Deno.env.get('SUPABASE_URL')!;

export const admin = (): SupabaseClient =>
  createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

// A client that acts as the caller, so row level security applies to everything it reads.
export const asCaller = (req: Request): SupabaseClient =>
  createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false },
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });

export async function callerId(req: Request): Promise<string | null> {
  const { data } = await asCaller(req).auth.getUser();
  return data.user?.id ?? null;
}
