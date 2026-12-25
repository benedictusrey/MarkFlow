// The editor's look, written entirely against CSS variables so a theme switch never rebuilds the editor.
import { EditorView } from '@codemirror/view';

const code = { fontFamily: 'var(--font-code)', fontSize: '0.9em' };

export const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--bg-editor)',
    color: 'var(--text-primary)',
    fontFamily: 'var(--editor-face, var(--font-writing))',
    fontSize: 'var(--editor-size)',
  },
  '&.cm-focused': { outline: 'none' },
  // Opaque itself, although the editor behind it is too: only then does scrolling move the text already painted instead of painting it again.
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'var(--editor-leading)', overflow: 'auto', backgroundColor: 'var(--bg-editor)' },
  '.cm-content': {
    caretColor: 'var(--accent)',
    // A centred readable measure: whatever is left of the measure becomes side padding, so clicks in the margins still land in the text.
    paddingInline: 'var(--editor-pad, max(var(--space-9), calc((100% - var(--editor-measure)) / 2)))',
    paddingBlock: 'var(--space-9) var(--space-11)',
  },
  '.cm-content[data-hint]::before': { content: 'attr(data-hint)', position: 'absolute', color: 'var(--text-muted)', pointerEvents: 'none' },
  '.cm-line': { padding: 0 },
  '.cm-cursor, .cm-dropCursor': { borderLeft: '2px solid var(--accent)', marginLeft: '-1px' },
  // The base theme paints focused selections with a more specific selector, hence !important.
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': {
    background: 'var(--selection) !important',
  },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    color: 'var(--text-muted)',
    border: 'none',
    fontFamily: 'var(--font-code)',
    fontSize: '0.8em',
  },
  '.cm-lineNumbers .cm-gutterElement': { paddingInline: 'var(--space-4) var(--space-2)' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent' },

  // Live styling
  '.cm-md-h1, .cm-md-h2, .cm-md-h3, .cm-md-h4, .cm-md-h5, .cm-md-h6': { fontWeight: 'var(--heading-weight)', lineHeight: '1.3', color: 'var(--md-heading)' },
  '.cm-md-h1': { fontSize: 'var(--heading-1)', paddingTop: '0.4em' },
  '.cm-md-h2': { fontSize: 'var(--heading-2)', paddingTop: '0.35em' },
  '.cm-md-h3': { fontSize: 'var(--heading-3)', paddingTop: '0.3em' },
  '.cm-md-h4': { fontSize: 'var(--heading-4)' },
  '.cm-md-h5': { fontSize: 'var(--heading-5)' },
  '.cm-md-h6': { fontSize: 'var(--heading-6)' },
  '.cm-md-strong': { fontWeight: '700' },
  '.cm-md-em': { fontStyle: 'italic' },
  '.cm-md-strike': { textDecoration: 'line-through', color: 'var(--text-muted)' },
  '.cm-md-code': {
    ...code,
    backgroundColor: 'var(--md-code-bg)',
    borderRadius: 'var(--radius-control)',
    paddingInline: '0.2em',
  },
  '.cm-md-link': { color: 'var(--md-link)', textDecoration: 'underline', textUnderlineOffset: '0.15em' },
  '.cm-md-mark': { ...code, color: 'var(--md-mark)', fontWeight: '400', fontStyle: 'normal', textDecoration: 'none' },
  // Marks inside something already in the code face must not shrink twice (column alignment depends on it).
  '.cm-md-table-row .cm-md-mark, .cm-md-codeblock .cm-md-mark, .cm-md-code .cm-md-mark': { fontSize: '1em' },
  '.cm-md-quote': {
    borderInlineStart: '2px solid var(--md-quote-bar)',
    paddingInlineStart: 'var(--space-5)',
    color: 'var(--text-muted)',
  },
  '.cm-md-codeblock': { ...code, backgroundColor: 'var(--md-code-bg)', paddingInline: 'var(--space-4)' },
  '.cm-md-frontmatter': { ...code, color: 'var(--text-muted)' },
  '.cm-md-hr': {
    backgroundImage: 'linear-gradient(var(--border-subtle), var(--border-subtle))',
    backgroundSize: '100% 1px',
    backgroundPosition: '0 50%',
    backgroundRepeat: 'no-repeat',
  },
  '.cm-md-hr:has(.cm-md-mark)': { backgroundImage: 'none' },
  '.cm-md-table-row': code,
  '.cm-md-table-head': { fontWeight: '700' },
  '.cm-md-pad': { display: 'inline-block', height: '1px' },
  '.cm-md-task': {
    width: '1em',
    height: '1em',
    margin: '0 0.35em 0 0',
    verticalAlign: '-0.12em',
    accentColor: 'var(--accent)',
  },
  '.cm-md-image': { paddingBlock: 'var(--space-4)' },
  '.cm-md-image img': { display: 'block', maxWidth: '100%', maxHeight: '320px', borderRadius: 'var(--radius-control)' },
  '.cm-md-image-missing': { color: 'var(--text-muted)', fontFamily: 'var(--font-ui)', fontSize: 'var(--text-sm)', lineHeight: 'var(--leading-ui)' },

  // Find and replace (the search panel keeps CodeMirror's markup; only the look is ours)
  '.cm-panels': { backgroundColor: 'var(--bg-chrome)', color: 'var(--text-primary)', fontFamily: 'var(--font-ui)', fontSize: 'var(--text-base)' },
  '.cm-panels-top': { borderBottom: '1px solid var(--border-subtle)' },
  '.cm-search': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 'var(--space-3)', padding: 'var(--space-3) var(--space-8) var(--space-3) var(--space-5)' },
  '.cm-search br': { display: 'none' },
  '.cm-search label': { display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)', color: 'var(--text-muted)', fontSize: 'var(--text-sm)' },
  '.cm-search .cm-textfield': {
    padding: 'var(--space-2) var(--space-3)',
    border: '1px solid var(--border-control)',
    borderRadius: 'var(--radius-control)',
    backgroundColor: 'var(--bg-editor)',
    color: 'var(--text-primary)',
    font: 'inherit',
  },
  '.cm-search .cm-textfield:focus-visible': { outline: '2px solid var(--accent)', outlineOffset: '-1px' },
  '.cm-search .cm-button': {
    padding: 'var(--space-2) var(--space-4)',
    border: '1px solid var(--border-control)',
    borderRadius: 'var(--radius-control)',
    backgroundColor: 'var(--bg-elevated)',
    backgroundImage: 'none',
    color: 'var(--text-primary)',
    font: 'inherit',
  },
  '.cm-search .cm-button:hover': { backgroundColor: 'var(--bg-panel)' },
  '.cm-search .cm-button:focus-visible': { outline: '2px solid var(--accent)', outlineOffset: '-1px' },
  '.cm-search [name=close]': { position: 'absolute', top: 'var(--space-2)', right: 'var(--space-3)', border: 'none', background: 'transparent', color: 'var(--text-muted)', fontSize: '1.2em' },
  '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--signal-amber) 30%, transparent)', outline: 'none' },
  '.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--accent) 40%, transparent)' },

  // Suggestions: the underline says the kind (spelling coral and wavy, style teal and dotted, Markdown faint and dotted);
  // the gutter mark and the lightbulb sit in the left margin without taking any width from the text.
  '.mf-diag': { textDecorationLine: 'underline', textDecorationThickness: '1px', textUnderlineOffset: '0.22em' },
  '.mf-diag-spelling': { textDecorationStyle: 'wavy', textDecorationColor: 'var(--signal-coral)' },
  '.mf-diag-style': { textDecorationStyle: 'dotted', textDecorationColor: 'var(--signal-teal)' },
  '.mf-diag-hygiene': { textDecorationStyle: 'dotted', textDecorationColor: 'color-mix(in srgb, var(--text-muted) 60%, transparent)' },
  '.mf-diag-gutter': { inlineSize: '0', overflow: 'visible' },
  '.mf-diag-gutter .cm-gutterElement': { position: 'relative', overflow: 'visible', padding: '0' },
  '.mf-gutter-bar': { position: 'absolute', insetInlineStart: '6px', insetBlock: '3px', inlineSize: '2px', borderRadius: '1px' },
  '.mf-gutter-spelling': { backgroundColor: 'var(--signal-coral)' },
  '.mf-gutter-style': { backgroundColor: 'var(--signal-teal)' },
  '.mf-gutter-hygiene': { backgroundColor: 'color-mix(in srgb, var(--text-muted) 60%, transparent)' },
  '.mf-gutter-bulb': {
    position: 'absolute',
    insetInlineStart: '2px',
    insetBlockStart: '50%',
    display: 'grid',
    placeItems: 'center',
    inlineSize: '18px',
    blockSize: '18px',
    marginBlockStart: '-9px',
    borderRadius: 'var(--radius-control)',
    color: 'var(--accent)',
    cursor: 'default',
  },
  '.mf-gutter-bulb:hover': { backgroundColor: 'var(--bg-elevated)' },

  // AI: the text a result card works on is tinted, and ghost text is the muted colour after the caret (at full strength: 4.5:1 is tested for it).
  '.mf-ai-target': { backgroundColor: 'color-mix(in srgb, var(--accent) 14%, transparent)' },
  '.mf-ai-card': { display: 'block', marginBlock: 'var(--space-3)' },
  '.mf-ghost': { color: 'var(--text-muted)', pointerEvents: 'none', whiteSpace: 'pre-wrap' },

  // Focus mode, typewriter scrolling, and the style preview of the Styles gallery
  '.cm-md-dim': { opacity: '0.38' },
  '.cm-typewriter .cm-scroller': { paddingBottom: '50vh' },
  '.cm-md-pv0': { fontSize: '1em !important', fontWeight: '400 !important' },
  '.cm-md-pv1, .cm-md-pv2, .cm-md-pv3, .cm-md-pv4, .cm-md-pv5, .cm-md-pv6': { fontWeight: 'var(--heading-weight) !important', lineHeight: '1.3' },
  '.cm-md-pv1': { fontSize: 'var(--heading-1) !important' },
  '.cm-md-pv2': { fontSize: 'var(--heading-2) !important' },
  '.cm-md-pv3': { fontSize: 'var(--heading-3) !important' },
  '.cm-md-pv4': { fontSize: 'var(--heading-4) !important' },
  '.cm-md-pv5': { fontSize: 'var(--heading-5) !important' },
  '.cm-md-pv6': { fontSize: 'var(--heading-6) !important' },

  '@media (prefers-reduced-motion: reduce)': { '.cm-cursorLayer': { animation: 'none !important' } },
});
