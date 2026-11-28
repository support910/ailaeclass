/**
 * 練習／考試報告（成績分析）
 *
 * 數據路徑：exercise.lesson_id → lesson.course_id → course.group_id → group.organization_id
 * 分數來自 submission.total；逐題對錯來自 question_answer.is_correct；
 * 題目本身在 question（exercise_id 直接關聯）。
 */

export type ExerciseSummary = {
  id: string;
  title: string;
  assessment_type: string | null;
  course_id: string | null;
  course_title: string | null;
  published_at: string | null;
  due_by: string | null;
  question_count: number;
  submissions: number;
  students: number;
  avg_total: number | null;
  max_total: number | null;
  min_total: number | null;
  last_submitted_at: string | null;
};

const isMissingExercise = (e: any) => String(e?.code || '') === '42P01' || String(e?.code || '') === 'PGRST205';

/** 用 org 的課程鏈找出屬於該機構的 exercise id 清單，並附課程名 */
export async function resolveOrgExercises(supabase: any, orgId: string) {
  const { data: groups } = await supabase.from('group').select('id').eq('organization_id', orgId);
  const groupIds = (groups || []).map((g: any) => g.id);
  if (!groupIds.length) return { exercises: [] as any[] };

  const { data: courses } = await supabase
    .from('course')
    .select('id, title')
    .in('group_id', groupIds);
  const courseIds = (courses || []).map((c: any) => c.id);
  if (!courseIds.length) return { exercises: [] as any[] };

  const courseTitle: Record<string, string> = {};
  for (const c of courses || []) courseTitle[c.id] = c.title;

  const { data: lessons } = await supabase
    .from('lesson')
    .select('id, course_id')
    .in('course_id', courseIds);
  const lessonCourse: Record<string, string> = {};
  for (const l of lessons || []) lessonCourse[l.id] = l.course_id;
  const lessonIds = (lessons || []).map((l: any) => l.id);
  if (!lessonIds.length) return { exercises: [] as any[] };

  const { data: exercises } = await supabase
    .from('exercise')
    .select('id, title, assessment_type, lesson_id, published_at, due_by')
    .in('lesson_id', lessonIds)
    .is('deleted_at', null);

  return {
    exercises: (exercises || []).map((e: any) => ({
      ...e,
      course_id: lessonCourse[e.lesson_id] || null,
      course_title: e.lesson_id ? courseTitle[lessonCourse[e.lesson_id]] || null : null
    }))
  };
}

export async function listExerciseSummaries(supabase: any, orgId: string): Promise<ExerciseSummary[]> {
  const { exercises } = await resolveOrgExercises(supabase, orgId);
  if (!exercises.length) return [];

  const exerciseIds = exercises.map((e: any) => e.id);

  const { data: questions } = await supabase
    .from('question')
    .select('id, exercise_id')
    .in('exercise_id', exerciseIds);

  const questionCount: Record<string, number> = {};
  for (const q of questions || []) questionCount[q.exercise_id] = (questionCount[q.exercise_id] || 0) + 1;

  const { data: submissions } = await supabase
    .from('submission')
    .select('id, exercise_id, submitted_by, total, submitted_at')
    .in('exercise_id', exerciseIds);

  const byExercise: Record<string, any[]> = {};
  for (const s of submissions || []) {
    (byExercise[s.exercise_id] ||= []).push(s);
  }

  return exercises.map((e: any) => {
    const rows = byExercise[e.id] || [];
    const scored = rows.filter((r) => r.submitted_at);
    const totals = scored.map((r) => Number(r.total || 0));
    const students = new Set(scored.map((r) => r.submitted_by));
    const last = scored.reduce<string | null>((acc, r) => {
      if (!r.submitted_at) return acc;
      return !acc || new Date(r.submitted_at) > new Date(acc) ? r.submitted_at : acc;
    }, null);

    return {
      id: e.id,
      title: e.title,
      assessment_type: e.assessment_type,
      course_id: e.course_id,
      course_title: e.course_title,
      published_at: e.published_at,
      due_by: e.due_by,
      question_count: questionCount[e.id] || 0,
      submissions: scored.length,
      students: students.size,
      avg_total: totals.length ? Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 10) / 10 : null,
      max_total: totals.length ? Math.max(...totals) : null,
      min_total: totals.length ? Math.min(...totals) : null,
      last_submitted_at: last
    };
  });
}

export type ExerciseReport = {
  exercise: any;
  summary: {
    submissions: number;
    students: number;
    avg_total: number | null;
    median_total: number | null;
    max_total: number | null;
    min_total: number | null;
    passing_score: number | null;
    pass_rate: number | null;
    question_count: number;
  };
  questions: {
    id: string;
    name: string;
    title: string | null;
    order: number | null;
    points: number | null;
    attempts: number;
    correct: number;
    accuracy: number | null;
  }[];
  students: {
    profile_id: string;
    name: string;
    email: string | null;
    attempts: number;
    best_total: number | null;
    last_total: number | null;
    last_submitted_at: string | null;
  }[];
};

export async function loadExerciseReport(
  supabase: any,
  orgId: string,
  exerciseId: string
): Promise<{ report?: ExerciseReport; status: number; message?: string }> {
  const { exercises } = await resolveOrgExercises(supabase, orgId);
  const exercise = exercises.find((e: any) => e.id === exerciseId);

  if (!exercise) return { status: 404, message: '找不到此練習／考試（或屬於其他機構）' };

  const [{ data: questions }, { data: submissions }] = await Promise.all([
    supabase
      .from('question')
      .select('id, name, title, points, "order"')
      .eq('exercise_id', exerciseId),
    supabase
      .from('submission')
      .select('id, submitted_by, total, attempt_no, submitted_at, status_id')
      .eq('exercise_id', exerciseId)
  ]);

  const questionIds = (questions || []).map((q: any) => q.id);
  let answers: any[] = [];
  if (questionIds.length) {
    const { data } = await supabase
      .from('question_answer')
      .select('question_id, is_correct, point, answers')
      .in('question_id', questionIds);
    answers = data || [];
  }

  const attemptsByQuestion: Record<string, number> = {};
  const correctByQuestion: Record<string, number> = {};
  for (const a of answers) {
    attemptsByQuestion[a.question_id] = (attemptsByQuestion[a.question_id] || 0) + 1;
    if (a.is_correct === true) correctByQuestion[a.question_id] = (correctByQuestion[a.question_id] || 0) + 1;
  }

  const scored = (submissions || []).filter((s: any) => s.submitted_at);
  const totals = scored.map((s: any) => Number(s.total || 0));
  const sorted = [...totals].sort((a, b) => a - b);
  const median = sorted.length
    ? sorted.length % 2
      ? sorted[(sorted.length - 1) / 2]
      : Math.round(((sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) * 10) / 10
    : null;

  const byStudent: Record<string, any[]> = {};
  for (const s of scored) (byStudent[s.submitted_by] ||= []).push(s);

  const profileIds = Object.keys(byStudent);
  const profileById: Record<string, any> = {};
  if (profileIds.length) {
    const { data: profiles } = await supabase
      .from('profile')
      .select('id, fullname, email')
      .in('id', profileIds);
    for (const p of profiles || []) profileById[p.id] = p;
  }

  const passingScore = exercise.passing_score != null ? Number(exercise.passing_score) : null;
  const passed = passingScore != null ? totals.filter((t) => t >= passingScore).length : null;

  return {
    status: 200,
    report: {
      exercise,
      summary: {
        submissions: scored.length,
        students: profileIds.length,
        avg_total: totals.length ? Math.round((totals.reduce((a, b) => a + b, 0) / totals.length) * 10) / 10 : null,
        median_total: median,
        max_total: totals.length ? Math.max(...totals) : null,
        min_total: totals.length ? Math.min(...totals) : null,
        passing_score: passingScore,
        pass_rate: passingScore != null && totals.length ? Math.round((passed! / totals.length) * 1000) / 10 : null,
        question_count: (questions || []).length
      },
      questions: (questions || [])
        .sort((a: any, b: any) => (a.order ?? 9999) - (b.order ?? 9999))
        .map((q: any) => {
          const attempts = attemptsByQuestion[q.id] || 0;
          const correct = correctByQuestion[q.id] || 0;
          return {
            id: q.id,
            name: q.name,
            title: q.title,
            order: q.order,
            points: q.points,
            attempts,
            correct,
            accuracy: attempts ? Math.round((correct / attempts) * 1000) / 10 : null
          };
        }),
      students: Object.entries(byStudent).map(([profileId, rows]) => {
        const sortedByTime = [...rows].sort(
          (a: any, b: any) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime()
        );
        const studentTotals = rows.map((r: any) => Number(r.total || 0));
        return {
          profile_id: profileId,
          name: profileById[profileId]?.fullname || profileById[profileId]?.email || profileId.slice(0, 8),
          email: profileById[profileId]?.email || null,
          attempts: rows.length,
          best_total: Math.max(...studentTotals),
          last_total: Number(sortedByTime[0]?.total || 0),
          last_submitted_at: sortedByTime[0]?.submitted_at || null
        };
      })
    }
  };
}
