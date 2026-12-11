import { undo } from '@codemirror/commands';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEditor, type EditorHandle } from './createEditor';
import { buildToc, findToc, refreshToc, tocChange, TOC_CLOSE, TOC_OPEN, type TocHeading } from './toc';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

const h = (level: number, text: string, slug: string, line = 1): TocHeading => ({ level, text, slug, line });

describe('buildToc', () => {
  it('nests a list of links to the slugs', () => {
    expect(buildToc([h(1, 'Intro', 'intro'), h(2, 'Setup', 'setup'), h(3, 'Deep', 'deep'), h(2, 'Use', 'use'), h(1, 'End', 'end')])).toBe(
      '- [Intro](#intro)\n  - [Setup](#setup)\n    - [Deep](#deep)\n  - [Use](#use)\n- [End](#end)',
    );
  });
  it('treats a skipped level as one step and starts from the shallowest heading', () => {
    expect(buildToc([h(2, 'A', 'a'), h(4, 'B', 'b'), h(2, 'C', 'c')])).toBe('- [A](#a)\n  - [B](#b)\n- [C](#c)');
  });
  it('escapes brackets in the text', () => {
    expect(buildToc([h(1, 'Use [x] now', 'use-x-now')])).toBe('- [Use \\[x\\] now](#use-x-now)');
  });
});

describe('findToc', () => {
  it('finds the marker block, or nothing', () => {
    const doc = `# T\n\n${TOC_OPEN}\n\nold\n\n${TOC_CLOSE}\n\ntext`;
    const found = findToc(doc)!;
    expect(doc.slice(found.from, found.to)).toBe(`${TOC_OPEN}\n\nold\n\n${TOC_CLOSE}`);
    expect(findToc('# T\n\ntext')).toBeNull();
    expect(findToc(`${TOC_OPEN}\nno end`)).toBeNull();
  });
});

describe('markers in code and spelling', () => {
  it('ignores markers inside fenced and indented code', () => {
    expect(findToc('```\n<!-- toc -->\n<!-- /toc -->\n```')).toBeNull();
    expect(findToc('~~~md\n<!-- toc -->\n~~~\n<!-- /toc -->')).toBeNull();
    expect(findToc('    <!-- toc -->\n    <!-- /toc -->')).toBeNull();
    expect(findToc('```\nx\n```\n<!-- toc -->\n<!-- /toc -->')).not.toBeNull();
  });
  it('keeps the writer’s spelling of the markers when it regenerates', () => {
    const text = '# A\n\n<!--TOC-->\nstale\n<!--/TOC-->';
    const change = tocChange(text, [{ level: 1, text: 'A', slug: 'a', line: 1 }])!;
    expect(change.insert).toBe('<!--TOC-->\n\n- [A](#a)\n\n<!--/TOC-->');
    expect(tocChange(text.slice(0, change.from) + change.insert + text.slice(change.to), [{ level: 1, text: 'A', slug: 'a', line: 1 }])).toBeNull();
  });
});

describe('refreshToc', () => {
  let host: HTMLElement;
  let ed: EditorHandle;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
  });
  afterEach(() => {
    ed.destroy();
    host.remove();
  });
  const headings = async () => [h(1, 'One', 'one'), h(2, 'Two', 'two')];

  it('rewrites a stale block as one undo step', async () => {
    const doc = `# One\n\n${TOC_OPEN}\n\n- [Old](#old)\n\n${TOC_CLOSE}\n\n## Two\n`;
    ed = createEditor(host, doc);
    expect(await refreshToc(ed.view, headings)).toBe(true);
    expect(ed.getText()).toBe(`# One\n\n${TOC_OPEN}\n\n- [One](#one)\n  - [Two](#two)\n\n${TOC_CLOSE}\n\n## Two\n`);
    undo(ed.view);
    expect(ed.getText()).toBe(doc);
  });

  it('changes nothing when the block is current, and never asks for headings without a marker', async () => {
    const current = `# One\n\n${TOC_OPEN}\n\n- [One](#one)\n  - [Two](#two)\n\n${TOC_CLOSE}\n\n## Two\n`;
    ed = createEditor(host, current);
    expect(await refreshToc(ed.view, headings)).toBe(false);
    expect(ed.getText()).toBe(current);
    ed.setText('# Plain\n');
    const spy = vi.fn(headings);
    expect(await refreshToc(ed.view, spy)).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    expect(ed.getText()).toBe('# Plain\n');
  });

  it('leaves the document alone when the text moved on while the headings were read', async () => {
    ed = createEditor(host, `${TOC_OPEN}\n\n${TOC_CLOSE}\n`);
    const slow = async () => {
      ed.view.dispatch({ changes: { from: 0, insert: 'x' } });
      return [h(1, 'One', 'one')];
    };
    expect(await refreshToc(ed.view, slow)).toBe(false);
    expect(ed.getText()).toBe(`x${TOC_OPEN}\n\n${TOC_CLOSE}\n`);
  });
});
