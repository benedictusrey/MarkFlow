<script lang="ts">
  // The reader: the active document rendered in Rust, sanitised, and patched into the page.
  import { onDestroy } from 'svelte';
  import { t } from '../i18n/t';
  import { dirOf } from '../editor/imageSrc';
  import { openExternal, renderMarkdown } from '../ipc/api';
  import { documents } from '../state/documents.svelte';
  import { settings } from '../state/settings.svelte';
  import { enhance } from './enhance';
  import { routeLink } from './links';
  import { patchPreview } from './patch';
  import { prepareHtml } from './prepare';

  /** A pause this long after the last change triggers a render (architecture A3). */
  const RENDER_DELAY_MS = 150;

  interface Props {
    /** Defaults to the active document. */
    text?: string;
    path?: string | null;
    docId?: string;
  }
  let { text, path, docId }: Props = $props();

  const source = $derived(text ?? documents.active.text);
  const sourcePath = $derived(path !== undefined ? path : documents.active.path);
  const sourceId = $derived(docId ?? documents.active.id);

  let body: HTMLElement;
  let seq = 0;
  let alive = true;
  let shownId: string | null = null;

  async function run(markdown: string, docPath: string | null): Promise<void> {
    const mine = ++seq;
    const forDoc = sourceId;
    let out;
    try {
      out = await renderMarkdown(markdown);
    } catch {
      return; // keep what is on screen
    }
    // A newer request has been made (or the preview is gone): this answer is stale.
    if (mine !== seq || !alive || forDoc !== sourceId) return;
    patchPreview(body, prepareHtml(out, dirOf(docPath)));
    await enhance(body, out, () => mine === seq && alive && forDoc === sourceId);
  }

  $effect(() => {
    const md = source;
    const p = sourcePath;
    const id = sourceId;
    // Anything still in flight belongs to the previous text or document.
    seq++;
    // First paint and a switch to another document do not wait; typing does.
    const delay = id === shownId ? RENDER_DELAY_MS : 0;
    shownId = id;
    const timer = setTimeout(() => void run(md, p), delay);
    return () => {
      clearTimeout(timer);
      seq++;
    };
  });

  onDestroy(() => {
    alive = false;
    seq++;
  });

  const deps = {
    scrollToId(id: string) {
      const el = body.querySelector(`#${CSS.escape(id)}`);
      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el?.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' });
    },
    openDocument(p: string) {
      void documents.open(p);
    },
    openExternal(url: string) {
      void openExternal(url).catch(() => {});
    },
  };

  function onClick(e: MouseEvent) {
    if (e.target instanceof Element) routeLink(e, e.target, body, dirOf(sourcePath), deps);
  }
  // Middle-click must not open a window either.
  function onAuxClick(e: MouseEvent) {
    if (e.target instanceof Element && e.target.closest('a[href]')) e.preventDefault();
  }
</script>

<!-- A scroll container must be focusable so the keyboard can scroll it. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="mf-preview" class:serif={settings.preview.font === 'serif'} role="region" aria-label={t('preview.label')} tabindex="0">
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <article class="mf-prose" bind:this={body} onclick={onClick} onauxclick={onAuxClick}></article>
</div>
