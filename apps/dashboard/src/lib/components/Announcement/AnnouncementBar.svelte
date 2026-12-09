<script lang="ts">
  import { currentOrg } from '$lib/utils/store/org';
  import { profile } from '$lib/utils/store/user';
  import { getSupabase } from '$lib/utils/functions/supabase';
  import { SUPER_ADMIN_EMAIL } from '$lib/utils/constants/admin';

  type Bar = {
    id: string;
    title: string;
    content?: string;
    is_pinned?: boolean;
    published_at?: string;
    expires_at?: string;
  };

  let bar: Bar | null = null;
  let loaded = false;
  let dismissed = false;
  let lastOrg = '';

  $: isSuperAdmin = (($profile?.email || '') as string).toLowerCase() === SUPER_ADMIN_EMAIL;
  $: orgSlug = ($currentOrg as any)?.siteName || 'admin';
  $: adminLink = `/org/${orgSlug}/announcements`;

  function plain(txt?: string) {
    const s = (txt || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    return s.length > 140 ? s.slice(0, 140) + '…' : s;
  }

  async function load() {
    const orgId = ($currentOrg as any)?.id;
    if (!orgId) return;
    const sb = getSupabase();
    if (!sb) {
      loaded = true;
      return;
    }
    const { data } = await sb.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) {
      loaded = true;
      return;
    }
    try {
      const r = await fetch(`/api/announcements?orgId=${orgId}&limit=20`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!r.ok) return;
      const j = await r.json();
      const now = Date.now();
      const list: Bar[] = (j.announcements || []).filter(
        (a: Bar) => !a.expires_at || new Date(a.expires_at).getTime() > now
      );
      // Prefer a pinned notice, otherwise fall back to the newest one: an admin who
      // posts without ticking "pinned" still expects the bar to appear.
      bar = list.find((a) => a.is_pinned) || list[0] || null;
      dismissed = bar ? localStorage.getItem(`ailae_bar_${bar.id}`) === '1' : false;
    } catch (_) {
      /* a missing announcement table must never break the layout */
    } finally {
      loaded = true;
    }
  }

  function dismiss() {
    if (bar) localStorage.setItem(`ailae_bar_${bar.id}`, '1');
    dismissed = true;
  }

  $: if (($currentOrg as any)?.id && ($currentOrg as any).id !== lastOrg) {
    lastOrg = ($currentOrg as any).id;
    load();
  }
</script>

{#if loaded && bar && !dismissed}
  <div class="w-full bg-[#0B6F86] text-white">
    <div class="mx-auto flex w-full max-w-[1600px] items-center gap-3 px-4 py-2 text-sm">
      <span class="shrink-0" aria-hidden="true">📢</span>
      <p class="min-w-0 flex-1 truncate">
        <span class="font-semibold">{bar.title}</span>
        {#if plain(bar.content)}
          <span class="opacity-90"> — {plain(bar.content)}</span>
        {/if}
      </p>
      <a
        href={adminLink}
        class="hidden shrink-0 rounded px-2 py-0.5 text-xs no-underline text-white/90 hover:bg-white/15 sm:inline"
      >
        查看全部
      </a>
      {#if isSuperAdmin}
        <a
          href={adminLink}
          class="shrink-0 rounded bg-white/20 px-2 py-0.5 text-xs no-underline text-white hover:bg-white/30"
        >
          管理
        </a>
      {/if}
      <button
        type="button"
        on:click={dismiss}
        aria-label="關閉公告"
        class="shrink-0 rounded px-2 text-base leading-none text-white/80 hover:bg-white/15 hover:text-white"
      >
        ×
      </button>
    </div>
  </div>
{:else if loaded && isSuperAdmin}
  <div class="w-full border-b border-gray-200 bg-gray-100 dark:border-neutral-700 dark:bg-neutral-800">
    <div class="mx-auto flex w-full max-w-[1600px] items-center gap-3 px-4 py-1.5 text-xs">
      <span class="text-gray-500 dark:text-neutral-400">公告欄：未有置頂公告</span>
      <a href={adminLink} class="font-medium text-[#0B6F86] no-underline hover:underline">
        ＋ 發布公告
      </a>
    </div>
  </div>
{/if}
