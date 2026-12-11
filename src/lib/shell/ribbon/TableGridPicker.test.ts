import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ readText: async () => '', writeText: async () => {} }));

import { registerAllBuiltins } from '../../commands/builtin';
import { setActiveEditor } from '../../editor/active';
import { createEditor, type EditorHandle } from '../../editor/createEditor';
import TableGridPicker from './TableGridPicker.svelte';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let host: HTMLElement;
let ed: EditorHandle;
let off: () => void;
beforeEach(() => {
  mockIPC(() => null);
  off = registerAllBuiltins();
  host = document.createElement('div');
  document.body.append(host);
  ed = createEditor(host, '', { docId: 'd' });
  setActiveEditor(ed);
});
afterEach(() => {
  cleanup();
  setActiveEditor(null);
  ed.destroy();
  host.remove();
  off();
  clearMocks();
});
const settle = () => new Promise((r) => setTimeout(r, 0));
const cell = (row: number, col: number) => document.querySelector<HTMLElement>(`[data-row="${row}"][data-col="${col}"]`)!;

describe('table grid picker', () => {
  it('is a grid of 8 columns by 10 rows', () => {
    render(TableGridPicker, { onclose: () => {} });
    expect(document.querySelectorAll('[role="gridcell"]')).toHaveLength(80);
    expect(cell(10, 8)).toBeTruthy();
    expect(document.querySelector('[data-row="11"]')).toBeNull();
  });

  it('a click on column 3, row 4 inserts a 3 × 4 table: a header and three body rows', async () => {
    const onclose = vi.fn();
    render(TableGridPicker, { onclose });
    await fireEvent.click(cell(4, 3));
    await settle();
    const lines = ed.getText().split('\n');
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe('| Column 1 | Column 2 | Column 3 |');
    expect(lines[1]).toMatch(/^\| -+ \| -+ \| -+ \|$/);
    expect(onclose).toHaveBeenCalled();
  });

  it('shows the size under the pointer as a live label', async () => {
    render(TableGridPicker, { onclose: () => {} });
    await fireEvent.mouseOver(cell(4, 3));
    expect(screen.getByRole('status').textContent).toBe('3 × 4');
    await fireEvent.mouseOver(cell(10, 8));
    expect(screen.getByRole('status').textContent).toBe('8 × 10');
  });

  it('works from the keyboard: arrows extend and shrink, Enter inserts', async () => {
    render(TableGridPicker, { onclose: () => {} });
    const grid = screen.getByRole('grid');
    expect(screen.getByRole('status').textContent).toBe('3 × 3');
    await fireEvent.keyDown(grid, { key: 'ArrowDown' });
    expect(screen.getByRole('status').textContent).toBe('3 × 4');
    await fireEvent.keyDown(grid, { key: 'ArrowRight' });
    await fireEvent.keyDown(grid, { key: 'ArrowLeft' });
    await fireEvent.keyDown(grid, { key: 'ArrowLeft' });
    expect(screen.getByRole('status').textContent).toBe('2 × 4');
    await fireEvent.keyDown(grid, { key: 'Enter' });
    await settle();
    expect(ed.getText().split('\n')).toHaveLength(5);
    expect(ed.getText().split('\n')[0]).toBe('| Column 1 | Column 2 |');
  });

  it('stays inside the grid and never goes below 1 × 1', async () => {
    render(TableGridPicker, { onclose: () => {} });
    const grid = screen.getByRole('grid');
    for (let i = 0; i < 12; i++) await fireEvent.keyDown(grid, { key: 'ArrowDown' });
    for (let i = 0; i < 12; i++) await fireEvent.keyDown(grid, { key: 'ArrowRight' });
    expect(screen.getByRole('status').textContent).toBe('8 × 10');
    for (let i = 0; i < 20; i++) await fireEvent.keyDown(grid, { key: 'ArrowUp' });
    for (let i = 0; i < 20; i++) await fireEvent.keyDown(grid, { key: 'ArrowLeft' });
    expect(screen.getByRole('status').textContent).toBe('1 × 1');
  });

  it('offers the table from CSV or the clipboard', () => {
    render(TableGridPicker, { onclose: () => {} });
    expect(screen.getByRole('button', { name: /CSV/ })).toBeTruthy();
  });
});
