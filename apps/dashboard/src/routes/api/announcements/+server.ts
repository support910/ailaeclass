import type { RequestHandler } from './$types';
import { json } from '@sveltejs/kit';
import { getServerSupabase, getUserIdFromRequest } from '$lib/utils/functions/supabase.server';
import { ROLE } from '$lib/utils/constants/roles';

/**
 * 通告 / Announcement（參考 eClass 通告板）
 *
 * GET    /api/announcements?orgId=…[&limit=100]
 *        學生只見到 audience all/students、已發佈、未過期的通告；
 *        老師／管理員見到全部。
 * POST   /api/announcements        { orgId, title, content, audience, courseId?, pinned?, expiresAt? }
 * PATCH  /api/announcements        { id, …欄位 }（作者或機構 ADMIN）
 * DELETE /api/announcements?id=…   （作者或機構 ADMIN）
 *
 * 表：public.announcement（migration 07_apply_announcement.sql）
 */

const AUDIENCES = ['all', 'students', 'tutors'];
const MAX_TITLE = 200;
const MAX_CONTENT = 20000;

function isMissingTable(error: any) {
  const code = String(error?.code || '');
  return code === '42P01' || code === 'PGRST205' || /schema cache/i.test(String(error?.message || ''));
}

function migrationMissing() {
  return json(
    { success: false, message: 'announcement 表未建立：請先執行 07_apply_announcement.sql' },
    { status: 503 }
  );
}

async function getOrgRole(supabase: any, orgId: string, userId: string) {
  const { data } = await supabase
    .from('organizationmember')
    .select('role_id, verified')
    .eq('organization_id', orgId)
    .eq('profile_id', userId)
    .maybeSingle();

  if (!data || data.verified !== true) return null;
  return Number(data.role_id);
}

export const GET: RequestHandler = async ({ request, url }) => {
  const userId = await getUserIdFromRequest(request);
  if (!userId) return json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const orgId = url.searchParams.get('orgId');
  const limit = Math.min(Number(url.searchParams.get('limit')) || 100, 300);
  if (!orgId) return json({ success: false, message: 'orgId is required' }, { status: 400 });

  const supabase = getServerSupabase();
  const roleId = await getOrgRole(supabase, orgId, userId);
  if (roleId === null) {
    return json({ success: false, message: 'Organization access denied.' }, { status: 403 });
  }

  const isStudent = roleId === ROLE.STUDENT;
  const nowIso = new Date().toISOString();

  try {
    let query = supabase
      .from('announcement')
      .select(
        'id, organization_id, course_id, title, content, audience, is_pinned, published_at, expires_at, created_by, created_at'
      )
      .eq('organization_id', orgId)
      .order('is_pinned', { ascending: false })
      .order('published_at', { ascending: false })
      .limit(limit);

    if (isStudent) {
      query = query.in('audience', ['all', 'students']).lte('published_at', nowIso);
    }

    const { data: rows, error } = await query;
    if (error) {
      if (isMissingTable(error)) return migrationMissing();
      throw error;
    }

    const visible = (rows || []).filter((row: any) => {
      if (!isStudent) return true;
      return !row.expires_at || new Date(row.expires_at).getTime() > Date.now();
    });

    const courseIds = [...new Set(visible.map((r: any) => r.course_id).filter(Boolean))];
    const authorIds = [...new Set(visible.map((r: any) => r.created_by).filter(Boolean))];

    const courseById: Record<string, string> = {};
    if (courseIds.length) {
      const { data: courses } = await supabase.from('course').select('id, title').in('id', courseIds);
      for (const c of courses || []) courseById[c.id] = c.title;
    }

    const authorById: Record<string, string> = {};
    if (authorIds.length) {
      const { data: profiles } = await supabase.from('profile').select('id, fullname, email').in('id', authorIds);
      for (const p of profiles || []) authorById[p.id] = p.fullname || p.email || '';
    }

    return json({
      success: true,
      roleId,
      announcements: visible.map((row: any) => ({
        ...row,
        course_title: row.course_id ? courseById[row.course_id] || '' : '',
        author_name: row.created_by ? authorById[row.created_by] || '' : ''
      }))
    });
  } catch (err) {
    console.error('GET /api/announcements error:', err);
    return json({ success: false, message: 'Failed to load announcements' }, { status: 500 });
  }
};

export const POST: RequestHandler = async ({ request }) => {
  const userId = await getUserIdFromRequest(request);
  if (!userId) return json({ success: false, message: 'Unauthorized' }, { status: 401 });

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ success: false, message: 'Invalid JSON body' }, { status: 400 });
  }

  const orgId = String(body?.orgId || '');
  const title = String(body?.title || '').trim();
  const content = String(body?.content || '');
  const audience = AUDIENCES.includes(String(body?.audience)) ? String(body.audience) : 'all';
  const courseId = body?.courseId ? String(body.courseId) : null;
  const isPinned = !!body?.pinned;
  const expiresAt = body?.expiresAt ? new Date(body.expiresAt).toISOString() : null;

  if (!orgId) return json({ success: false, message: 'orgId is required' }, { status: 400 });
  if (!title || title.length > MAX_TITLE) {
    return json({ success: false, message: `標題必須為 1–${MAX_TITLE} 字` }, { status: 400 });
  }
  if (content.length > MAX_CONTENT) {
    return json({ success: false, message: `內容不可超過 ${MAX_CONTENT} 字` }, { status: 400 });
  }

  const supabase = getServerSupabase();
  const roleId = await getOrgRole(supabase, orgId, userId);
  if (roleId === null || roleId === ROLE.STUDENT) {
    return json({ success: false, message: '只有老師或管理員可以發通告' }, { status: 403 });
  }

  try {
    const { data, error } = await supabase
      .from('announcement')
      .insert({
        organization_id: orgId,
        course_id: courseId,
        title,
        content,
        audience,
        is_pinned: isPinned,
        expires_at: expiresAt,
        created_by: userId
      })
      .select()
      .single();

    if (error) {
      if (isMissingTable(error)) return migrationMissing();
      throw error;
    }

    return json({ success: true, announcement: data });
  } catch (err) {
    console.error('POST /api/announcements error:', err);
    return json({ success: false, message: 'Failed to create announcement' }, { status: 500 });
  }
};

async function loadOwned(supabase: any, id: string, userId: string) {
  const { data, error } = await supabase
    .from('announcement')
    .select('id, organization_id, created_by')
    .eq('id', id)
    .maybeSingle();

  if (error) {
    if (isMissingTable(error)) return { error: 'missing' as const };
    return { error: 'fail' as const };
  }
  if (!data) return { error: 'notfound' as const };

  const roleId = await getOrgRole(supabase, data.organization_id, userId);
  const canEdit = data.created_by === userId || roleId === ROLE.ADMIN;
  if (!canEdit) return { error: 'forbidden' as const };

  return { row: data };
}

export const PATCH: RequestHandler = async ({ request }) => {
  const userId = await getUserIdFromRequest(request);
  if (!userId) return json({ success: false, message: 'Unauthorized' }, { status: 401 });

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ success: false, message: 'Invalid JSON body' }, { status: 400 });
  }

  const id = String(body?.id || '');
  if (!id) return json({ success: false, message: 'id is required' }, { status: 400 });

  const supabase = getServerSupabase();
  const owned = await loadOwned(supabase, id, userId);
  if (owned.error === 'missing') return migrationMissing();
  if (owned.error === 'notfound') return json({ success: false, message: '通告不存在' }, { status: 404 });
  if (owned.error === 'forbidden') return json({ success: false, message: '只有作者或管理員可以修改' }, { status: 403 });
  if (owned.error) return json({ success: false, message: 'Failed to update announcement' }, { status: 500 });

  const patch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (typeof body.title === 'string') patch.title = body.title.trim().slice(0, MAX_TITLE);
  if (typeof body.content === 'string') patch.content = body.content.slice(0, MAX_CONTENT);
  if (AUDIENCES.includes(String(body.audience))) patch.audience = String(body.audience);
  if (typeof body.pinned === 'boolean') patch.is_pinned = body.pinned;
  if (body.expiresAt !== undefined) patch.expires_at = body.expiresAt ? new Date(body.expiresAt).toISOString() : null;

  try {
    const { data, error } = await supabase.from('announcement').update(patch).eq('id', id).select().single();
    if (error) throw error;
    return json({ success: true, announcement: data });
  } catch (err) {
    console.error('PATCH /api/announcements error:', err);
    return json({ success: false, message: 'Failed to update announcement' }, { status: 500 });
  }
};

export const DELETE: RequestHandler = async ({ request, url }) => {
  const userId = await getUserIdFromRequest(request);
  if (!userId) return json({ success: false, message: 'Unauthorized' }, { status: 401 });

  const id = url.searchParams.get('id') || '';
  if (!id) return json({ success: false, message: 'id is required' }, { status: 400 });

  const supabase = getServerSupabase();
  const owned = await loadOwned(supabase, id, userId);
  if (owned.error === 'missing') return migrationMissing();
  if (owned.error === 'notfound') return json({ success: false, message: '通告不存在' }, { status: 404 });
  if (owned.error === 'forbidden') return json({ success: false, message: '只有作者或管理員可以刪除' }, { status: 403 });

  try {
    const { error } = await supabase.from('announcement').delete().eq('id', id);
    if (error) throw error;
    return json({ success: true });
  } catch (err) {
    console.error('DELETE /api/announcements error:', err);
    return json({ success: false, message: 'Failed to delete announcement' }, { status: 500 });
  }
};
