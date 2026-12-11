import { describe, expect, it } from 'vitest';
import { docStats, readingTime, WORDS_PER_MINUTE } from './stats';

describe('docStats', () => {
  it('counts words, characters and reading time at 230 words a minute', () => {
    expect(WORDS_PER_MINUTE).toBe(230);
    const s = docStats('# Title\n\nOne two three.\n');
    expect(s.words).toBe(4);
    // Line breaks are not characters.
    expect(s.characters).toBe('# Title'.length + 'One two three.'.length);
    expect(docStats('word '.repeat(460)).minutes).toBe(2);
  });

  it('leaves front matter out', () => {
    const text = '---\ntitle: A long title with many words\ntags: [a, b]\n---\nJust three words.\n';
    expect(docStats(text).words).toBe(3);
    expect(docStats('+++\ntitle = "x y z"\n+++\nOne.\n').words).toBe(1);
    // Only at the very start, and only when closed.
    expect(docStats('Intro\n---\nnot front matter\n---\n').words).toBe(4);
    expect(docStats('---\nnever closed\n').words).toBe(2);
  });

  it('does not count punctuation on its own, and counts non-Latin words', () => {
    expect(docStats('- - -\n* item\n').words).toBe(1);
    expect(docStats('naïve café — it’s 3.5').words).toBe(4);
    expect(docStats('').words).toBe(0);
  });

  it('counts characters as code points', () => {
    expect(docStats('a😀b').characters).toBe(3);
  });
});

describe('readingTime', () => {
  it('rounds to whole minutes and says so when it is brief', () => {
    expect(readingTime(0)).toEqual({ kind: 'none' });
    expect(readingTime(100)).toEqual({ kind: 'under' });
    expect(readingTime(230)).toEqual({ kind: 'minutes', minutes: 1 });
    expect(readingTime(1150)).toEqual({ kind: 'minutes', minutes: 5 });
    expect(readingTime(1200)).toEqual({ kind: 'minutes', minutes: 5 });
  });
});
