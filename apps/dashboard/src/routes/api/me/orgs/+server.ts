import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getServerSupabase, getUserIdFromRequest } from '$lib/utils/functions/supabase.server';

/**
 * GET /api/me/orgs
 * Authoritative membership lookup for the signed-in user, read with the service role.
 * The browser-side query can come back empty in the first seconds of a fresh session
 * (RLS sees an anon request), which used to bounce people to /signup until they refreshed.
 */
export const GET: RequestHandler = async ({ request }) => {
  const userId = await getUserIdFromRequest(request);
  if (!userId) return json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const supabase = getServerSupabase();
  const { data: members, error } = await supabase
    .from('organizationmember')
    .select('role_id, verified, organization_id')
    .eq('profile_id', userId);

  if (error) return json({ success: false, message: error.message }, { status: 500 });
  if (!members?.length) return json({ success: true, orgs: [] });

  const ids = [...new Set(members.map((m: any) => m.organization_id).filter(Boolean))];
  const { data: orgs } = await supabase
    .from('organization')
    .select('id, name, siteName')
    .in('id', ids);

  const byId: Record<string, any> = {};
  for (const o of orgs || []) byId[o.id] = o;

  return json({
    success: true,
    orgs: members.map((m: any) => ({
      id: m.organization_id,
      role_id: Number(m.role_id),
      verified: m.verified === true,
      name: byId[m.organization_id]?.name || '',
      siteName: byId[m.organization_id]?.siteName || ''
    }))
  });
};
