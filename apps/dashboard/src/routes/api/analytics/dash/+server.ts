import {
  getServerSupabase,
  getUserIdFromRequest
} from '$lib/utils/functions/supabase.server';
import type { OrganisationAnalytics } from '$lib/utils/types/analytics';
import { json } from '@sveltejs/kit';

const CACHE_DURATION = 60 * 5; // 5 minutes

export async function POST({ setHeaders, request }) {
  const { orgId } = await request.json();

  if (!orgId) {
    return json({ success: false, message: 'Request is missing required fields' }, { status: 400 });
  }

  setHeaders({
    'cache-control': `max-age=${CACHE_DURATION}`,
    'content-type': 'application/json'
  });

  try {
    const userId = await getUserIdFromRequest(request);
    const analytics = await getOrganisationAnalytics(orgId, userId);

    return json(analytics, { status: 200 });
  } catch (error) {
    console.error('Failed to fetch organisation analytics', error);
    return json(getEmptyOrganisationAnalytics(), { status: 200 });
  }
}

function getEmptyOrganisationAnalytics(): OrganisationAnalytics {
  return {
    revenue: 0,
    numberOfCourses: 0,
    totalStudents: 0,
    topCourses: [],
    enrollments: []
  };
}

/**
 * School-scoped dashboard (2026-12):
 *   - "Total students" counts the viewer's own school (profile.school), not every
 *     member of the shared org (all schools share one org row).
 *   - Students only see the courses they are actually enrolled in (groupmember),
 *     so a card never links to a course that answers 403.
 *   - The right-hand list shows the latest registrations of the same school —
 *     school cohorts are created in batches, not through course enrolment.
 * If profile.school is missing (older DB) everything falls back to org-wide data.
 */
async function getOrganisationAnalytics(
  orgId: string,
  userId: string | null
): Promise<OrganisationAnalytics> {
  const supabase = getServerSupabase();
  const analytics = getEmptyOrganisationAnalytics();

  let school: string | null = null;
  let roleId: number | null = null;
  let groupIds: string[] = [];

  if (userId) {
    const { data: me } = await supabase
      .from('profile')
      .select('school')
      .eq('id', userId)
      .maybeSingle();
    school = (me as any)?.school || null;

    const { data: mem } = await supabase
      .from('organizationmember')
      .select('role_id')
      .eq('organization_id', orgId)
      .eq('profile_id', userId)
      .maybeSingle();
    roleId = (mem as any)?.role_id ?? null;

    const { data: gm } = await supabase
      .from('groupmember')
      .select('group_id')
      .eq('profile_id', userId);
    groupIds = (((gm as any[]) || []).map((g) => g.group_id).filter(Boolean)) as string[];
  }

  const isStudent = roleId === 3;

  // ---- students in the viewer's school
  let studentQuery = supabase.from('profile').select('id', { count: 'exact', head: true });
  if (school) studentQuery = studentQuery.eq('school', school);
  const { count: studentCount } = await studentQuery;
  analytics.totalStudents = studentCount ?? 0;

  // ---- courses
  let topCourses: OrganisationAnalytics['topCourses'] = [];

  if (isStudent) {
    const ids = groupIds.length ? groupIds : ['00000000-0000-0000-0000-000000000000'];
    const { data: myCourses } = await supabase
      .from('course')
      .select('id,title,status')
      .in('group_id', ids)
      .neq('status', 'DELETED');
    topCourses = (((myCourses as any[]) || [])).map((c) => ({
      id: c.id,
      title: c.title,
      enrollments: 0,
      completion: 0
    }));
    analytics.numberOfCourses = topCourses.length;
  } else {
    const [statsResult, topCoursesResult] = await Promise.all([
      supabase.from('dash_org_stats').select('*').eq('org_id', orgId),
      supabase
        .rpc('get_dash_org_top_courses', { org_id_arg: orgId })
        .order('completion_percentage', { ascending: false })
    ]);
    analytics.numberOfCourses = (statsResult.data as any)?.[0]?.no_of_courses ?? 0;
    topCourses = (((topCoursesResult.data as any[]) || [])).map((course) => ({
      id: course.course_id,
      title: course.course_title,
      enrollments: course.total_students,
      completion: course.completion_percentage
    }));
  }

  analytics.topCourses = topCourses;

  // ---- recent registrations (same school, newest first)
  let regQuery = supabase
    .from('profile')
    .select('id,fullname,email,avatar_url,created_at')
    .order('created_at', { ascending: false })
    .limit(30);
  if (school) regQuery = regQuery.eq('school', school);
  const { data: regs } = await regQuery;

  analytics.enrollments = (((regs as any[]) || [])).map((r) => ({
    id: r.id,
    avatarUrl: r.avatar_url,
    name: r.fullname || r.email,
    courseId: '',
    course: '',
    date: r.created_at
  }));

  analytics.revenue = 0;
  return analytics;
}
