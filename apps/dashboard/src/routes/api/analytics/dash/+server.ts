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
 * Recent enrollments must only list students of the same school as the viewer.
 * Schools live in profile.school (added 2026-12 by migration). If the column is
 * absent or the viewer has no school set, the list stays unfiltered (graceful).
 */
async function filterSameSchool(
  supabase: any,
  userId: string | null,
  rows: any[]
): Promise<any[]> {
  if (!userId || rows.length === 0) return rows;
  const { data: me, error } = await supabase
    .from('profile')
    .select('school')
    .eq('id', userId)
    .maybeSingle();
  if (error || !me?.school) return rows;
  const ids = Array.from(new Set(rows.map((r) => r.profile_id)));
  const { data: peers } = await supabase.from('profile').select('id,school').in('id', ids);
  const allowed = new Set(
    (peers || []).filter((p: any) => (p.school || '') === me.school).map((p: any) => p.id)
  );
  return rows.filter((r) => allowed.has(r.profile_id));
}

async function getOrganisationAnalytics(
  orgId: string,
  userId: string | null
): Promise<OrganisationAnalytics> {
  const supabase = getServerSupabase();
  const analytics = getEmptyOrganisationAnalytics();
  // Run all queries in parallel
  const [statsResult, topCoursesResult, enrollmentsResult] = await Promise.all([
    supabase.from('dash_org_stats').select('*').eq('org_id', orgId),

    supabase
      .rpc('get_dash_org_top_courses', {
        org_id_arg: orgId
      })
      .order('completion_percentage', { ascending: false }),

    supabase.rpc('get_dash_org_recent_enrollments', {
      org_id_arg: orgId
    })
  ]);

  // Check for errors
  if (statsResult.error) {
    console.error(statsResult.error);
    throw new Error('Failed to fetch organisation analytics');
  }
  if (topCoursesResult.error) {
    console.error(topCoursesResult.error);
    throw new Error('Failed to fetch top courses');
  }
  if (enrollmentsResult.error) {
    console.error(enrollmentsResult.error);
    throw new Error('Failed to fetch enrollments');
  }

  // Set analytics data
  analytics.revenue = 0; // Hardcode until we implement payment
  analytics.numberOfCourses = statsResult.data?.[0]?.no_of_courses;
  analytics.totalStudents = statsResult.data?.[0]?.enrolled_students;

  analytics.topCourses = topCoursesResult.data.map((course) => ({
    id: course.course_id,
    title: course.course_title,
    enrollments: course.total_students,
    completion: course.completion_percentage
  }));

  analytics.enrollments = (
    await filterSameSchool(supabase, userId, enrollmentsResult.data || [])
  ).map((enrollment) => ({
    id: enrollment.profile_id,
    avatarUrl: enrollment.avatar_url,
    name: enrollment.fullname,
    courseId: enrollment.course_id,
    course: enrollment.course_title,
    date: enrollment.enrolled_at
  }));

  return analytics;
}
