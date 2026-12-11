import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({ readText: async () => '', writeText: async () => {} }));

import { registerAllBuiltins } from '../../commands/builtin';
import { execute } from '../../commands/registry';
import { setActiveEditor } from '../../editor/active';
import { createEditor, type EditorHandle } from '../../editor/createEditor';
import { ui } from '../../state/ui.svelte';
import PopupHost from '../PopupHost.svelte';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let host: HTMLElement;
let ed: EditorHandle;
let off: () => void;
beforeEach(() => {
  mockIPC((cmd) =>
    cmd === 'render_markdown'
      ? { html: '', headings: [{ level: 1, text: 'Intro', slug: 'intro', line: 1 }, { level: 2, text: 'Setup & go', slug: 'setup--go', line: 3 }], hasMath: false, hasMermaid: false, frontMatter: null }
      : null,
  );
  ui.popup = null;
  off = registerAllBuiltins();
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  cleanup();
  setActiveEditor(null);
  ed?.destroy();
  host.remove();
  off();
  ui.popup = null;
  clearMocks();
});
const mount = (doc: string, at = doc.length) => {
  ed = createEditor(host, doc, { docId: 'd' });
  ed.view.dispatch({ selection: { anchor: at } });
  setActiveEditor(ed);
};
const settle = () => new Promise((r) => setTimeout(r, 20));

describe('popovers', () => {
  it('Special character inserts the symbol that is clicked', async () => {
    mount('a ');
    render(PopupHost);
    await execute('insert.symbol');
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: /copyright/i }));
    await settle();
    expect(ed.getText()).toBe('a ©');
    expect(ui.popup).toBeNull();
  });

  it('Link to heading lists the document’s headings and inserts a link to the slug', async () => {
    mount('# Intro\n\n## Setup & go\n\nsee ');
    render(PopupHost);
    await execute('insert.linkToHeading');
    await settle();
    await fireEvent.click(await screen.findByRole('menuitem', { name: /Setup & go/ }));
    await settle();
    expect(ed.getText()).toBe('# Intro\n\n## Setup & go\n\nsee [Setup & go](#setup--go)');
  });

  it('Code block lists languages from the language data, filterable, and inserts the one chosen', async () => {
    mount('');
    render(PopupHost);
    await execute('insert.codeBlock');
    await settle();
    const box = screen.getByRole('searchbox');
    await fireEvent.input(box, { target: { value: 'pyth' } });
    await screen.findByRole('menuitem', { name: 'Python' });
    const options = screen.getAllByRole('menuitem');
    expect(options.map((o) => o.textContent)).toContain('Python');
    expect(options.length).toBeLessThan(6);
    await fireEvent.click(screen.getByRole('menuitem', { name: 'Python' }));
    await settle();
    expect(ed.getText()).toBe('```python\n\n```');
  });

  it('Emoji searches a list that is loaded when the picker opens', async () => {
    mount('');
    render(PopupHost);
    await execute('insert.emoji');
    await settle();
    await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'rocket' } });
    await settle();
    await fireEvent.click(await screen.findByRole('button', { name: /rocket/ }));
    await settle();
    expect(ed.getText()).toBe('🚀');
  });
});

describe('the emoji list', () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });
  it('is reached only through a dynamic import, so it is a chunk of its own', () => {
    const files = walk(join(__dirname, '..', '..')).filter((f) => /\.(ts|svelte)$/.test(f) && !/\.test\.ts$/.test(f) && !/emojiData\.ts$/.test(f));
    const statics = files.filter((f) => /(?:^|\n)\s*(?:import|export)\s[^;\n]*from\s+['"][^'"]*emojiData['"]/.test(readFileSync(f, 'utf8')));
    expect(statics).toEqual([]);
    expect(files.some((f) => /import\(\s*['"][^'"]*emojiData['"]\s*\)/.test(readFileSync(f, 'utf8')))).toBe(true);
  });
  it('finds emoji by shortcode and by keyword', async () => {
    const { searchEmoji } = await import('./emojiData');
    expect(searchEmoji('rocket')[0]?.char).toBe('🚀');
    expect(searchEmoji('happy').some((e) => e.char === '😀' || e.char === '😄')).toBe(true);
    expect(searchEmoji('zzzzzz')).toEqual([]);
  });
});
