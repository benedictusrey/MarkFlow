import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveColor, resolveColors } from './colors';

afterEach(() => vi.restoreAllMocks());

const stub = (map: Record<string, string>) =>
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => ({ color: map[(el as HTMLElement).style.color] ?? '', getPropertyValue: () => '' }) as unknown as CSSStyleDeclaration);

describe('resolveColor', () => {
  it('asks a probe element for the computed colour, so system colour keywords become rgb()', () => {
    stub({ 'var(--bg-editor)': 'rgb(1, 2, 3)' });
    expect(resolveColor('--bg-editor')).toBe('rgb(1, 2, 3)');
  });
  it('leaves nothing behind in the page', () => {
    const before = document.body.childElementCount;
    resolveColor('--accent');
    expect(document.body.childElementCount).toBe(before);
  });
});

describe('resolveColors', () => {
  it('reads every name with one probe, put in the page once and removed again', () => {
    const spy = vi.spyOn(document, 'createElement');
    stub({ 'var(--a)': 'rgb(1, 1, 1)', 'var(--b)': 'rgb(2, 2, 2)', 'var(--c)': 'rgb(3, 3, 3)' });
    const before = document.body.childElementCount;
    expect(resolveColors(['--a', '--b', '--c'])).toEqual({ '--a': 'rgb(1, 1, 1)', '--b': 'rgb(2, 2, 2)', '--c': 'rgb(3, 3, 3)' });
    expect(spy.mock.calls.filter(([tag]) => tag === 'span')).toHaveLength(1);
    expect(document.body.childElementCount).toBe(before);
  });
});
