<script lang="ts">
  import { onMount } from 'svelte';
  import { currentOrg } from '$lib/utils/store/org';
  import { getAccessToken } from '$lib/utils/functions/supabase';

  type Announcement = {
    id: string;
    title: string;
    content: string;
    is_pinned: boolean;
    published_at: string;
    expires_at: string | null;
    author_name?: string;
  };

  let rows: Announcement[] = [];
  let loading = true;
  let errorMessage = '';

  function formatDate(value?: string | null) {
    if (!value) return '';
    try {
      return new Date(value).toLocaleString('zh-HK');
    } catch {
      return value;
    }
  }

  async function load() {
    const orgId = $currentOrg?.id;
    if (!orgId) {
      loading = false;
      return;
    }
    try {
      const token = await getAccessToken();
      const res = await fetch(`/api/announcements?orgId=${orgId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (res.status === 503) {
        errorMessage = '通告功能尚未啟用';
        return;
      }
      if (!res.ok || !json.success) throw new Error(json.message || '讀取通告失敗');
      rows = json.announcements || [];
    } catch (e) {
      errorMessage = e instanceof Error ? e.message : '讀取通告失敗';
    } finally {
      loading = false;
    }
  }

  let started = false;
  onMount(() => {
    started = true;
    load();
  });
</script>

<div class="mx-auto w-full max-w-4xl px-4 py-6">
  <h1 class="mb-4 text-xl font-bold dark:text-white">通告 / Announcements</h1>

  {#if errorMessage}<p class="mb-3 text-sm text-red-700 dark:text-red-400">{errorMessage}</p>{/if}

  {#if loading}
    <p class="py-8 text-center text-sm text-gray-500">載入中…</p>
  {:else if rows.length === 0}
    <p class="py-8 text-center text-sm text-gray-500">暫時未有通告</p>
  {:else}
    <div class="space-y-3">
      {#each rows as row (row.id)}
        <div class="rounded-lg border border-gray-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
          <p class="text-sm font-semibold dark:text-white">
            {#if row.is_pinned}<span class="mr-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">置頂</span>{/if}
            {row.title}
          </p>
          <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
            {formatDate(row.published_at)}{#if row.author_name} · {row.author_name}{/if}
          </p>
          {#if row.content}
            <p class="mt-2 whitespace-pre-wrap text-sm text-gray-700 dark:text-gray-200">{row.content}</p>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</div>
