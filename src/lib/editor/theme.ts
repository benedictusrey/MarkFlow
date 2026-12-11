// The editor's look, written entirely against CSS variables so a theme switch never rebuilds the editor.
import { EditorView } from '@codemirror/view';

const code = { fontFamily: 'var(--font-code)', fontSize: '0.9em' };

export const editorTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--bg-editor)',
    color: 'var(--text-primary)',
    fontFamily: 'var(--font-writing)',
    fontSize: 'var(--editor-size)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'var(--editor-leading)', overflow: 'auto' },
  '.cm-content': {
    caretColor: 'var(--accent)',
    // A centred readable measure: whatever is left of the measure becomes side padding, so clicks in the margins still land in the text.
    paddingInline: 'var(--editor-pad, max(var(--space-9), calc((100% - var(--editor-measure)) / 2)))',
    paddingBlock: 'var(--space-9) var(--space-11)',
  },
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
  '.cm-md-h1, .cm-md-h2, .cm-md-h3, .cm-md-h4, .cm-md-h5, .cm-md-h6': { fontWeight: 'var(--heading-weight)', lineHeight: '1.3' },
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
    backgroundColor: 'var(--bg-panel)',
    borderRadius: 'var(--radius-control)',
    paddingInline: '0.2em',
  },
  '.cm-md-link': { color: 'var(--accent)', textDecoration: 'underline', textUnderlineOffset: '0.15em' },
  '.cm-md-mark': { ...code, color: 'var(--text-muted)', fontWeight: '400', fontStyle: 'normal', textDecoration: 'none' },
  // Marks inside something already in the code face must not shrink twice (column alignment depends on it).
  '.cm-md-table-row .cm-md-mark, .cm-md-codeblock .cm-md-mark, .cm-md-code .cm-md-mark': { fontSize: '1em' },
  '.cm-md-quote': {
    borderInlineStart: '2px solid var(--border-subtle)',
    paddingInlineStart: 'var(--space-5)',
    color: 'var(--text-muted)',
  },
  '.cm-md-codeblock': { ...code, backgroundColor: 'var(--bg-panel)', paddingInline: 'var(--space-4)' },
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

  '@media (prefers-reduced-motion: reduce)': { '.cm-cursorLayer': { animation: 'none !important' } },
});
