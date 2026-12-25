import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { describe, expect, it } from 'vitest';
import { frontMatter } from './frontMatter';
import { liveStyle } from './liveStyle';

const ext = [markdown({ base: markdownLanguage, addKeymap: false, extensions: [frontMatter] })];
function names(doc: string): string[] {
  const out: string[] = [];
  ensureSyntaxTree(EditorState.create({ doc, extensions: ext }), doc.length, 1000)!.iterate({ enter: (n) => void out.push(n.name) });
  return out;
}

describe('front matter in the editor', () => {
  // `title: A` above `---` is a setext heading to plain CommonMark, so properties were drawn as a giant heading.
  it('is one block of its own, never a heading', () => {
    const got = names('---\ntitle: A\ntags: [x]\n---\n# H\n');
    expect(got.filter((n) => n === 'FrontMatter')).toHaveLength(1);
    expect(got).not.toContain('SetextHeading2');
    expect(got).toContain('ATXHeading1');
  });
  it('may close with three dots, and may be empty', () => {
    expect(names('---\na: b\n...\ntext')).toContain('FrontMatter');
    expect(names('---\n---\ntext')).toContain('FrontMatter');
  });
  it('is only at the very start and only when it is closed', () => {
    expect(names('---\n\nplain text\n')).not.toContain('FrontMatter');
    expect(names('---\n\nplain text\n')).toContain('HorizontalRule');
    expect(names('text\n\n---\na: b\n---\n')).not.toContain('FrontMatter');
  });
});

describe('alerts in the editor', () => {
  const classes = (doc: string) => {
    const view = new EditorView({ state: EditorState.create({ doc: `x\n\n${doc}`, extensions: [ext, liveStyle()] }), parent: document.body });
    const html = view.contentDOM.innerHTML;
    view.destroy();
    return html;
  };
  it('the [!NOTE] tag is not styled as a link, a real link still is', () => {
    expect(classes('> [!NOTE]\n> hello')).not.toContain('cm-md-link');
    expect(classes('> [!NOTE]\n> hello')).toContain('cm-md-strong');
    expect(classes('> [!x](https://e.com)')).toContain('cm-md-link');
  });
});
