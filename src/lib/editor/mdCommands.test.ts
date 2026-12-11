import { describe, expect, it } from 'vitest';
import { exec, make, run, show } from './editorTestUtil';
import {
  clearFormatting,
  continueMarkup,
  indentList,
  insertCodeBlock,
  insertHorizontalRule,
  insertLink,
  outdentList,
  renumberOnDelete,
  setHeading,
  toggleBlockquote,
  toggleInline,
  toggleList,
} from './mdCommands';

const MARKS = ['**', '*', '~~', '`', '=='] as const;

describe('toggleInline', () => {
  it('wraps the word around an empty selection and keeps the caret in it', () => {
    expect(run('he|llo world', toggleInline('**'))).toBe('**he|llo** world');
  });

  it('inserts a pair with the caret between when not in a word', () => {
    expect(run('a |', toggleInline('**'))).toBe('a **|**');
    expect(run('|', toggleInline('`'))).toBe('`|`');
  });

  it('removes an empty pair again', () => {
    expect(run('a **|**', toggleInline('**'))).toBe('a |');
  });

  it('wraps a selection and selects the inner text', () => {
    expect(run('say «hi» now', toggleInline('*'))).toBe('say *«hi»* now');
  });

  it('unwraps when the marks are just outside or just inside the selection', () => {
    expect(run('**«hi»**', toggleInline('**'))).toBe('«hi»');
    expect(run('«**hi**»', toggleInline('**'))).toBe('«hi»');
    expect(run('**h|i**', toggleInline('**'))).toBe('h|i');
  });

  it('tells italic from bold', () => {
    expect(run('**«x»**', toggleInline('*'))).toBe('***«x»***');
    expect(run('***«x»***', toggleInline('*'))).toBe('**«x»**');
    expect(run('***«x»***', toggleInline('**'))).toBe('*«x»*');
  });

  it('wraps once over a selection that already holds the same mark', () => {
    expect(run('«a **b** c»', toggleInline('**'))).toBe('**«a b c»**');
    expect(run('«a *b* c»', toggleInline('*'))).toBe('*«a b c»*');
    expect(run('«a ~~b~~ c»', toggleInline('~~'))).toBe('~~«a b c»~~');
  });

  it('leaves surrounding spaces outside the marks', () => {
    expect(run('«hi »there', toggleInline('**'))).toBe('**«hi»** there');
  });

  it('is one undoable transaction', () => {
    expect(exec(make('he|llo'), toggleInline('**')).transactions).toBe(1);
  });

  it.each(MARKS)('toggling %s twice restores the text exactly', (mark) => {
    for (const spec of ['say «hi there» now', 'he|llo', 'a |', '«»', 'x\n«two lines\nhere»\ny']) {
      const once = exec(make(spec), toggleInline(mark)).state;
      const twice = exec(once, toggleInline(mark)).state;
      expect(twice.doc.toString(), `${mark} on ${JSON.stringify(spec)}`).toBe(make(spec).doc.toString());
    }
  });
});

describe('clearFormatting', () => {
  it('strips inline marks from the selection', () => {
    expect(run('«**a** and *b* and ~~c~~ and ==d== and `e`»', clearFormatting)).toBe('«a and b and c and d and e»');
  });
  it('strips marks just outside the selection and works on the word at the caret', () => {
    expect(run('**«a»**', clearFormatting)).toBe('«a»');
    expect(run('**b|c**', clearFormatting)).toBe('b|c');
  });
  it('keeps underscores inside words', () => {
    expect(run('«snake_case_name»', clearFormatting)).toBe('«snake_case_name»');
  });
});

describe('setHeading', () => {
  it('sets levels 1 to 6 and removes with 0', () => {
    for (let level = 1; level <= 6; level++) {
      expect(run('ti|tle', setHeading(level as 1))).toBe(`${'#'.repeat(level)} ti|tle`);
    }
    expect(run('## ti|tle', setHeading(0))).toBe('ti|tle');
  });
  it('replaces an existing prefix on every selected line', () => {
    expect(exec(make('«# a\n### b\nc»'), setHeading(2)).state.doc.toString()).toBe('## a\n## b\n## c');
    expect(exec(make('«# a\n### b\nc»'), setHeading(0)).state.doc.toString()).toBe('a\nb\nc');
  });
  it('skips blank lines in a multi-line selection', () => {
    expect(exec(make('«a\n\nb»'), setHeading(1)).state.doc.toString()).toBe('# a\n\n# b');
  });
  it('turns setext headings into ATX', () => {
    expect(exec(make('Ti|tle\n=====\n\nbody'), setHeading(2)).state.doc.toString()).toBe('## Title\n\nbody');
    expect(exec(make('Ti|tle\n-----\n\nbody'), setHeading(0)).state.doc.toString()).toBe('Title\n\nbody');
  });
  it('is one transaction', () => {
    expect(exec(make('«a\nb\nc»'), setHeading(3)).transactions).toBe(1);
  });
});

describe('toggleList', () => {
  const doc = (spec: string, cmd: ReturnType<typeof toggleList>) => exec(make(spec), cmd).state.doc.toString();
  it('makes every selected line a list item', () => {
    expect(doc('«a\nb\nc»', toggleList('bullet'))).toBe('- a\n- b\n- c');
    expect(doc('«a\nb\nc»', toggleList('ordered'))).toBe('1. a\n2. b\n3. c');
    expect(doc('«a\nb»', toggleList('task'))).toBe('- [ ] a\n- [ ] b');
  });
  it('toggling the same kind removes the markers', () => {
    expect(doc('«- a\n- b»', toggleList('bullet'))).toBe('a\nb');
    expect(doc('«1. a\n2. b»', toggleList('ordered'))).toBe('a\nb');
    expect(doc('«- [ ] a\n- [x] b»', toggleList('task'))).toBe('a\nb');
  });
  it('switching kind converts the markers', () => {
    expect(doc('«- a\n- b»', toggleList('ordered'))).toBe('1. a\n2. b');
    expect(doc('«1. a\n2. b»', toggleList('bullet'))).toBe('- a\n- b');
    expect(doc('«- a\n- b»', toggleList('task'))).toBe('- [ ] a\n- [ ] b');
    expect(doc('«- [x] a\n- [ ] b»', toggleList('bullet'))).toBe('- a\n- b');
  });
  it('numbers from the first existing number and keeps indentation', () => {
    expect(doc('«3. a\n- b\n- c»', toggleList('ordered'))).toBe('3. a\n4. b\n5. c');
    expect(doc('«  a\n  b»', toggleList('bullet'))).toBe('  - a\n  - b');
  });
  it('works on a caret in a single line and skips blank lines', () => {
    expect(doc('a|b', toggleList('bullet'))).toBe('- ab');
    expect(doc('«a\n\nb»', toggleList('ordered'))).toBe('1. a\n\n2. b');
  });
});

describe('indent and outdent in lists', () => {
  it('nests an item under the previous one', () => {
    expect(exec(make('- a\n- b|'), indentList).state.doc.toString()).toBe('- a\n  - b');
    expect(exec(make('1. a\n2. b|'), indentList).state.doc.toString()).toBe('1. a\n   2. b');
  });
  it('lifts a nested item', () => {
    expect(exec(make('- a\n  - b|'), outdentList).state.doc.toString()).toBe('- a\n- b');
  });
  it('declines outside lists', () => {
    expect(exec(make('plain|'), indentList).ok).toBe(false);
    expect(exec(make('- a|'), outdentList).ok).toBe(false);
  });
});

describe('toggleBlockquote', () => {
  it('adds and removes quote marks on the selected lines', () => {
    expect(exec(make('«a\nb»'), toggleBlockquote).state.doc.toString()).toBe('> a\n> b');
    expect(exec(make('«> a\n> b»'), toggleBlockquote).state.doc.toString()).toBe('a\nb');
  });
});

describe('insertLink', () => {
  it('links a selection and puts the caret in the URL', () => {
    expect(run('see «docs» here', insertLink)).toBe('see [docs](|) here');
  });
  it('links the word at an empty selection', () => {
    expect(run('see do|cs here', insertLink)).toBe('see [docs](|) here');
  });
  it('uses a selected URL as the target and puts the caret in the text', () => {
    expect(run('«https://a.example»', insertLink)).toBe('[|](https://a.example)');
  });
  it('inserts a placeholder away from words', () => {
    expect(run('a |', insertLink)).toBe('a [|](url)');
  });
});

describe('blocks', () => {
  it('inserts a fenced code block with the caret inside', () => {
    expect(run('|', insertCodeBlock('ts'))).toBe('```ts\n|\n```');
  });
  it('fences the selected lines', () => {
    expect(exec(make('«a\nb»'), insertCodeBlock()).state.doc.toString()).toBe('```\na\nb\n```');
  });
  it('uses a longer fence around text that holds one', () => {
    expect(exec(make('«```\nx\n```»'), insertCodeBlock()).state.doc.toString()).toBe('````\n```\nx\n```\n````');
  });
  it('inserts a rule that cannot turn the line above into a heading', () => {
    expect(exec(make('text|\nnext'), insertHorizontalRule).state.doc.toString()).toBe('text\n\n---\n\nnext');
    expect(exec(make('text|'), insertHorizontalRule).state.doc.toString()).toBe('text\n\n---\n');
  });
});

describe('Enter in lists', () => {
  it('continues a list', () => {
    expect(run('- a|', continueMarkup)).toBe('- a\n- |');
    expect(run('1. a\n2. b|', continueMarkup)).toBe('1. a\n2. b\n3. |');
    expect(run('- [ ] a|', continueMarkup)).toBe('- [ ] a\n- [ ] |');
  });
  it('ends the list on an empty item', () => {
    expect(run('- a\n- |', continueMarkup)).toBe('- a\n|');
  });
  it('renumbers the items after an inserted one', () => {
    expect(run('1. a|\n2. b\n3. c', continueMarkup)).toBe('1. a\n2. |\n3. b\n4. c');
  });
});

describe('renumberOnDelete', () => {
  const del = (spec: string, from: number, to: number) => {
    const s = make(spec, [renumberOnDelete]);
    return s.update({ changes: { from, to }, userEvent: 'delete.line' }).state.doc.toString();
  };
  it('renumbers an ordered list after a line is deleted', () => {
    expect(del('1. a\n2. b\n3. c', 5, 10)).toBe('1. a\n2. c');
    expect(del('1. a\n2. b\n3. c', 0, 5)).toBe('1. b\n2. c');
  });
  it('only touches the list around the change', () => {
    expect(del('1. a\n2. b\n3. c\n\ntext\n\n1. x\n2. y', 5, 10)).toBe('1. a\n2. c\n\ntext\n\n1. x\n2. y');
  });
  it('leaves lists alone whose numbers were not sequential', () => {
    expect(del('1. a\n1. b\n1. c', 5, 10)).toBe('1. a\n1. c');
    expect(del('1. a\n3. b\n7. c', 5, 10)).toBe('1. a\n7. c');
  });
  it('keeps a start number and nested lists', () => {
    expect(del('5. a\n6. b\n7. c', 5, 10)).toBe('5. a\n6. c');
    expect(del('1. a\n   1. x\n   2. y\n2. b', 5, 13)).toBe('1. a\n   1. y\n2. b');
  });
  it('does not renumber on undo or when the line count is unchanged', () => {
    const s = make('1. a\n2. b\n3. c', [renumberOnDelete]);
    expect(s.update({ changes: { from: 0, to: 1, insert: '4' } }).state.doc.toString()).toBe('4. a\n2. b\n3. c');
    expect(s.update({ changes: { from: 5, to: 10 }, userEvent: 'undo' }).state.doc.toString()).toBe('1. a\n3. c');
  });
});

describe('show helper', () => {
  it('round-trips markers', () => {
    expect(show(make('a«b»c'))).toBe('a«b»c');
  });
});
