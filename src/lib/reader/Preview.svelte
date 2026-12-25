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

  /** Measured heights of chunks of long documents that are not in the page (see `windowed.ts`), by chunk key. */
  const chunkHeights = new Map<string, number>();
  /** Pixels per character of chunk HTML, learnt from chunks that were measured: the estimate for unseen ones. */
  const density = { px: 0, chars: 0 };
  /**
   * The `<details>` a reader opened in chunks that were let go, by chunk key: their positions among the chunk's
   * `<details>`. Put back when the chunk comes into the page again, so an opened one stays open (A11 patching rule).
   */
  const openDetails = new Map<string, number[]>();

  /** Drop the kept render (tests). */
  export function forgetRender(): void {
    last = null;
    loadedImages.clear();
    chunkHeights.clear();
    openDetails.clear();
    density.px = density.chars = 0;
  }
</script>

<script lang="ts">
  // The reader: the active document rendered in Rust, sanitised, and patched into the page.
  import { onDestroy, onMount, untrack } from 'svelte';
  import { t } from '../i18n/t';
  import { dirOf } from '../editor/imageSrc';
  import { openExternal, renderMarkdown } from '../ipc/api';
  import { documents } from '../state/documents.svelte';
  import { clamp, MEASURE, PREVIEW_LEADING, PREVIEW_SIZE } from '../state/look';
  import { settings } from '../state/settings.svelte';
  import { themeState } from '../theme/sync.svelte';
  import { enhance, redrawDiagrams } from './enhance';
  import { routeLink } from './links';
  import { patchBlocks, patchPreview } from './patch';
  import { loadedImage, prepareFragment, remoteImageFor } from './prepare';
  import { forgetHeights, settleHeights } from './settle';
  import { carryLive, chunkAtLine, chunkWithId, compose, DEFAULT_PX_PER_CHAR, marked, placeholder, splitChunks, WINDOW_THRESHOLD, type Chunk } from './windowed';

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
    onpatched?: (enhanced: boolean, article: HTMLElement, chunk: boolean) => void;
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

  // ---- Long documents: only the chunks near the viewport are in the page (windowed.ts, ruling R139) ----------

  interface Win {
    docId: string;
    out: RenderOut;
    dir: string | null;
    chunks: Chunk[];
    live: Set<number>;
  }
  /** The windowed page, or null while the page holds the whole document (short documents). */
  let win: Win | null = null;
  let io: IntersectionObserver | null = null;

  function heightOf(c: Chunk): number {
    return chunkHeights.get(c.key) ?? c.html.length * (density.chars > 0 ? density.px / density.chars : DEFAULT_PX_PER_CHAR);
  }

  /** What the page holds now: only a page of the same document drawn the same way can be patched block by block. */
  let page: { html: string; how: string } | null = null;

  /** Put `out` in the page: whole, or windowed when the document is long. */
  function place(out: RenderOut, docId: string, dir: string | null): void {
    // A windowed page holds its view itself (`keepView`); the browser's scroll anchoring would move it a second time.
    // Its blocks also lay out at their real size (no `content-visibility` skipping, see prose.css), so the height
    // keepView measures is the height the page settles at.
    const windowed = out.html.length > WINDOW_THRESHOLD;
    const sc = body.closest<HTMLElement>('.mf-preview');
    if (sc) sc.style.overflowAnchor = windowed ? 'none' : '';
    body.classList.toggle('mf-windowed', windowed);
    const before = win && page ? compose(win.chunks, win.live, heightOf) : page?.html;
    if (!windowed) win = null;
    else if (!win || win.out !== out || win.docId !== docId) {
      const chunks = splitChunks(out.html);
      const live = win && win.docId === docId ? carryLive(win.chunks, win.live, chunks) : new Set<number>();
      if (!live.size) for (const i of [0, 1]) if (i < chunks.length) live.add(i);
      win = { docId, out, dir, chunks, live };
    }
    if (win) win.dir = dir;
    const html = win ? compose(win.chunks, win.live, heightOf) : out.html;
    const how = JSON.stringify([docId, dir, settings.preview.remoteImages, out.frontMatter, windowed]);
    const piece = (h: string) => prepareFragment({ ...out, html: h, frontMatter: null }, dir, imageOpts());
    const patched = before !== undefined && page?.how === how && patchBlocks(body, before, html, out.frontMatter ? 1 : 0, piece);
    if (!patched) patchPreview(body, prepareFragment({ ...out, html }, dir, imageOpts()));
    page = { html: win ? '' : html, how };
    if (win) {
      reopen(win.live);
      if (density.chars === 0) learnDensity(win);
    }
    observe();
  }

  /** The first chunks seen tell how tall the unseen ones are likely to be, before the reader scrolls. */
  function learnDensity(w: Win): void {
    const starts = [...body.querySelectorAll<HTMLElement>(':scope > [data-mf-chunk]')];
    starts.forEach((el, k) => {
      const next = starts[k + 1];
      if (el.classList.contains('mf-hold') || !next) return;
      density.px += next.getBoundingClientRect().top - el.getBoundingClientRect().top;
      density.chars += w.chunks[Number(el.dataset.mfChunk)]!.html.length;
    });
    if (density.px <= 0) density.px = density.chars = 0;
    else for (const el of starts) if (el.classList.contains('mf-hold')) el.style.blockSize = `${heightOf(w.chunks[Number(el.dataset.mfChunk)]!)}px`;
  }

  /** Watch the placeholders: one coming near the viewport is put in the page. */
  function observe(): void {
    if (!win || typeof IntersectionObserver === 'undefined') {
      io?.disconnect();
      io = null;
      return;
    }
    io ??= new IntersectionObserver(
      (entries) => {
        const near = entries.filter((e) => e.isIntersecting && e.target.isConnected).map((e) => Number((e.target as HTMLElement).dataset.mfChunk));
        load(near);
      },
      // Chunks are let go three screens above and four below (`far`): loading starts well inside that.
      { root: body.closest('.mf-preview'), rootMargin: '150% 0px 250% 0px' },
    );
    // Watching one that is watched already does nothing; one that has left the page is not kept alive by it.
    for (const el of body.querySelectorAll(':scope > .mf-hold')) io.observe(el);
  }

  /** The top-level elements of live chunk `i`: from its marked first element up to the next chunk's first. */
  function chunkElements(i: number): Element[] {
    const out: Element[] = [];
    let el: Element | null = body.querySelector(`:scope > [data-mf-chunk="${i}"]`);
    while (el) {
      out.push(el);
      el = el.nextElementSibling;
      if (el?.hasAttribute('data-mf-chunk')) break;
    }
    return out;
  }

  const detailsIn = (els: Element[]): HTMLDetailsElement[] =>
    els.flatMap((e) => (e instanceof HTMLDetailsElement ? [e, ...e.querySelectorAll('details')] : [...e.querySelectorAll('details')]));

  /**
   * Run `patch` and keep the first block on screen where it was. Chunks coming in or going out above the viewport
   * swap estimated heights for real ones. Used for chunk loads and releases, never for a new render (the shell
   * places those itself).
   */
  function keepView(patch: () => void): void {
    const sc = body.closest<HTMLElement>('.mf-preview');
    if (!sc) return patch();
    const top = sc.getBoundingClientRect().top;
    let anchor: Element | null = null;
    let offset = 0;
    for (const el of body.children) {
      if (el.classList.contains('mf-hold') || !el.hasAttribute('data-sourcepos')) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom > top) {
        anchor = el;
        offset = r.top - top;
        break;
      }
    }
    patch();
    if (!anchor?.isConnected) return;
    const moved = anchor.getBoundingClientRect().top - top - offset;
    // Setting the position ends a scroll the browser is animating: only when something really moved.
    if (Math.abs(moved) >= 0.5) sc.scrollTop += moved;
  }

  /** Reopen the `<details>` the reader had open in chunks that came back. */
  function reopen(chunks: Iterable<number>): void {
    if (!win || openDetails.size === 0) return;
    for (const i of chunks) {
      const key = win.chunks[i]!.key;
      const opened = openDetails.get(key);
      if (!opened) continue;
      const all = detailsIn(chunkElements(i));
      for (const n of opened) all[n]?.setAttribute('open', '');
      openDetails.delete(key);
    }
  }

  /** The live chunks far from the viewport (more than three screens above or four below), with the height each has. */
  function far(): Array<{ i: number; height: number }> {
    const w = win;
    const sc = body.closest<HTMLElement>('.mf-preview');
    if (!w || !sc) return [];
    const view = sc.getBoundingClientRect();
    const h = Math.max(1, sc.clientHeight);
    const starts = [...body.querySelectorAll<HTMLElement>(':scope > [data-mf-chunk]')];
    const end = body.getBoundingClientRect().bottom - parseFloat(getComputedStyle(body).paddingBlockEnd || '0');
    return starts.flatMap((el, k) => {
      const i = Number(el.dataset.mfChunk);
      if (!w.live.has(i) || el.classList.contains('mf-hold')) return [];
      const top = el.getBoundingClientRect().top;
      const bottom = starts[k + 1]?.getBoundingClientRect().top ?? end;
      if (bottom >= view.top - 3 * h && top <= view.bottom + 4 * h) return [];
      return [{ i, height: Math.max(1, bottom - top) }];
    });
  }

  /** Swap chunks in and out where they stand; every other node of the page is left alone. */
  function swap(add: number[], drop: Array<{ i: number; height: number }>): void {
    const w = win!;
    keepView(() => {
      for (const i of add) {
        const hold = body.querySelector(`:scope > .mf-hold[data-mf-chunk="${i}"]`);
        if (!hold) continue;
        const frag = prepareFragment({ ...w.out, html: marked(w.chunks[i]!), frontMatter: null }, w.dir, imageOpts());
        io?.unobserve(hold);
        hold.replaceWith(...frag.children);
        w.live.add(i);
      }
      for (const { i, height } of drop) {
        const c = w.chunks[i]!;
        const els = chunkElements(i);
        const opened = detailsIn(els).flatMap((d, n) => (d.open ? [n] : []));
        if (opened.length) openDetails.set(c.key, opened);
        else openDetails.delete(c.key);
        chunkHeights.set(c.key, height);
        density.px += height;
        density.chars += c.html.length;
        w.live.delete(i);
        els[0]?.insertAdjacentHTML('beforebegin', placeholder(c, height));
        els.forEach((e) => e.remove());
      }
      reopen(add);
    });
    observe();
  }

  /** Put these chunks in the page, then draw what they hold. */
  function load(chunks: number[]): void {
    const w = win;
    const want = w ? chunks.filter((i) => i >= 0 && i < w.chunks.length && !w.live.has(i)) : [];
    if (!w || !alive || !want.length) return;
    swap(want, []);
    const still = () => alive && win === w;
    void afterPaint()
      .then(() => (still() ? enhance(body, w.out, still) : undefined))
      .then(() => (still() ? announce(true, true) : undefined));
  }

  /** Put the chunk holding source `line` (and its neighbours) in the page now: the caller measures right after. */
  function reveal(index: number): void {
    if (index >= 0) load([index - 1, index, index + 1]);
  }

  function onRevealLine(e: Event): void {
    if (win) reveal(chunkAtLine(win.chunks, (e as CustomEvent<{ line: number }>).detail.line));
  }

  // Scrolling far lets chunks go again (a quarter second after the scrolling stops).
  let trimTimer: ReturnType<typeof setTimeout> | undefined;
  function onScroll(): void {
    if (!win) return;
    clearTimeout(trimTimer);
    trimTimer = setTimeout(() => {
      const drop = win && alive ? far() : [];
      if (drop.length) swap([], drop);
    }, 250);
  }

  /** Give the blocks off screen their real height, so the scroll bar holds still (windowed pages keep their own). */
  let settling = 0;
  function settle(): void {
    if (win) return;
    const mine = ++settling;
    void settleHeights(body, () => alive && mine === settling);
  }

  // Another width or another type size changes every height: measured again once it has stopped changing.
  onMount(() => {
    if (typeof ResizeObserver === 'undefined') return;
    let width = body.clientWidth;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ro = new ResizeObserver(() => {
      if (body.clientWidth === width) return;
      width = body.clientWidth;
      // Blocks off screen are skipped again while the size changes, so dragging the divider stays light.
      body.classList.remove('mf-settled');
      clearTimeout(timer);
      timer = setTimeout(() => {
        forgetHeights(body);
        settle();
      }, 200);
    });
    ro.observe(body);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  });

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
        place(own.out, forDoc, dirOf(docPath));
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
    place(out, forDoc, dirOf(docPath));
    announce(false);
    const current = () => mine === seq && alive && forDoc === sourceId;
    // The page is painted first; math, diagrams and highlighted code follow in the next frames. Drawn before the
    // first frame, they held back a switch to Preview by the time they take (architecture A15).
    await afterPaint();
    if (!current()) return;
    await enhance(body, out, current);
    if (!current()) return;
    announce(true);
    settle();
  }

  /** Resolves once the frame after now has been painted (a frame callback, then a task); a task where nothing paints. */
  function afterPaint(): Promise<void> {
    return new Promise((done) => {
      const task = () => setTimeout(done, 0);
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(task);
      else task();
    });
  }

  /**
   * Tell the shell the page changed: `enhanced` once math, diagrams and code have been drawn as well. `chunk` when
   * only chunks of a long document came into the page (scrolling, a reveal): not a new render, so nothing that
   * re-applies a reading position may follow it, or it would undo the scroll or jump that brought the chunk in.
   */
  function announce(enhanced: boolean, chunk = false) {
    // The callback first: it is in place before the first patch of a fresh mount, which can be this very task.
    onpatched?.(enhanced, body, chunk);
    body.dispatchEvent(new CustomEvent('mf-patched', { bubbles: true, detail: { enhanced, chunk } }));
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
      // Another document opens with only what is on screen laid out.
      body.classList.remove('mf-settled');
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

  // Scroll sync and the outline ask for the chunk holding a source line before they measure (`revealLine`).
  onMount(() => {
    body.addEventListener('mf-reveal-line', onRevealLine);
    return () => body.removeEventListener('mf-reveal-line', onRevealLine);
  });

  onDestroy(() => {
    alive = false;
    seq++;
    io?.disconnect();
    clearTimeout(trimTimer);
    win = null;
  });

  const deps = {
    scrollToId(id: string) {
      if (win && !body.querySelector(`#${CSS.escape(id)}`)) reveal(chunkWithId(win.chunks, id));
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
<div
  class="mf-preview"
  class:serif={settings.preview.font === 'serif'}
  class:justify={settings.preview.justify}
  class:page={settings.preview.page}
  style:--preview-size="{clamp(settings.preview.fontSize, PREVIEW_SIZE.min, PREVIEW_SIZE.max)}px"
  style:--preview-leading={clamp(settings.preview.lineHeight, PREVIEW_LEADING.min, PREVIEW_LEADING.max)}
  style:--preview-measure={MEASURE[settings.preview.width]}
  role="region" aria-label={t('preview.label')} tabindex="0" onscroll={onScroll}>
  {#if gated}
    <div class="large" role="status">
      <p>{t('preview.largeNotice')}</p>
      <button type="button" onclick={() => {
          onreveal?.();
          approved = sourceId;
        }}>{t('preview.render')}</button>
    </div>
  {/if}
  {#if !source}<p class="empty">{t('preview.empty')}</p>{/if}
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
  /* Where the first line of the page will be. */
  .empty {
    position: absolute;
    inset-inline: 0;
    inline-size: min(var(--preview-measure), 100% - var(--space-11) * 2);
    margin: var(--space-11) auto 0;
    color: var(--text-muted);
    font-family: var(--preview-font);
    font-size: var(--preview-size);
    line-height: var(--preview-leading);
    pointer-events: none;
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
