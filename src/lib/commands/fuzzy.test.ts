import { describe, expect, it } from 'vitest';
import { rank, scoreText } from './fuzzy';

const titles = ['Save', 'Save as…', 'Save a copy…', 'Save all', 'Select all', 'Paste as plain text', 'Show paragraph marks', 'Open…', 'Open folder…'];
const top = (q: string, list = titles) => rank(q, list, (x) => x)[0]?.item;

describe('fuzzy scorer', () => {
  it('matches "sv as" to "Save as…" first', () => {
    expect(top('sv as')).toBe('Save as…');
    const order = rank('sv as', titles, (x) => x).map((r) => r.item);
    expect(order[0]).toBe('Save as…');
    expect(order).not.toContain('Select all');
  });

  it('prefers word starts and exact prefixes', () => {
    expect(top('op')).toBe('Open…');
    expect(top('open f')).toBe('Open folder…');
    expect(top('sel')).toBe('Select all');
    expect(top('pap')).toBe('Paste as plain text');
  });

  it('needs every character of every word, in order within a word', () => {
    expect(scoreText('zz', 'Save')).toBeNull();
    expect(scoreText('vs', 'Save')).toBeNull();
    expect(scoreText('sv', 'Save')).not.toBeNull();
  });

  it('returns the positions to highlight', () => {
    const m = scoreText('sv as', 'Save as…')!;
    expect(m.positions).toEqual([0, 2, 5, 6]);
  });

  it('keeps the original order for equal scores and ranks shorter titles first', () => {
    const r = rank('save', ['Save all', 'Save'], (x) => x).map((x) => x.item);
    expect(r).toEqual(['Save', 'Save all']);
    expect(rank('', ['b', 'a'], (x) => x).map((x) => x.item)).toEqual(['b', 'a']);
  });

  it('ranks a file name hit over a folder hit', () => {
    const r = rank('notes', ['notes/readme.md', 'docs/notes.md'], (x) => x, (x) => x.split('/').pop()!).map((x) => x.item);
    expect(r[0]).toBe('docs/notes.md');
  });
});
