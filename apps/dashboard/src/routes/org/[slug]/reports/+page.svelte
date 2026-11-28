<script lang="ts">
  import { currentOrg } from '$lib/utils/store/org';
  import { getAccessToken } from '$lib/utils/functions/supabase';
  import PageNav from '$lib/components/Page/Nav.svelte';
  import PageBody from '$lib/components/Page/Body.svelte';

  type ExerciseRow = {
    id: string;
    title: string;
    assessment_type: string | null;
    course_title: string | null;
    question_count: number;
    submissions: number;
    students: number;
    avg_total: number | null;
    max_total: number | null;
    min_total: number | null;
    last_submitted_at: string | null;
  };

  type Detail = {
    exercise: { id: string; title: string; assessment_type: string | null; course_title: string | null };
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

  let rows: ExerciseRow[] = [];
  let loading = false;
  let errorMessage = '';
  let filterType = 'all';
  let detail: Detail | null = null;
  let detailLoading = false;
  let detailId = '';

  const typeLabels: Record<string, string> = { exam: '考試', exercise: '練習' };

  $: filtered = rows.filter((r) => filterType === 'all' || r.assessment_type === filterType);
  $: totals = {
    exercises: rows.length,
    submissions: rows.reduce((sum, r) => sum + r.submissions, 0),
    students: rows.reduce((sum, r) => Math.max(sum, r.students), 0)
  };

  function formatDate(value?: string | null) {
    if (!value) return '—';
    try {
      return new Date(value).toLocaleString('zh-HK', { dateStyle: 'short', timeStyle: 'short' });
    } catch {
      return value;
    }
  }

  async function load() {
    const orgId = $currentOrg?.id;
    if (!orgId) return;
    loading = true;
    errorMessage = '';
    try {
      const token = await getAccessToken();
      const res = await fetch(`/api/reports?orgId=${orgId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || '讀取報告失敗');
      rows = json.exercises || [];
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : '讀取報告失敗';
      rows = [];
    } finally {
      loading = false;
    }
  }

  async function openDetail(id: string) {
    const orgId = $currentOrg?.id;
    if (!orgId) return;
    if (detailId === id) {
      detailId = '';
      detail = null;
      return;
    }
    detailId = id;
    detailLoading = true;
    detail = null;
    try {
      const token = await getAccessToken();
      const res = await fetch(`/api/reports/${id}?orgId=${orgId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || '讀取詳情失敗');
      detail = json;
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : '讀取詳情失敗';
    } finally {
      detailLoading = false;
    }
  }

  // CSV 在前端由已載入的報告數據生成（避免再多一次 API 往返）
  function csvCell(value: unknown) {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }

  function buildCsv(d: Detail) {
    const rows: string[] = [];
    const push = (cells: unknown[]) => rows.push(cells.map(csvCell).join(','));
    const tag = d.exercise.assessment_type === 'exercise' ? '練習' : '考試';

    push(['成績報告', d.exercise.title]);
    push(['類型', tag]);
    push(['課程', d.exercise.course_title || '']);
    push(['題目數', d.summary.question_count]);
    push(['提交次數', d.summary.submissions]);
    push(['學生人數', d.summary.students]);
    push(['平均分', d.summary.avg_total ?? '']);
    push(['中位數', d.summary.median_total ?? '']);
    push(['最高分', d.summary.max_total ?? '']);
    push(['最低分', d.summary.min_total ?? '']);
    push(['及格率 %', d.summary.pass_rate ?? '']);
    push([]);
    push(['逐學生']);
    push(['學生', '電郵', '提交次數', '最高分', '最後一次', '最後提交時間']);
    for (const s of d.students) {
      push([s.name, s.email || '', s.attempts, s.best_total ?? '', s.last_total ?? '', s.last_submitted_at || '']);
    }
    push([]);
    push(['逐題正確率']);
    push(['題號', '題目', '作答次數', '答對次數', '正確率 %']);
    d.questions.forEach((q, i) => {
      push([q.order ?? i + 1, q.title || q.name || '', q.attempts, q.correct, q.accuracy ?? '']);
    });
    return rows.join('\r\n');
  }

  function saveBlob(text: string, title: string) {
    const blob = new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(title || 'report').replace(/[\\/:*?"<>|]+/g, '_')}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function downloadCsv(id: string, title: string) {
    const orgId = $currentOrg?.id;
    if (!orgId) return;
    try {
      let d = detail && detail.exercise.id === id ? detail : null;
      if (!d) {
        const token = await getAccessToken();
        const res = await fetch(`/api/reports/${id}?orgId=${orgId}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        const json = await res.json();
        if (!res.ok || !json.success) throw new Error(json.message || '匯出失敗');
        d = json as Detail;
      }
      saveBlob(buildCsv(d), title);
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : '匯出失敗';
    }
  }

  let loadedOrgId = '';
  $: if ($currentOrg?.id && $currentOrg.id !== loadedOrgId) {
    loadedOrgId = $currentOrg.id;
    load();
  }
</script>

<PageNav title="成績報告 / Reports" />

<PageBody width="w-full max-w-6xl">
  <div class="mb-4 grid gap-3 md:grid-cols-3">
    <div class="rounded-lg border border-gray-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
      <p class="text-xs text-gray-500 dark:text-gray-400">練習／考試</p>
      <p class="text-3xl font-bold dark:text-white">{loading ? '—' : totals.exercises}</p>
    </div>
    <div class="rounded-lg border border-gray-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
      <p class="text-xs text-gray-500 dark:text-gray-400">總提交次數</p>
      <p class="text-3xl font-bold dark:text-white">{loading ? '—' : totals.submissions}</p>
    </div>
    <div class="rounded-lg border border-gray-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
      <p class="text-xs text-gray-500 dark:text-gray-400">最多學生（單一評測）</p>
      <p class="text-3xl font-bold dark:text-white">{loading ? '—' : totals.students}</p>
    </div>
  </div>

  <div class="mb-3 flex items-center gap-2">
    <select
      class="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:border-neutral-600 dark:bg-neutral-800 dark:text-white"
      bind:value={filterType}
    >
      <option value="all">全部類型</option>
      <option value="exam">考試</option>
      <option value="exercise">練習</option>
    </select>
    <button class="rounded-md border border-gray-300 px-3 py-2 text-sm dark:border-neutral-600 dark:text-white" on:click={load}>
      重新整理
    </button>
  </div>

  {#if errorMessage}<p class="mb-2 text-sm text-red-700 dark:text-red-400">{errorMessage}</p>{/if}

  <div class="overflow-x-auto rounded-lg border border-gray-200 dark:border-neutral-700">
    <table class="min-w-full text-sm">
      <thead class="bg-gray-100 dark:bg-neutral-800">
        <tr>
          <th class="px-3 py-2 text-left dark:text-white">名稱</th>
          <th class="px-3 py-2 text-left dark:text-white">類型</th>
          <th class="px-3 py-2 text-left dark:text-white">課程</th>
          <th class="px-3 py-2 text-right dark:text-white">題目</th>
          <th class="px-3 py-2 text-right dark:text-white">提交</th>
          <th class="px-3 py-2 text-right dark:text-white">學生</th>
          <th class="px-3 py-2 text-right dark:text-white">平均</th>
          <th class="px-3 py-2 text-right dark:text-white">最高</th>
          <th class="px-3 py-2 text-left dark:text-white">最後提交</th>
          <th class="px-3 py-2 text-left dark:text-white">操作</th>
        </tr>
      </thead>
      <tbody>
        {#if loading}
          <tr><td class="px-3 py-6 text-center text-gray-500" colspan="10">載入中…</td></tr>
        {:else if filtered.length === 0}
          <tr><td class="px-3 py-6 text-center text-gray-500" colspan="10">暫時未有練習／考試數據</td></tr>
        {:else}
          {#each filtered as row (row.id)}
            <tr class="border-t border-gray-100 dark:border-neutral-700">
              <td class="px-3 py-2 dark:text-white">{row.title}</td>
              <td class="px-3 py-2 text-gray-600 dark:text-gray-300">{typeLabels[row.assessment_type || ''] || row.assessment_type || '—'}</td>
              <td class="px-3 py-2 text-gray-600 dark:text-gray-300">{row.course_title || '—'}</td>
              <td class="px-3 py-2 text-right dark:text-white">{row.question_count}</td>
              <td class="px-3 py-2 text-right dark:text-white">{row.submissions}</td>
              <td class="px-3 py-2 text-right dark:text-white">{row.students}</td>
              <td class="px-3 py-2 text-right dark:text-white">{row.avg_total ?? '—'}</td>
              <td class="px-3 py-2 text-right dark:text-white">{row.max_total ?? '—'}</td>
              <td class="px-3 py-2 text-gray-600 dark:text-gray-300">{formatDate(row.last_submitted_at)}</td>
              <td class="px-3 py-2">
                <button class="mr-2 rounded border border-gray-300 px-2 py-1 text-xs dark:border-neutral-600 dark:text-white" on:click={() => openDetail(row.id)}>
                  {detailId === row.id ? '收起' : '詳情'}
                </button>
                <button class="rounded border border-gray-300 px-2 py-1 text-xs dark:border-neutral-600 dark:text-white" on:click={() => downloadCsv(row.id, row.title)}>
                  CSV
                </button>
              </td>
            </tr>
            {#if detailId === row.id}
              <tr class="border-t border-gray-100 bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800/40">
                <td colspan="10" class="px-4 py-4">
                  {#if detailLoading}
                    <p class="text-sm text-gray-500">載入詳情…</p>
                  {:else if detail}
                    <div class="mb-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
                      <div><p class="text-xs text-gray-500">提交次數</p><p class="text-lg font-semibold dark:text-white">{detail.summary.submissions}</p></div>
                      <div><p class="text-xs text-gray-500">學生人數</p><p class="text-lg font-semibold dark:text-white">{detail.summary.students}</p></div>
                      <div><p class="text-xs text-gray-500">平均分</p><p class="text-lg font-semibold dark:text-white">{detail.summary.avg_total ?? '—'}</p></div>
                      <div><p class="text-xs text-gray-500">中位數</p><p class="text-lg font-semibold dark:text-white">{detail.summary.median_total ?? '—'}</p></div>
                      <div><p class="text-xs text-gray-500">最高／最低</p><p class="text-lg font-semibold dark:text-white">{detail.summary.max_total ?? '—'} / {detail.summary.min_total ?? '—'}</p></div>
                      <div><p class="text-xs text-gray-500">及格率</p><p class="text-lg font-semibold dark:text-white">{detail.summary.pass_rate != null ? `${detail.summary.pass_rate}%` : '—'}</p></div>
                    </div>

                    <p class="mb-1 mt-4 text-sm font-medium dark:text-white">逐題正確率</p>
                    <div class="max-h-64 overflow-y-auto rounded border border-gray-200 dark:border-neutral-700">
                      <table class="min-w-full text-xs">
                        <thead class="bg-gray-100 dark:bg-neutral-800">
                          <tr>
                            <th class="px-2 py-1 text-left dark:text-white">#</th>
                            <th class="px-2 py-1 text-left dark:text-white">題目</th>
                            <th class="px-2 py-1 text-right dark:text-white">作答</th>
                            <th class="px-2 py-1 text-right dark:text-white">答對</th>
                            <th class="px-2 py-1 text-right dark:text-white">正確率</th>
                          </tr>
                        </thead>
                        <tbody>
                          {#each detail.questions as q, i (q.id)}
                            <tr class="border-t border-gray-100 dark:border-neutral-700">
                              <td class="px-2 py-1 text-gray-500">{q.order ?? i + 1}</td>
                              <td class="px-2 py-1 dark:text-white">{(q.title || q.name || '').slice(0, 60)}</td>
                              <td class="px-2 py-1 text-right dark:text-white">{q.attempts}</td>
                              <td class="px-2 py-1 text-right dark:text-white">{q.correct}</td>
                              <td class="px-2 py-1 text-right {q.accuracy != null && q.accuracy < 50 ? 'text-red-600' : 'dark:text-white'}">
                                {q.accuracy != null ? `${q.accuracy}%` : '—'}
                              </td>
                            </tr>
                          {/each}
                        </tbody>
                      </table>
                    </div>

                    <p class="mb-1 mt-4 text-sm font-medium dark:text-white">逐學生表現</p>
                    <div class="max-h-64 overflow-y-auto rounded border border-gray-200 dark:border-neutral-700">
                      <table class="min-w-full text-xs">
                        <thead class="bg-gray-100 dark:bg-neutral-800">
                          <tr>
                            <th class="px-2 py-1 text-left dark:text-white">學生</th>
                            <th class="px-2 py-1 text-right dark:text-white">提交</th>
                            <th class="px-2 py-1 text-right dark:text-white">最高</th>
                            <th class="px-2 py-1 text-right dark:text-white">最後</th>
                            <th class="px-2 py-1 text-left dark:text-white">最後提交</th>
                          </tr>
                        </thead>
                        <tbody>
                          {#each detail.students as s (s.profile_id)}
                            <tr class="border-t border-gray-100 dark:border-neutral-700">
                              <td class="px-2 py-1 dark:text-white">{s.name}</td>
                              <td class="px-2 py-1 text-right dark:text-white">{s.attempts}</td>
                              <td class="px-2 py-1 text-right dark:text-white">{s.best_total ?? '—'}</td>
                              <td class="px-2 py-1 text-right dark:text-white">{s.last_total ?? '—'}</td>
                              <td class="px-2 py-1 text-gray-600 dark:text-gray-300">{formatDate(s.last_submitted_at)}</td>
                            </tr>
                          {/each}
                        </tbody>
                      </table>
                    </div>
                  {/if}
                </td>
              </tr>
            {/if}
          {/each}
        {/if}
      </tbody>
    </table>
  </div>
</PageBody>
