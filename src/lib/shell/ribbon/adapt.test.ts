import { describe, expect, it } from 'vitest';
import { assignKeyTips, fitLevels, type GroupFit } from './adapt';

const w = (full: number, compact: number, flyout: number) => ({ full, compact, flyout });
const group = (priority: number): GroupFit => ({ priority, widths: w(260, 220, 48) });

describe('fitLevels', () => {
  const groups = [group(4), group(3), group(2), group(1)];

  it('keeps every group expanded when they all fit', () => {
    expect(fitLevels(groups, 1400)).toEqual(['full', 'full', 'full', 'full']);
  });

  it('drops labels first, lowest priority first, before any group folds', () => {
    // 4 x 260 = 1040; one compact group frees 40 px.
    expect(fitLevels(groups, 1000)).toEqual(['full', 'full', 'full', 'compact']);
    expect(fitLevels(groups, 960)).toEqual(['full', 'full', 'compact', 'compact']);
    expect(fitLevels(groups, 920)).toEqual(['full', 'compact', 'compact', 'compact']);
    expect(fitLevels(groups, 880)).toEqual(['compact', 'compact', 'compact', 'compact']);
  });

  it('then folds the lowest-priority groups into flyout buttons', () => {
    expect(fitLevels(groups, 800)).toEqual(['compact', 'compact', 'compact', 'flyout']);
    expect(fitLevels(groups, 560)).toEqual(['compact', 'compact', 'flyout', 'flyout']);
  });

  it('counts the gap between groups', () => {
    expect(fitLevels(groups, 1040, 8)).not.toEqual(['full', 'full', 'full', 'full']);
    expect(fitLevels(groups, 1064, 8)).toEqual(['full', 'full', 'full', 'full']);
  });

  it('folds the group to the right first when priorities tie', () => {
    expect(fitLevels([group(1), group(1), group(1)], 740)).toEqual(['full', 'full', 'compact']);
  });

  it('never gives up: a width of nothing folds everything', () => {
    expect(fitLevels(groups, 0)).toEqual(['flyout', 'flyout', 'flyout', 'flyout']);
  });
});

describe('assignKeyTips', () => {
  it('honours the tips a definition asks for', () => {
    const tips = assignKeyTips([
      { id: 'a', label: 'Bold', keyTip: 'B' },
      { id: 'b', label: 'Italic', keyTip: 'I' },
    ]);
    expect(tips.get('a')).toBe('B');
    expect(tips.get('b')).toBe('I');
  });

  it('gives the rest the first free letter of their label, in order', () => {
    const tips = assignKeyTips([
      { id: 'a', label: 'Bold', keyTip: 'B' },
      { id: 'b', label: 'Bullets' },
      { id: 'c', label: 'Blockquote' },
    ]);
    expect(tips.get('b')).toBe('U');
    expect(tips.get('c')).toBe('L');
  });

  it('is deterministic and prefix-free: no tip is the start of another', () => {
    const entries = Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, label: 'Item' }));
    const first = assignKeyTips(entries);
    const again = assignKeyTips(entries);
    expect([...first]).toEqual([...again]);
    const list = [...first.values()];
    expect(new Set(list).size).toBe(list.length);
    for (const a of list) for (const b of list) if (a !== b) expect(b.startsWith(a)).toBe(false);
    expect(list.every((tip) => /^[A-Z0-9]{1,2}$/.test(tip))).toBe(true);
  });

  it('lets a later explicit tip win over an earlier automatic one', () => {
    const tips = assignKeyTips([
      { id: 'a', label: 'Italic' },
      { id: 'b', label: 'Other', keyTip: 'I' },
    ]);
    expect(tips.get('b')).toBe('I');
    expect(tips.get('a')).not.toBe('I');
  });
});
