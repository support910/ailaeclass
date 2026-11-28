import type { RequestHandler } from './$types';
import { json } from '@sveltejs/kit';
import { getServerSupabase, getUserIdFromRequest } from '$lib/utils/functions/supabase.server';
import { ROLE } from '$lib/utils/constants/roles';
import { loadExerciseReport } from '$lib/utils/functions/report.server';

function csvCell(value: unknown) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvRows(header: string[], rows: unknown[][]) {
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

/** GET /api/reports/{exerciseId}/csv?orgId=… — 下載逐學生＋逐題成績 */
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

  const result = await loadExerciseReport(supabase, orgId, params.exerciseId);
  if (!result.report) {
    return json({ success: false, message: result.message || '找不到報告' }, { status: result.status });
  }

  const { exercise, summary, questions, students } = result.report;

  const summaryBlock = [
    ['練習／考試', exercise.title],
    ['類型', exercise.assessment_type || ''],
    ['課程', exercise.course_title || ''],
    ['題目數', summary.question_count],
    ['提交次數', summary.submissions],
    ['學生人數', summary.students],
    ['平均分', summary.avg_total ?? ''],
    ['中位數', summary.median_total ?? ''],
    ['最高分', summary.max_total ?? ''],
    ['最低分', summary.min_total ?? ''],
    ['及格分', summary.passing_score ?? ''],
    ['及格率 %', summary.pass_rate ?? '']
  ];

  const studentBlock = csvRows(
    ['學生', '電郵', '提交次數', '最高分', '最後一次分數', '最後提交時間'],
    students.map((s) => [s.name, s.email || '', s.attempts, s.best_total ?? '', s.last_total ?? '', s.last_submitted_at || ''])
  );

  const questionBlock = csvRows(
    ['題號', '題目', '分數', '作答次數', '答對次數', '正確率 %'],
    questions.map((q, index) => [
      q.order ?? index + 1,
      q.title || q.name || '',
      q.points ?? '',
      q.attempts,
      q.correct,
      q.accuracy ?? ''
    ])
  );

  const csv = [
    '成績摘要',
    csvRows(['項目', '值'], summaryBlock as unknown[][]),
    '',
    '逐學生',
    studentBlock,
    '',
    '逐題正確率',
    questionBlock
  ].join('\r\n');

  const safeTitle = String(exercise.title || 'report').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60);

  return new Response('\uFEFF' + csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${safeTitle}.csv"`
    }
  });
};
