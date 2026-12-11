import { describe, expect, it } from 'vitest';
import { lineAtOffset, nearestBlock, offsetOfLine, parseSourcepos, type Block } from './scrollSync';

// A heading (line 1), a paragraph (3-6), a list (8-12) with two items, a code block (14-23).
const blocks: Block[] = [
  { start: 1, end: 1, top: 0, bottom: 60 },
  { start: 3, end: 6, top: 80, bottom: 240 },
  { start: 8, end: 12, top: 260, bottom: 460 },
  { start: 8, end: 9, top: 260, bottom: 340 },
  { start: 10, end: 12, top: 340, bottom: 460 },
  { start: 14, end: 23, top: 480, bottom: 880 },
];

describe('parseSourcepos', () => {
  it('reads the first and last line of a comrak position', () => {
    expect(parseSourcepos('3:1-5:10')).toEqual({ start: 3, end: 5 });
    expect(parseSourcepos('12:3-12:40')).toEqual({ start: 12, end: 12 });
  });
  it('rejects anything else', () => {
    expect(parseSourcepos('')).toBeNull();
    expect(parseSourcepos(null)).toBeNull();
    expect(parseSourcepos('x:1-2:3')).toBeNull();
    expect(parseSourcepos('5:1-3:2')).toBeNull();
  });
});

describe('nearestBlock', () => {
  it('finds the deepest block that holds the line', () => {
    expect(nearestBlock(blocks, 9)).toBe(blocks[3]);
    expect(nearestBlock(blocks, 11)).toBe(blocks[4]);
    expect(nearestBlock(blocks, 4)).toBe(blocks[1]);
  });
  it('falls back to the block before a line that sits in a gap', () => {
    expect(nearestBlock(blocks, 2)).toBe(blocks[0]);
    expect(nearestBlock(blocks, 13)).toBe(blocks[4]);
  });
  it('falls back to the first block before the first line and to the last after the end', () => {
    expect(nearestBlock(blocks, 0)).toBe(blocks[0]);
    expect(nearestBlock(blocks, 99)).toBe(blocks[5]);
  });
  it('returns null for no blocks', () => {
    expect(nearestBlock([], 3)).toBeNull();
  });
});

describe('lineAtOffset', () => {
  it('is the start line at the top of a block', () => {
    expect(lineAtOffset(blocks, 80)).toBe(3);
    expect(lineAtOffset(blocks, 480)).toBe(14);
  });
  it('interpolates inside a block, by line', () => {
    expect(lineAtOffset(blocks, 80 + 40)).toBeCloseTo(4, 5);
    expect(lineAtOffset(blocks, 480 + 200)).toBeCloseTo(19, 5);
  });
  it('uses the nested block that is nearest the offset', () => {
    expect(Math.floor(lineAtOffset(blocks, 350))).toBe(10);
  });
  it('spreads the lines no block shows over the gap between two blocks', () => {
    // Gap 60..80 holds lines 2 (between the heading and the paragraph).
    expect(lineAtOffset(blocks, 60.5)).toBeGreaterThanOrEqual(2);
    expect(lineAtOffset(blocks, 70)).toBeLessThan(3);
    // Gap 240..260 holds line 7.
    expect(lineAtOffset(blocks, 250)).toBeGreaterThanOrEqual(7);
    expect(lineAtOffset(blocks, 250)).toBeLessThan(8);
  });
  it('is 1 above the first block and the end of the last below it', () => {
    expect(lineAtOffset(blocks, -30)).toBe(1);
    expect(lineAtOffset(blocks, 5000)).toBeLessThanOrEqual(24);
    expect(lineAtOffset([], 10)).toBe(1);
  });
});

describe('offsetOfLine', () => {
  it('is the top of a block for its first line', () => {
    expect(offsetOfLine(blocks, 3)).toBe(80);
    expect(offsetOfLine(blocks, 14)).toBe(480);
  });
  it('interpolates inside a block', () => {
    expect(offsetOfLine(blocks, 19)).toBeCloseTo(680, 5);
  });
  it('places a line in a gap at the end of the block before it', () => {
    expect(offsetOfLine(blocks, 7)).toBe(80 + 160);
  });
  it('round-trips with lineAtOffset', () => {
    for (const line of [1, 3, 5, 8, 10, 12, 14, 20]) {
      expect(Math.floor(lineAtOffset(blocks, offsetOfLine(blocks, line)))).toBe(line);
    }
  });
  it('is 0 without blocks', () => {
    expect(offsetOfLine([], 5)).toBe(0);
  });
});
