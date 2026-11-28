import type { RequestHandler } from './$types';
import { json } from '@sveltejs/kit';
import { getServerSupabase, getUserIdFromRequest } from '$lib/utils/functions/supabase.server';
import { ROLE } from '$lib/utils/constants/roles';
import { loadExerciseReport } from '$lib/utils/functions/report.server';

/** GET /api/reports/{exerciseId}?orgId=… — 逐題正確率 + 逐學生表現 */
export const GET: RequestHandler = async ({ request, url, params }) => {
  const userId = await getUserIdFromRequest(request);
  if (!userId) return json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const orgId = url.searchParams.get('orgId');
  if (!orgId) return json({ success: false, message: 'orgId is required' }, { status: 400 });

  const supabase = getServerSupabase();
  const { data: membership } = await supabase
    .from('organizationmember')
    .select('role_id, verified')
    .eq('organization_id', orgId)
    .eq('profile_id', userId)
    .maybeSingle();

  if (!membership || membership.verified !== true) {
    return json({ success: false, message: 'Organization access denied.' }, { status: 403 });
  }
  if (Number(membership.role_id) === ROLE.STUDENT) {
    return json({ success: false, message: '學生帳號不可以使用機構報告' }, { status: 403 });
  }

  try {
    const result = await loadExerciseReport(supabase, orgId, params.exerciseId);
    if (!result.report) {
      return json({ success: false, message: result.message || '找不到報告' }, { status: result.status });
    }
    return json({ success: true, ...result.report });
  } catch (err) {
    console.error('GET /api/reports/[exerciseId] error:', err);
    return json({ success: false, message: 'Failed to build report' }, { status: 500 });
  }
};
