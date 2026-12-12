import { describe, expect, it } from 'vitest';
import { make } from '../editor/editorTestUtil';
import { BEFORE_CHARS, DOC_CAP, continueTarget, docTarget, headingPathAt, paragraphAt, rewriteTarget, sendPreview } from './payload';

describe('what an action works on', () => {
  it('a rewrite takes the selection, with the headings above it', () => {
    const s = make('# Guide\n\n## Setup\n\nFirst «chosen words» here.\n\n## Other\n\nlater');
    const t = rewriteTarget(s)!;
    expect(t.text).toBe('chosen words');
    expect(t.headingPath).toEqual(['Guide', 'Setup']);
    expect(s.doc.sliceString(t.from, t.to)).toBe('chosen words');
  });

  it('without a selection it takes the paragraph at the caret, and only that one', () => {
    const s = make('# A\n\nfirst para\n\nsecond line one\nsecond line| two\n\nthird');
    const t = rewriteTarget(s)!;
    expect(t.text).toBe('second line one\nsecond line two');
    expect(s.doc.sliceString(t.from, t.to)).toBe(t.text);
    expect(t.headingPath).toEqual(['A']);
  });

  it('has nothing to work on at an empty line', () => {
    expect(rewriteTarget(make('one\n|\ntwo'))).toBeNull();
    expect(rewriteTarget(make('|'))).toBeNull();
  });

  it('knows the heading path by level: a sibling replaces the one before it', () => {
    const s = make('# A\n## B\n### C\ntext\n## D\ntarget|');
    expect(headingPathAt(s, s.doc.length)).toEqual(['A', 'D']);
    expect(headingPathAt(s, s.doc.line(4).from)).toEqual(['A', 'B', 'C']);
  });

  it('finds a paragraph from any of its lines', () => {
    const s = make('a\nb\n\nc');
    expect(paragraphAt(s.doc, 1)).toEqual({ from: 0, to: 3 });
    expect(paragraphAt(s.doc, 4)).toBeNull();
    expect(paragraphAt(s.doc, 5)).toEqual({ from: 5, to: 6 });
  });

  it('continue sends the paragraph and the 1,500 characters before it', () => {
    const early = 'x'.repeat(3000);
    const s = make(`${early}\n\nThe paragraph so far.|`);
    const c = continueTarget(s)!;
    expect(c.text).toBe('The paragraph so far.');
    expect(c.before.endsWith('\n\nThe paragraph so far.')).toBe(true);
    expect(c.before.length).toBe(BEFORE_CHARS + 'The paragraph so far.'.length);
    expect(c.at).toBe(s.doc.length);
  });

  it('continue at a blank line sends what precedes it', () => {
    const c = continueTarget(make('Some text.\n\n|'))!;
    expect(c.text).toBe('');
    expect(c.before).toBe('Some text.\n\n');
  });

  it('summarise, outline and titles take the selection, else the whole document', () => {
    const s = make('# T\n\nbody «picked» text');
    expect(docTarget(s)).toMatchObject({ text: 'picked', capped: false });
    const all = docTarget(make('# T\n\nbody|'))!;
    expect(all.text).toBe('# T\n\nbody');
    expect(all.capped).toBe(false);
  });

  it('is capped at 24,000 characters: beyond that it asks for a selection', () => {
    const text = 'w '.repeat(DOC_CAP / 2);
    expect(docTarget(make(text + '|'))!.capped).toBe(false);
    expect(docTarget(make(text + ' z|'))!.capped).toBe(true);
    // A selection is never capped by the document's length, only by its own.
    const sel = make('«' + 'a'.repeat(100) + '»' + 'b'.repeat(DOC_CAP));
    expect(docTarget(sel)!.capped).toBe(false);
  });
});

describe('the exact text shown before the first send', () => {
  it('is what the model is given: the section line and the text', () => {
    expect(sendPreview('improve', { text: 'Hello there', headingPath: ['A', 'B'], before: '', language: '', question: '' })).toBe('Section: A > B\n\nHello there');
    expect(sendPreview('improve', { text: 'Hello', headingPath: [], before: '', language: '', question: '' })).toBe('Hello');
  });
  it('continue and ghost text send the lead-in, ask sends the question and the text', () => {
    expect(sendPreview('continue', { text: 'p', headingPath: [], before: 'before p', language: '', question: '' })).toBe('before p');
    expect(sendPreview('ask', { text: 'doc', headingPath: [], before: '', language: '', question: ' Why? ' })).toBe('Why?\n\ndoc');
  });
});
