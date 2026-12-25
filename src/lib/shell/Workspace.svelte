<script lang="ts">
  // The writing surface: the editor, the preview, or both side by side. The editor stays mounted while it
  // is hidden so its text, undo history and scroll position survive; the preview exists only while it is shown.
  // Whatever the user was reading stays where it is when the view changes (through comrak's source positions).
  import { untrack } from 'svelte';
  import { activeEditor } from '../editor/active';
  import Editor from '../editor/Editor.svelte';
  import {
    atEnd,
    editorTopLine,
    measureBlocks,
    nearestBlock,
    offsetOfLine,
    placeCaret,
    previewTopLine,
    restorePreview,
    scrollEditorSmooth,
    scrollEditorTo,
    scrollPreviewTo,
    type Block,
  } from '../editor/scrollSync';
  import { t } from '../i18n/t';
  import Preview from '../reader/Preview.svelte';
  import { documents } from '../state/documents.svelte';
  import { update } from '../state/settings.svelte';
  import { setMode, setSplitPct, SPLIT_MAX, SPLIT_MIN, ui } from '../state/ui.svelte';

  const showEditor = $derived(ui.split || ui.mode === 'markdown');
  const showPreview = $derived(ui.split || ui.mode === 'preview');

  let work: HTMLDivElement;
  let editorPane: HTMLDivElement;
  let previewPane: HTMLDivElement | undefined = $state();

  const scroller = () => previewPane?.querySelector<HTMLElement>('.mf-preview') ?? null;
  const article = () => previewPane?.querySelector<HTMLElement>('.mf-prose') ?? null;
  const editorView = () => activeEditor()?.view ?? null;

  /** Measured blocks of the preview; dropped whenever the page may have changed shape. */
  let blockCache: Block[] | null = null;
  function blocks(): Block[] {
    const sc = scroller();
    const ar = article();
    return (blockCache ??= sc && ar ? measureBlocks(sc, ar) : []);
  }

  // ---- Keeping the reading position across a change of view -------------------------------------------

  /** What the DOM shows right now (updated before it changes). */
  let editorShown = true;
  let previewShown = false;
  /** Source line to bring to the top of a pane once it is visible and drawn. -1: whatever the editor shows then. */
  let pendingPreview: number | null = null;
  let pendingEditor: number | null = null;
  /** Re-applied once when math and diagrams have been drawn, unless the reader has scrolled since. */
  let holdLine: number | null = null;
  let shownDoc = documents.activeId;

  $effect.pre(() => {
    const wantEditor = showEditor;
    const wantPreview = showPreview;
    const doc = documents.activeId;
    untrack(() => {
      const view = editorView();
      if (wantPreview && !previewShown) pendingPreview = view ? editorTopLine(view) : 1;
      if (wantEditor && !editorShown) {
        const sc = scroller();
        const ar = article();
        pendingEditor = sc && ar ? previewTopLine(sc, measureBlocks(sc, ar)) : null;
      }
      // Another document under the same preview: it follows what the editor shows for that document.
      if (doc !== shownDoc && wantPreview && previewShown) {
        pendingPreview = -1;
        holdLine = null;
      }
      shownDoc = doc;
      editorShown = wantEditor;
      previewShown = wantPreview;
      if (!wantPreview) blockCache = null;
    });
  });

  let shownMode = ui.mode;
  let focusedDoc = documents.activeId;
  $effect(() => {
    const mode = ui.mode;
    const doc = documents.activeId;
    // Also runs after a change of view: the DOM is up to date.
    void ui.split;
    untrack(() => {
      const view = editorView();
      if (pendingEditor !== null && view) {
        scrollEditorTo(view, pendingEditor);
        pendingEditor = null;
      }
      if (ui.caretLine !== null && view) {
        placeCaret(view, ui.caretLine);
        ui.caretLine = null;
      }
      // Keys must reach the pane that is showing: a hidden editor takes none.
      if (mode !== shownMode || (doc !== focusedDoc && !showEditor)) {
        const moved = mode !== shownMode;
        shownMode = mode;
        focusedDoc = doc;
        // Arrow keys on the switch keep the focus on the switch; the shortcut and a click move it into the page.
        if (!moved || ui.source !== 'keyboard-radio') {
          if (mode === 'preview') scroller()?.focus({ preventScroll: true });
          else activeEditor()?.focus();
        }
      }
    });
  });

  /** Called by the preview itself, so it is in place for a first patch that happens during the mount. */
  function onPatched(enhanced: boolean, ar: HTMLElement, chunk = false) {
    blockCache = null;
    // Chunks of a long document coming into the page follow a scroll or a jump: holding the reading position
    // again would throw the reader back to where the switch left them.
    if (chunk) return;
    const sc = ar.closest<HTMLElement>('.mf-preview');
    if (!sc) return;
    if (!enhanced && pendingPreview !== null) {
      const view = editorView();
      const line = pendingPreview === -1 ? (view ? editorTopLine(view) : 1) : pendingPreview;
      pendingPreview = null;
      holdLine = line;
      restorePreview(sc, ar, line);
    } else if (enhanced && holdLine !== null) {
      restorePreview(sc, ar, holdLine);
    } else if (!enhanced && ui.split) {
      keepCaretInView(sc);
    }
  }

  /** Editing in split view: after a patch the block being typed in must still be on screen in the preview. */
  function keepCaretInView(sc: HTMLElement) {
    const view = editorView();
    if (!view || !view.hasFocus || driver !== 'editor') return;
    const head = view.state.selection.main.head;
    const line = view.state.doc.lineAt(head).number;
    const list = blocks();
    const block = nearestBlock(list, line);
    if (!block) return;
    const top = offsetOfLine(list, line);
    if (top >= sc.scrollTop && top <= sc.scrollTop + sc.clientHeight - 24) return;
    const coords = view.coordsAtPos(head);
    const y = coords ? coords.top - view.scrollDOM.getBoundingClientRect().top : 0;
    scrollPreviewTo(sc, list, line, Math.max(0, y));
  }

  // ---- Double click in the preview ---------------------------------------------------------------------

  function onEditAt(e: Event) {
    const line = (e as CustomEvent<{ line: number }>).detail.line;
    if (ui.split) {
      const view = editorView();
      driver = 'editor';
      if (view) placeCaret(view, line);
      activeEditor()?.focus();
    } else {
      ui.caretLine = line;
      setMode('markdown');
    }
  }

  // ---- Scroll sync in split view -----------------------------------------------------------------------

  /** The pane the reader is moving: only its scrolls are followed, so the other pane's echo is ignored. */
  let driver: 'editor' | 'preview' = 'editor';
  let frame = 0;

  function follow(from: 'editor' | 'preview') {
    if (!ui.split || from !== driver || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const view = editorView();
      const sc = scroller();
      if (!view || !sc || !article()) return;
      if (from === 'editor') {
        if (atEnd(view.scrollDOM)) sc.scrollTop = sc.scrollHeight;
        else scrollPreviewTo(sc, blocks(), editorTopLine(view));
      } else if (atEnd(sc)) {
        view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight;
      } else {
        scrollEditorSmooth(view, previewTopLine(sc, blocks()));
      }
    });
  }

  $effect(() => {
    if (!ui.split || !previewPane) return;
    const ed = editorPane;
    const pv = previewPane;
    const own = (pane: 'editor' | 'preview') => () => {
      driver = pane;
      if (pane === 'preview') holdLine = null;
    };
    const fromEditor = own('editor');
    const fromPreview = own('preview');
    const onEditorScroll = (e: Event) => {
      if ((e.target as Element).classList?.contains('cm-scroller')) follow('editor');
    };
    const onPreviewScroll = (e: Event) => {
      if ((e.target as Element).classList?.contains('mf-preview')) follow('preview');
    };
    const intent = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const;
    for (const type of intent) {
      ed.addEventListener(type, fromEditor, { capture: true, passive: true });
      pv.addEventListener(type, fromPreview, { capture: true, passive: true });
    }
    ed.addEventListener('scroll', onEditorScroll, { capture: true, passive: true });
    pv.addEventListener('scroll', onPreviewScroll, { capture: true, passive: true });
    return () => {
      for (const type of intent) {
        ed.removeEventListener(type, fromEditor, true);
        pv.removeEventListener(type, fromPreview, true);
      }
      ed.removeEventListener('scroll', onEditorScroll, true);
      pv.removeEventListener('scroll', onPreviewScroll, true);
      cancelAnimationFrame(frame);
      frame = 0;
    };
  });

  // Listeners on the preview pane, which comes and goes.
  $effect(() => {
    const pane = previewPane;
    if (!pane) return;
    const ar = pane.querySelector('.mf-prose');
    const ro = ar ? new ResizeObserver(() => (blockCache = null)) : null;
    if (ar) ro!.observe(ar);
    const stopReading = () => (holdLine = null);
    pane.addEventListener('mf-edit-at', onEditAt);
    pane.addEventListener('wheel', stopReading, { passive: true });
    pane.addEventListener('keydown', stopReading);
    pane.addEventListener('pointerdown', stopReading);
    return () => {
      ro?.disconnect();
      pane.removeEventListener('mf-edit-at', onEditAt);
      pane.removeEventListener('wheel', stopReading);
      pane.removeEventListener('keydown', stopReading);
      pane.removeEventListener('pointerdown', stopReading);
    };
  });

  // ---- The divider -------------------------------------------------------------------------------------

  let dragging = false;
  function dragStart(e: PointerEvent) {
    if (e.button !== 0) return;
    dragging = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function dragMove(e: PointerEvent) {
    if (!dragging) return;
    const r = work.getBoundingClientRect();
    setSplitPct(((e.clientX - r.left) / r.width) * 100);
  }
  const keepSplit = () => void update({ ui: { splitPct: ui.splitPct } }).catch(() => {});
  function dragEnd() {
    if (dragging) keepSplit();
    dragging = false;
  }
  function onDividerKey(e: KeyboardEvent) {
    const step = e.key === 'ArrowLeft' ? -5 : e.key === 'ArrowRight' ? 5 : 0;
    if (step) setSplitPct(ui.splitPct + step);
    else if (e.key === 'Home') setSplitPct(SPLIT_MIN);
    else if (e.key === 'End') setSplitPct(SPLIT_MAX);
    else return;
    e.preventDefault();
    keepSplit();
  }
</script>

<div class="work" class:split={ui.split} bind:this={work} style:grid-template-columns={ui.split ? `${ui.splitPct}% var(--divider) minmax(0, 1fr)` : undefined}>
  <div class="pane editor" class:off={!showEditor} inert={!showEditor} bind:this={editorPane}><Editor /></div>
  {#if ui.split}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="divider"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('split.resize')}
      aria-valuemin={SPLIT_MIN}
      aria-valuemax={SPLIT_MAX}
      aria-valuenow={Math.round(ui.splitPct)}
      tabindex="0"
      onpointerdown={dragStart}
      onpointermove={dragMove}
      onpointerup={dragEnd}
      onpointercancel={dragEnd}
      onkeydown={onDividerKey}
    ></div>
  {/if}
  {#if showPreview}
    <div class="pane preview" bind:this={previewPane}><Preview
        onpatched={onPatched}
        ongated={() => (pendingPreview = null)}
        onreveal={() => {
          // A large document drawn on request starts where the editor is, not where it was when the page was left unrendered.
          pendingPreview = -1;
          holdLine = null;
        }}
      /></div>
  {/if}
</div>

<style>
  .work {
    --divider: 7px;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    block-size: 100%;
    background: var(--bg-editor);
  }
  .pane {
    grid-row: 1;
    grid-column: 1;
    min-inline-size: 0;
    min-block-size: 0;
    overflow: hidden;
  }
  /* Hidden but still laid out, so the editor keeps its size, its scroll position and its measurements. */
  .pane.off {
    visibility: hidden;
    pointer-events: none;
  }
  .split .preview {
    grid-column: 3;
  }
  .divider {
    grid-row: 1;
    grid-column: 2;
    position: relative;
    cursor: col-resize;
    touch-action: none;
    background: var(--bg-editor);
  }
  .divider::before {
    content: '';
    position: absolute;
    inset-block: 0;
    inset-inline-start: calc(50% - 0.5px);
    inline-size: 1px;
    background: var(--border-subtle);
  }
  .divider:hover::before,
  .divider:focus-visible::before {
    inline-size: 3px;
    inset-inline-start: calc(50% - 1.5px);
    background: var(--accent);
  }
  .divider:focus-visible {
    outline: none;
  }
</style>
