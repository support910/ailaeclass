import type { RequestHandler } from './$types';
import { json } from '@sveltejs/kit';
import { getServerSupabase, getUserIdFromRequest } from '$lib/utils/functions/supabase.server';
import { ROLE } from '$lib/utils/constants/roles';
import { listExerciseSummaries } from '$lib/utils/functions/report.server';

/** GET /api/reports?orgId=… — 機構內每個練習／考試的成績摘要（老師／管理員） */
export const GET: RequestHandler = async ({ request, url }) => {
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
    const rows = await listExerciseSummaries(supabase, orgId);
    rows.sort((a, b) => {
      const at = a.last_submitted_at ? new Date(a.last_submitted_at).getTime() : 0;
      const bt = b.last_submitted_at ? new Date(b.last_submitted_at).getTime() : 0;
      return bt - at;
    });

    return json({
      success: true,
      roleId: Number(membership.role_id),
      exercises: rows,
      totals: {
        exercises: rows.length,
        submissions: rows.reduce((sum, r) => sum + r.submissions, 0),
        students: new Set(rows.map((r) => r.students)).size
      }
    });
  } catch (err) {
    console.error('GET /api/reports error:', err);
    return json({ success: false, message: 'Failed to build report' }, { status: 500 });
  }
};
