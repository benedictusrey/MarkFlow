import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  insertBookmark,
  insertCallout,
  insertComment,
  insertDetails,
  insertFootnote,
  insertFrontMatter,
  insertMathBlock,
  insertMathInline,
  insertMermaid,
  insertToc,
  slugify,
  MERMAID_TEMPLATES,
} from './inserts';
import { toggleInline } from './mdCommands';
import { exec, make, run, show } from './editorTestUtil';
import { TOC_CLOSE, TOC_OPEN } from './toc';

afterEach(() => vi.useRealTimers());
const doc = (spec: string, cmd: Parameters<typeof exec>[1]) => exec(make(spec), cmd).state.doc.toString();

describe('slugify', () => {
  it('follows the GitHub rules', () => {
    expect(slugify('My Heading!')).toBe('my-heading');
    expect(slugify('  Über uns & more  ')).toBe('über-uns--more');
    expect(slugify('a_b-c')).toBe('a_b-c');
  });
});

describe('footnote', () => {
  it('puts a reference at the caret and a definition at the end, with the caret in it', () => {
    const s = exec(make('Hello| world\n'), insertFootnote).state;
    expect(s.doc.toString()).toBe('Hello[^1] world\n\n[^1]: ');
    expect(s.selection.main.head).toBe(s.doc.length);
  });
  it('takes the next number and stacks definitions', () => {
    expect(doc('A[^1] b|\n\n[^1]: one', insertFootnote)).toBe('A[^1] b[^2]\n\n[^1]: one\n[^2]: ');
  });
  it('is one transaction', () => {
    expect(exec(make('x|'), insertFootnote).transactions).toBe(1);
  });
});

describe('bookmark', () => {
  it('anchors the selection under its slug', () => {
    expect(doc('«My Heading»', insertBookmark)).toBe('<a id="my-heading"></a>My Heading');
  });
  it('offers an id to edit when nothing is selected', () => {
    const s = exec(make('|'), insertBookmark).state;
    expect(s.doc.toString()).toBe('<a id="bookmark"></a>');
    expect(s.sliceDoc(s.selection.main.from, s.selection.main.to)).toBe('bookmark');
  });
});

describe('front matter', () => {
  it('is added at the top when absent, with the caret after the title key', () => {
    const s = exec(make('# Hi|'), insertFrontMatter).state;
    expect(s.doc.toString()).toBe('---\ntitle: \n---\n\n# Hi');
    expect(s.selection.main.head).toBe('---\ntitle: '.length);
  });
  it('moves the caret into the block that is there', () => {
    const s = exec(make('---\ntags: a\n---\n\ntext|'), insertFrontMatter).state;
    expect(s.doc.toString()).toBe('---\ntags: a\n---\n\ntext');
    expect(s.selection.main.head).toBe('---\n'.length);
  });
});

describe('blocks', () => {
  it('details wraps a selection and selects the summary', () => {
    const s = exec(make('«body»'), insertDetails).state;
    expect(s.doc.toString()).toBe('<details>\n<summary>Summary</summary>\n\nbody\n\n</details>');
    expect(s.sliceDoc(s.selection.main.from, s.selection.main.to)).toBe('Summary');
  });
  it('comment surrounds the selection or leaves the caret inside', () => {
    expect(run('«note»', insertComment)).toBe('<!-- «note» -->');
    expect(run('a |b', insertComment)).toBe('a <!-- | -->b');
  });
  it('math: inline wraps, block makes a $$ block', () => {
    expect(run('«x»', insertMathInline)).toBe('$«x»$');
    expect(run('|', insertMathInline)).toBe('$|$');
    expect(run('|', insertMathBlock)).toBe('$$\n|\n$$\n');
  });
  it('mermaid inserts a fenced starter for each template', () => {
    expect(Object.keys(MERMAID_TEMPLATES)).toEqual(['flowchart', 'sequence', 'gantt', 'class']);
    for (const kind of Object.keys(MERMAID_TEMPLATES) as Array<keyof typeof MERMAID_TEMPLATES>) {
      const out = doc('|', insertMermaid(kind));
      expect(out.startsWith('```mermaid\n')).toBe(true);
      expect(out.trimEnd().endsWith('\n```')).toBe(true);
    }
    expect(doc('|', insertMermaid('flowchart'))).toContain('flowchart TD');
    expect(doc('|', insertMermaid('sequence'))).toContain('sequenceDiagram');
    expect(doc('|', insertMermaid('gantt'))).toContain('gantt');
    expect(doc('|', insertMermaid('class'))).toContain('classDiagram');
  });
});

describe('callouts', () => {
  it('quotes the selected lines under an alert header', () => {
    expect(doc('«one\ntwo»', insertCallout('note'))).toBe('> [!NOTE]\n> one\n> two');
  });
  it('leaves the caret in an empty callout', () => {
    expect(run('|', insertCallout('warning'))).toBe('> [!WARNING]\n> |');
  });
  it('changes the kind of a callout that is there', () => {
    expect(doc('> [!NOTE]\n> text|', insertCallout('tip'))).toBe('> [!TIP]\n> text');
  });
  it('covers Note, Tip, Important, Warning and Caution', () => {
    for (const k of ['note', 'tip', 'important', 'warning', 'caution'] as const) expect(doc('x|', insertCallout(k))).toContain(`[!${k.toUpperCase()}]`);
  });
});

describe('table of contents', () => {
  it('writes the marker block with the given list', () => {
    expect(doc('# A\n|', insertToc('- [A](#a)'))).toBe(`# A\n\n${TOC_OPEN}\n\n- [A](#a)\n\n${TOC_CLOSE}\n`);
  });
  it('replaces the block that is there instead of adding a second', () => {
    const out = doc(`${TOC_OPEN}\n\nold\n\n${TOC_CLOSE}\n\n# A|`, insertToc('- [A](#a)'));
    expect(out.match(/<!-- toc -->/g)).toHaveLength(1);
    expect(out).toContain('- [A](#a)');
    expect(out).not.toContain('old');
  });
});

describe('superscript and subscript', () => {
  it('toggle ^ and ~ around the word', () => {
    expect(run('H|2O', toggleInline('~'))).toBe('~H|2O~');
    expect(run('x|2', toggleInline('^'))).toBe('^x|2^');
    expect(run('^x|2^', toggleInline('^'))).toBe('x|2');
  });
  it('does not mistake strikethrough for a subscript', () => {
    expect(show(exec(make('~~«gone»~~'), toggleInline('~')).state)).toBe('~~~«gone»~~~');
    // Selecting the whole struck text is no subscript either; it gets wrapped, not unwrapped.
    expect(show(exec(make('«~~gone~~»'), toggleInline('~')).state)).toBe('~«~~gone~~»~');
  });
});
