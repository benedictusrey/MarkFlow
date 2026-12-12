<script module lang="ts">
  import type { RenderOut } from '../ipc/api';

  /**
   * The last render, kept with the document it belongs to. Switching back to Preview shows an unchanged document
   * without asking Rust again, and a document that changed meanwhile shows its previous render at once while the
   * new one is made.
   */
  let last: { docId: string; md: string; out: RenderOut } | null = null;

  /** Remote images the reader chose to load with Load image; kept for the session. */
  const loadedImages = new Set<string>();

  /** Drop the kept render (tests). */
  export function forgetRender(): void {
    last = null;
    loadedImages.clear();
  }
</script>

<script lang="ts">
  // The reader: the active document rendered in Rust, sanitised, and patched into the page.
  import { onDestroy, untrack } from 'svelte';
  import { t } from '../i18n/t';
  import { dirOf } from '../editor/imageSrc';
  import { openExternal, renderMarkdown } from '../ipc/api';
  import { documents } from '../state/documents.svelte';
  import { settings } from '../state/settings.svelte';
  import { themeState } from '../theme/sync.svelte';
  import { enhance, redrawDiagrams } from './enhance';
  import { routeLink } from './links';
  import { patchPreview } from './patch';
  import { loadedImage, prepareFragment, remoteImageFor } from './prepare';

  /** A pause this long after the last change triggers a render (architecture A3). */
  const RENDER_DELAY_MS = 150;
  /** Above this many characters (5 MB) the preview renders only when asked (architecture A10). */
  const LARGE_DOC = 5_000_000;

  interface Props {
    /** Defaults to the active document. */
    text?: string;
    path?: string | null;
    docId?: string;
    /** Called after every patch (and again once math, diagrams and code are drawn), with the article. */
    onpatched?: (enhanced: boolean, article: HTMLElement) => void;
    /** The document is too large to render until asked. */
    ongated?: () => void;
    /** The reader asked for the large document to be rendered. */
    onreveal?: () => void;
  }
  let { text, path, docId, onpatched, ongated, onreveal }: Props = $props();

  const source = $derived(text ?? documents.active.text);
  const sourcePath = $derived(path !== undefined ? path : documents.active.path);
  const sourceId = $derived(docId ?? documents.active.id);

  /** The document the reader asked to render although it is large. */
  let approved = $state<string | null>(null);
  const gated = $derived(source.length > LARGE_DOC && approved !== sourceId);

  let body: HTMLElement;
  let seq = 0;
  let alive = true;
  let shownId: string | null = null;

  const imageOpts = () => ({ remoteImages: settings.preview.remoteImages, loaded: loadedImages });

  async function run(markdown: string, docPath: string | null): Promise<void> {
    const mine = ++seq;
    const forDoc = sourceId;
    let out: RenderOut;
    const own = last && last.docId === forDoc ? last : null;
    if (own && own.md === markdown) {
      // Nothing changed since it was last drawn: no round trip, so the first patch lands in this very task.
      out = own.out;
    } else {
      // A fresh page of a document drawn before: show what it looked like at once, the new render follows. It
      // follows after that page has been painted, even when Rust answers sooner: morphing a whole document first
      // would hold back the switch's first frame.
      let painted: Promise<void> | null = null;
      if (own && !body.firstChild) {
        patchPreview(body, prepareFragment(own.out, dirOf(docPath), imageOpts()));
        announce(false);
        painted = afterPaint();
      }
      try {
        out = await renderMarkdown(markdown);
        if (painted) await painted;
      } catch {
        return; // keep what is on screen
      }
      // A newer request has been made (or the preview is gone): this answer is stale.
      if (mine !== seq || !alive || forDoc !== sourceId) return;
      last = { docId: forDoc, md: markdown, out };
    }
    patchPreview(body, prepareFragment(out, dirOf(docPath), imageOpts()));
    announce(false);
    const current = () => mine === seq && alive && forDoc === sourceId;
    // The page is painted first; math, diagrams and highlighted code follow in the next frames. Drawn before the
    // first frame, they held back a switch to Preview by the time they take (architecture A15).
    await afterPaint();
    if (!current()) return;
    await enhance(body, out, current);
    if (current()) announce(true);
  }

  /** Resolves once the frame after now has been painted (a frame callback, then a task); a task where nothing paints. */
  function afterPaint(): Promise<void> {
    return new Promise((done) => {
      const task = () => setTimeout(done, 0);
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(task);
      else task();
    });
  }

  /** Tell the shell the page changed: `enhanced` once math, diagrams and code have been drawn as well. */
  function announce(enhanced: boolean) {
    // The callback first: it is in place before the first patch of a fresh mount, which can be this very task.
    onpatched?.(enhanced, body);
    body.dispatchEvent(new CustomEvent('mf-patched', { bubbles: true, detail: { enhanced } }));
  }

  $effect(() => {
    const md = source;
    const p = sourcePath;
    const id = sourceId;
    // The Remote images setting changes what the same text draws.
    void settings.preview.remoteImages;
    // Anything still in flight belongs to the previous text or document.
    seq++;
    if (gated) {
      untrack(() => ongated?.());
      return () => void seq++;
    }
    // First paint and a switch to another document do not wait; typing does.
    const delay = id === shownId ? RENDER_DELAY_MS : 0;
    shownId = id;
    if (delay === 0) {
      untrack(() => void run(md, p));
      return () => void seq++;
    }
    const timer = setTimeout(() => void run(md, p), delay);
    return () => {
      clearTimeout(timer);
      seq++;
    };
  });

  // Diagrams carry the colours they were drawn in, so a new theme draws them again. Nothing else on the page needs it.
  // Each change numbers its redraw; a diagram that finishes after a newer change was asked for is thrown away.
  let seenTheme = themeState.rev;
  let redrawRev = 0;
  $effect(() => {
    const rev = themeState.rev;
    if (rev === seenTheme) return;
    seenTheme = rev;
    const mine = ++redrawRev;
    untrack(() => void redrawDiagrams(body, () => alive && mine === redrawRev));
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

  /** The caret goes to the block that was double clicked: the shell reads its first source line. */
  function onDblClick(e: MouseEvent) {
    if (!(e.target instanceof Element)) return;
    const block = e.target.closest('[data-sourcepos]');
    const line = Number(block?.getAttribute('data-sourcepos')?.split(':')[0]);
    if (!block || !Number.isInteger(line) || line < 1) return;
    getSelection()?.removeAllRanges();
    body.dispatchEvent(new CustomEvent('mf-edit-at', { bubbles: true, detail: { line } }));
  }

  /** Load image: that one image is fetched, now and for the rest of the session. */
  function loadRemote(button: Element): void {
    const hold = button.closest<HTMLElement>('.mf-remote-image');
    const image = remoteImageFor(hold);
    if (!hold || !image) return;
    loadedImages.add(image.src);
    hold.replaceWith(loadedImage(image.src, image.alt));
  }

  function onClick(e: MouseEvent) {
    const load = e.target instanceof Element ? e.target.closest('.mf-load-image') : null;
    if (load) {
      e.preventDefault();
      loadRemote(load);
      return;
    }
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
  {#if gated}
    <div class="large" role="status">
      <p>{t('preview.largeNotice')}</p>
      <button type="button" onclick={() => {
          onreveal?.();
          approved = sourceId;
        }}>{t('preview.render')}</button>
    </div>
  {/if}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <article class="mf-prose" bind:this={body} hidden={gated} onclick={onClick} onauxclick={onAuxClick} ondblclick={onDblClick}></article>
</div>

<style>
  .mf-prose :global(.mf-remote-image) {
    display: inline-flex;
    align-items: center;
    gap: var(--space-4);
    max-inline-size: 100%;
    padding: var(--space-3) var(--space-5);
    border: 1px dashed var(--border-subtle);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    color: var(--text-muted);
    font-size: var(--text-sm);
  }
  .mf-prose :global(.mf-load-image) {
    padding: var(--space-2) var(--space-4);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
    cursor: default;
  }
  .mf-prose :global(.mf-load-image:hover) {
    border-color: var(--accent);
  }
  .mf-prose :global(.mf-load-image:focus-visible) {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .large {
    display: grid;
    justify-items: center;
    gap: var(--space-5);
    padding: var(--space-11) var(--space-8);
    color: var(--text-muted);
    text-align: center;
  }
  .large p {
    max-inline-size: 36ch;
    margin: 0;
  }
  .large button {
    padding: var(--space-3) var(--space-6);
    border: 1px solid var(--border-control);
    border-radius: var(--radius-control);
    background: var(--bg-elevated);
    color: var(--text-primary);
    font: inherit;
    cursor: default;
  }
  .large button:hover {
    border-color: var(--accent);
  }
  .large button:active {
    opacity: 0.7;
  }
</style>
