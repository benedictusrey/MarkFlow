import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveColor } from './colors';

afterEach(() => vi.restoreAllMocks());

describe('resolveColor', () => {
  it('asks a probe element for the computed colour, so system colour keywords become rgb()', () => {
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => ({ color: (el as HTMLElement).style.color === 'var(--bg-editor)' ? 'rgb(1, 2, 3)' : '', getPropertyValue: () => '' }) as unknown as CSSStyleDeclaration);
    expect(resolveColor('--bg-editor')).toBe('rgb(1, 2, 3)');
  });
  it('leaves nothing behind in the page', () => {
    const before = document.body.childElementCount;
    resolveColor('--accent');
    expect(document.body.childElementCount).toBe(before);
  });
});
