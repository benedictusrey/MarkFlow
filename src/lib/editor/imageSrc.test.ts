import { describe, expect, it } from 'vitest';
import { dirOf, resolveImageSrc } from './imageSrc';

const asFile = (p: string) => `file:${p}`;

describe('resolveImageSrc', () => {
  it('passes remote and data URLs through', () => {
    expect(resolveImageSrc('https://e.com/a.png', 'C:\\docs', asFile)).toBe('https://e.com/a.png');
    expect(resolveImageSrc('data:image/png;base64,AA', null, asFile)).toBe('data:image/png;base64,AA');
  });
  it('decodes the escapes the completions write (%23, %25, %3C, %3E) in a relative image path', () => {
    expect(resolveImageSrc('assets/a%23b.png', 'C:\\docs', asFile)).toBe('file:C:\\docs\\assets\\a#b.png');
    expect(resolveImageSrc('100%25.png', 'C:\\docs', asFile)).toBe('file:C:\\docs\\100%.png');
  });
  it('resolves relative paths against the document folder', () => {
    expect(resolveImageSrc('img/a.png', 'C:\\docs\\notes', asFile)).toBe('file:C:\\docs\\notes\\img\\a.png');
    expect(resolveImageSrc('./a%20b.png', 'C:\\docs', asFile)).toBe('file:C:\\docs\\a b.png');
    expect(resolveImageSrc('../a.png', 'C:\\docs\\notes', asFile)).toBe('file:C:\\docs\\a.png');
  });
  it('keeps absolute paths and strips file:///', () => {
    expect(resolveImageSrc('C:\\pics\\a.png', 'C:\\docs', asFile)).toBe('file:C:\\pics\\a.png');
    expect(resolveImageSrc('file:///C:/pics/a.png', null, asFile)).toBe('file:C:\\pics\\a.png');
  });
  it('gives up on relative paths in a document with no folder', () => {
    expect(resolveImageSrc('a.png', null, asFile)).toBe('');
  });
});

describe('dirOf', () => {
  it('returns the containing folder', () => {
    expect(dirOf('C:\\docs\\notes.md')).toBe('C:\\docs');
    expect(dirOf(null)).toBeNull();
  });
});
