<script lang="ts">
  // The Outline: the headings of the document on screen, read from the editor's syntax tree (no round trip).
  // Click jumps and puts the keys in the editor; drag a heading, or press Alt+Shift+Up/Down on it, to move its
  // whole section. The list follows the text after a pause of 150 ms, and the caret's section is marked.
  import { onMount, tick, untrack } from 'svelte';
  import { editorEditable, activeEditor, subscribeActive } from '../../editor/active';
  import type { EditorHandle } from '../../editor/createEditor';
  import { revealLine } from '../../editor/scrollSync';
  import { EditorView } from '@codemirror/view';
  import { t } from '../../i18n/t';
  import { documents } from '../../state/documents.svelte';
  import { sidebar } from '../../state/sidebar.svelte';
  import { ui } from '../../state/ui.svelte';
  import { canDrop, currentHeading, extractHeadings, moveHeading, readHeadings, moveStep, type Drop, type OutlineHeading } from './outline';

  /** The list is read again this long after the last change to the text or the caret. */
  const REFRESH_MS = 150;
  const DRAG_THRESHOLD = 4;

  let headings = $state.raw<OutlineHeading[]>([]);
  let current = $state(-1);
  /** The headings have been read at least once (a parse still running at mount reads as "not yet"). */
  let headingsRead = $state(false);
  let list: HTMLElement | undefined = $state();
  let drag = $state<{ index: number; drop: Drop | null } | null>(null);
  let pending: { index: number; y: number; pointerId: number } | null = null;
  let suppressClick = false;

  function read(force = false): void {
    const ed = activeEditor();
    if (!ed) {
      headings = [];
      current = -1;
      headingsRead = true;
      return;
    }
    const st = ed.view.state;
    // The tree as it stands now; when the parse is not at the end yet, ask again shortly rather than wait for it.
    const hs = force ? extractHeadings(st) : readHeadings(st);
    if (!hs) {
      later();
      return;
    }
    headingsRead = true;
    const same = hs.length === headings.length && hs.every((h, i) => h.from === headings[i]!.from && h.text === headings[i]!.text && h.level === headings[i]!.level);
    if (!same) headings = hs;
    current = currentHeading(hs, st.selection.main.head);
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(() => read(), REFRESH_MS);
  };

  let follow: (() => void) | null = null;
  function attach(): void {
    follow?.();
    const ed: EditorHandle | null = activeEditor();
    follow = ed ? ed.onSelect(later) : null;
    read();
  }

  onMount(() => {
    attach();
    const off = subscribeActive(attach);
    return () => {
      off();
      follow?.();
      clearTimeout(timer);
    };
  });

  // Another tab: its headings now, no waiting.
  $effect(() => {
    void documents.activeId;
    untrack(() => {
      clearTimeout(timer);
      // The editor swaps its state in a moment after the store changes.
      queueMicrotask(() => requestAnimationFrame(() => read()));
    });
  });

  function jump(h: OutlineHeading): void {
    const ed = activeEditor();
    if (!ed) return;
    ed.view.dispatch({ selection: { anchor: h.from }, effects: EditorView.scrollIntoView(h.from, { y: 'start', yMargin: 12 }), userEvent: 'select' });
    if (ui.mode === 'preview' && !ui.split) {
      const article = document.querySelector('.mf-preview .mf-prose');
      if (article) revealLine(article, h.line);
      const target = document.querySelector<HTMLElement>(`.mf-preview [data-sourcepos^="${h.line}:"]`);
      target?.scrollIntoView({ block: 'start' });
      document.querySelector<HTMLElement>('.mf-preview')?.focus({ preventScroll: true });
    } else {
      ed.focus();
    }
  }

  const buttons = () => [...(list?.querySelectorAll<HTMLButtonElement>('button.item') ?? [])];

  async function afterMove(movedFrom: number): Promise<void> {
    clearTimeout(timer);
    // Right after a move the list must be the new one: this read waits for the parse (the user just acted).
    read(true);
    await tick();
    const i = headings.findIndex((h) => h.from >= movedFrom);
    // The moved heading keeps the keys: its text is the one under the caret now.
    const at = current >= 0 ? current : Math.max(0, i);
    buttons()[at]?.focus();
  }

  function onkeydown(e: KeyboardEvent, index: number): void {
    if (e.altKey && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const ed = activeEditor();
      if (!ed || !editorEditable() || !headings[index]?.movable) return;
      if (moveStep(ed.view, index, e.key === 'ArrowUp' ? 'up' : 'down')) void afterMove(ed.view.state.selection.main.head);
      return;
    }
    const all = buttons();
    let next = -1;
    if (e.key === 'ArrowDown') next = Math.min(all.length - 1, index + 1);
    else if (e.key === 'ArrowUp') next = Math.max(0, index - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = all.length - 1;
    else if (e.key === 'Escape') {
      e.preventDefault();
      activeEditor()?.focus();
      return;
    } else return;
    e.preventDefault();
    all[next]?.focus();
  }

  // ---- Drag a heading (pointer events: the window takes over HTML drag and drop for file drops) ----------

  function dropAt(y: number, from: number): Drop | null {
    const items = buttons();
    if (items.length === 0) return null;
    const rects = items.map((b) => b.getBoundingClientRect());
    let i = rects.findIndex((r) => y >= r.top && y <= r.bottom);
    if (i < 0) i = y < rects[0]!.top ? 0 : rects.length - 1;
    const r = rects[i]!;
    const drop: Drop = y < r.top + r.height / 2 ? { before: i } : { after: i };
    return canDrop(headings, from, drop, activeEditor()?.view.state.doc.length ?? 0) ? drop : null;
  }

  function onpointerdown(e: PointerEvent, index: number): void {
    if (e.button !== 0 || !editorEditable() || !headings[index]?.movable) return;
    pending = { index, y: e.clientY, pointerId: e.pointerId };
  }
  function onpointermove(e: PointerEvent): void {
    if (!pending || e.pointerId !== pending.pointerId) return;
    if (!drag && Math.abs(e.clientY - pending.y) < DRAG_THRESHOLD) return;
    if (!drag) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { index: pending.index, drop: dropAt(e.clientY, pending.index) };
  }
  function onpointerup(e: PointerEvent): void {
    if (!pending || e.pointerId !== pending.pointerId) return;
    const d = drag;
    pending = null;
    drag = null;
    if (!d) return;
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);
    const ed = activeEditor();
    if (d.drop && ed && moveHeading(ed.view, d.index, d.drop)) void afterMove(ed.view.state.selection.main.head);
  }
  function oncancel(): void {
    pending = null;
    drag = null;
  }
  function onwindowkey(e: KeyboardEvent): void {
    if (drag && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      oncancel();
    }
  }

  // Keys move into the list when the command asked for the Outline.
  // A request made before this panel finished loading is still pending when it mounts, and it waits until the
  // headings have been read: a parse still running at mount must not use the request up on an empty list.
  $effect(() => {
    void sidebar.focusToken;
    if (!headingsRead) return;
    untrack(() => {
      if (sidebar.pending !== 'outline') return;
      sidebar.pending = null;
      void tick().then(() => (buttons()[Math.max(0, current)] ?? buttons()[0])?.focus());
    });
  });

  const dropIndex = $derived(drag?.drop ? ('before' in drag.drop ? drag.drop.before : drag.drop.after) : -1);
  const dropSide = $derived(drag?.drop ? ('before' in drag.drop ? 'before' : 'after') : '');
</script>

<svelte:window onkeydowncapture={onwindowkey} />

<div class="outline">
  {#if headings.length === 0}
    <p class="note">{t('outline.empty')}</p>
  {:else}
    <nav aria-label={t('outline.label')}>
      <ul bind:this={list}>
        {#each headings as h, i (h.from + ':' + i)}
          <li style:--level={h.level}>
            <button
              type="button"
              class="item"
              class:current={i === current}
              class:fixed={!h.movable}
              class:dragging={drag?.index === i}
              class:drop-before={dropIndex === i && dropSide === 'before'}
              class:drop-after={dropIndex === i && dropSide === 'after'}
              aria-current={i === current ? 'location' : undefined}
              title={h.movable ? t('outline.hint') : t('outline.hintFixed')}
              onclick={() => {
                if (!suppressClick) jump(h);
              }}
              onkeydown={(e) => onkeydown(e, i)}
              onpointerdown={(e) => onpointerdown(e, i)}
              onpointermove={onpointermove}
              onpointerup={onpointerup}
              onpointercancel={oncancel}
            >
              <span class="level" aria-hidden="true">H{h.level}</span>
              <span class="text">{h.text || t('outline.untitled')}</span>
            </button>
          </li>
        {/each}
      </ul>
    </nav>
  {/if}
</div>

<style>
  .outline {
    block-size: 100%;
    overflow: auto;
    padding-block: var(--space-2);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .item {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    inline-size: 100%;
    min-block-size: var(--list-row);
    padding-block: var(--space-2);
    padding-inline-start: calc(var(--space-5) + (var(--level) - 1) * var(--space-5));
    padding-inline-end: var(--space-4);
    border: 0;
    border-inline-start: 2px solid transparent;
    background: transparent;
    color: var(--text-primary);
    font: inherit;
    text-align: start;
    cursor: default;
    touch-action: none;
    user-select: none;
  }
  .item:hover {
    background: var(--bg-elevated);
  }
  .item.current {
    border-inline-start-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 12%, transparent);
  }
  .item.dragging {
    opacity: 0.5;
  }
  .item.drop-before {
    box-shadow: inset 0 2px 0 var(--accent);
  }
  .item.drop-after {
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .item:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .level {
    flex: none;
    color: var(--text-muted);
    font-size: var(--text-xs);
  }
  .text {
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .note {
    margin: 0;
    padding: var(--space-5);
    color: var(--text-muted);
  }
</style>
