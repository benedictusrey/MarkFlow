import { describe, expect, it } from 'vitest';
import { MAX_DIFF_WORDS, wordDiff } from './diff';

const join = (parts: Array<{ kind: string; text: string }>, kinds: string[]) => parts.filter((p) => kinds.includes(p.kind)).map((p) => p.text).join('');

describe('word diff', () => {
  it('marks nothing when the texts are the same', () => {
    const d = wordDiff('The same text.', 'The same text.');
    expect(d.plain).toBe(false);
    expect(d.parts.every((p) => p.kind === 'same')).toBe(true);
    expect(join(d.parts, ['same'])).toBe('The same text.');
  });

  it('marks a replaced word as one deletion and one insertion, and keeps the rest', () => {
    const { parts } = wordDiff('The quick brown fox', 'The quick red fox');
    expect(parts.filter((p) => p.kind === 'del').map((p) => p.text.trim())).toEqual(['brown']);
    expect(parts.filter((p) => p.kind === 'add').map((p) => p.text.trim())).toEqual(['red']);
    expect(join(parts, ['same', 'add'])).toBe('The quick red fox');
    expect(join(parts, ['same', 'del'])).toBe('The quick brown fox');
  });

  it('reads back as both sides: same plus add is the new text, same plus del the old', () => {
    const a = 'Fix  this teh sentence, please.\nAnd another line here.';
    const b = 'Fix this the sentence please.\nAnd one more line here too.';
    const { parts } = wordDiff(a, b);
    expect(join(parts, ['same', 'add']).replace(/\s+/g, ' ').trim()).toBe(b.replace(/\s+/g, ' ').trim());
    expect(join(parts, ['same', 'del']).replace(/\s+/g, ' ').trim()).toBe(a.replace(/\s+/g, ' ').trim());
  });

  it('shows pure insertions and pure deletions', () => {
    expect(wordDiff('a b', 'a b c d').parts.filter((p) => p.kind === 'del')).toHaveLength(0);
    expect(wordDiff('a b c d', 'a d').parts.filter((p) => p.kind === 'add')).toHaveLength(0);
    expect(wordDiff('', 'new text').parts).toEqual([{ kind: 'add', text: 'new text' }]);
    expect(wordDiff('old', '').parts).toEqual([{ kind: 'del', text: 'old' }]);
  });

  it('merges neighbours of the same kind', () => {
    const { parts } = wordDiff('one two three', 'one TWO THREE');
    expect(parts.map((p) => p.kind)).toEqual(['same', 'del', 'add']);
  });

  it('with a partial new text (streaming) treats the rest of the old text as removed so far', () => {
    const { parts } = wordDiff('one two three four', 'one two');
    expect(join(parts, ['same'])).toBe('one two');
    expect(parts.at(-1)!.kind).toBe('del');
  });

  it('beyond 2,000 words gives plain new text instead of a diff', () => {
    const big = Array.from({ length: MAX_DIFF_WORDS + 1 }, (_, i) => `w${i}`).join(' ');
    const d = wordDiff(big, big + ' more');
    expect(d.plain).toBe(true);
    expect(d.parts).toEqual([{ kind: 'same', text: big + ' more' }]);
    const edge = Array.from({ length: MAX_DIFF_WORDS }, (_, i) => `w${i}`).join(' ');
    expect(wordDiff(edge, edge).plain).toBe(false);
  });

  it('is quick at the limit', () => {
    const a = Array.from({ length: MAX_DIFF_WORDS }, (_, i) => `a${i % 300}`).join(' ');
    const b = Array.from({ length: MAX_DIFF_WORDS }, (_, i) => `a${(i * 7) % 300}`).join(' ');
    const t0 = performance.now();
    wordDiff(a, b);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
