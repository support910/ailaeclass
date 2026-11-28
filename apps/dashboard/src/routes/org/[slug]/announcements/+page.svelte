<script lang="ts">
  import { currentOrg } from '$lib/utils/store/org';
  import { getAccessToken } from '$lib/utils/functions/supabase';
  import PageNav from '$lib/components/Page/Nav.svelte';
  import PageBody from '$lib/components/Page/Body.svelte';

  type Announcement = {
    id: string;
    title: string;
    content: string;
    audience: 'all' | 'students' | 'tutors' | string;
    is_pinned: boolean;
    published_at: string;
    expires_at: string | null;
    course_id: string | null;
    course_title?: string;
    author_name?: string;
  };

  let rows: Announcement[] = [];
  let loading = false;
  let saving = false;
  let message = '';
  let errorMessage = '';
  let migrationNeeded = false;

  let title = '';
  let content = '';
  let audience = 'all';
  let pinned = false;
  let expiresAt = '';

  const audienceLabels: Record<string, string> = {
    all: '全校（學生＋老師）',
    students: '只限學生',
    tutors: '只限老師'
  };

  function formatDate(value?: string | null) {
    if (!value) return '—';
    try {
      return new Date(value).toLocaleString('zh-HK');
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
      const res = await fetch(`/api/announcements?orgId=${orgId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (res.status === 503) {
        migrationNeeded = true;
        errorMessage = json.message || '通告表未建立';
        rows = [];
        return;
      }
      if (!res.ok || !json.success) throw new Error(json.message || '讀取通告失敗');
      migrationNeeded = false;
      rows = json.announcements || [];
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : '讀取通告失敗';
    } finally {
      loading = false;
    }
  }

  async function publish() {
    const orgId = $currentOrg?.id;
    if (!orgId || !title.trim()) {
      errorMessage = '請輸入標題';
      return;
    }
    saving = true;
    message = '';
    errorMessage = '';
    try {
      const token = await getAccessToken();
      const res = await fetch('/api/announcements', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orgId,
          title,
          content,
          audience,
          pinned,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null
        })
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || '發佈失敗');
      message = '通告已發佈';
      title = '';
      content = '';
      pinned = false;
      expiresAt = '';
      audience = 'all';
      await load();
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : '發佈失敗';
    } finally {
      saving = false;
    }
  }

  async function togglePin(row: Announcement) {
    try {
      const token = await getAccessToken();
      await fetch('/api/announcements', {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, pinned: !row.is_pinned })
      });
      await load();
    } catch {
      errorMessage = '更新置頂失敗';
    }
  }

  async function remove(row: Announcement) {
    if (!confirm(`確定刪除「${row.title}」？`)) return;
    try {
      const token = await getAccessToken();
      const res = await fetch(`/api/announcements?id=${row.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.message || '刪除失敗');
      await load();
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : '刪除失敗';
    }
  }

  let loadedOrgId = '';
  $: if ($currentOrg?.id && $currentOrg.id !== loadedOrgId) {
    loadedOrgId = $currentOrg.id;
    load();
  }
</script>

<PageNav title="通告 / Announcements" />

<PageBody width="w-full max-w-5xl">
  <div class="mb-4 rounded-lg border border-gray-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
    <p class="mb-3 text-sm font-medium dark:text-white">發新通告</p>
    <div class="space-y-2">
      <input
        class="w-full rounded-md border border-gray-300 px-3 py-2 text-sm dark:border-neutral-600 dark:bg-neutral-800 dark:text-white"
        type="text"
        placeholder="標題（例如：下週三課程改期）"
        bind:value={title}
      />
      <textarea
        class="w-full rounded-md border border-gray-300 px-3 py-2 text-sm dark:border-neutral-600 dark:bg-neutral-800 dark:text-white"
        rows="4"
        placeholder="內容"
        bind:value={content}
      ></textarea>
      <div class="flex flex-wrap items-end gap-2">
        <select
          class="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:border-neutral-600 dark:bg-neutral-800 dark:text-white"
          bind:value={audience}
        >
          {#each Object.entries(audienceLabels) as [value, label]}
            <option {value}>{label}</option>
          {/each}
        </select>
        <label class="flex items-center gap-1 text-sm dark:text-white">
          <input type="checkbox" bind:checked={pinned} /> 置頂
        </label>
        <div class="flex items-center gap-2 text-sm dark:text-white">
          <span class="text-xs text-gray-500 dark:text-gray-400">截止</span>
          <input
            class="rounded-md border border-gray-300 px-2 py-1 text-sm dark:border-neutral-600 dark:bg-neutral-800 dark:text-white"
            type="date"
            bind:value={expiresAt}
          />
        </div>
        <button
          class="ml-auto rounded-md bg-primary-700 px-4 py-2 text-sm text-white disabled:opacity-50"
          disabled={saving}
          on:click={publish}
        >
          {saving ? '發佈中…' : '發佈'}
        </button>
      </div>
    </div>
  </div>

  {#if message}<p class="mb-2 text-sm text-green-700 dark:text-green-400">{message}</p>{/if}
  {#if errorMessage}<p class="mb-2 text-sm text-red-700 dark:text-red-400">{errorMessage}</p>{/if}
  {#if migrationNeeded}
    <div class="mb-4 rounded-lg border border-yellow-300 bg-yellow-50 p-3 text-sm text-yellow-900">
      通告功能需要先在 Supabase SQL Editor 執行 <code>07_apply_announcement.sql</code>。
    </div>
  {/if}

  <div class="space-y-3">
    {#if loading}
      <p class="py-6 text-center text-sm text-gray-500">載入中…</p>
    {:else if rows.length === 0}
      <p class="py-6 text-center text-sm text-gray-500">暫時未有通告</p>
    {:else}
      {#each rows as row (row.id)}
        <div class="rounded-lg border border-gray-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
          <div class="flex items-start justify-between gap-3">
            <div>
              <p class="text-sm font-semibold dark:text-white">
                {#if row.is_pinned}<span class="mr-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">置頂</span>{/if}
                {row.title}
              </p>
              <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {audienceLabels[row.audience] || row.audience} · {formatDate(row.published_at)}
                {#if row.expires_at} · 至 {formatDate(row.expires_at)}{/if}
                {#if row.author_name} · {row.author_name}{/if}
              </p>
            </div>
            <div class="flex shrink-0 gap-2">
              <button class="rounded border border-gray-300 px-2 py-1 text-xs dark:border-neutral-600 dark:text-white" on:click={() => togglePin(row)}>
                {row.is_pinned ? '取消置頂' : '置頂'}
              </button>
              <button class="rounded border border-red-300 px-2 py-1 text-xs text-red-600" on:click={() => remove(row)}>刪除</button>
            </div>
          </div>
          {#if row.content}
            <p class="mt-2 whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-200">{row.content}</p>
          {/if}
        </div>
      {/each}
    {/if}
  </div>
</PageBody>
