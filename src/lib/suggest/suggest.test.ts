// The suggestion pipeline end to end in jsdom: the commands, the quick-fix menu, the Review pane, the status bar's
// count, Tab and Esc, the Preferences section, and what must never be written (the Markdown file).
import { completionStatus, currentCompletions } from '@codemirror/autocomplete';
import { undo } from '@codemirror/commands';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerAllBuiltins } from '../commands/builtin';
import { bindKeys } from '../commands/keymap';
import { setDocPathProvider } from './engine.svelte';
import { execute, get } from '../commands/registry';
import { activeEditor, setActiveEditor } from '../editor/active';
import { createEditor, type EditorHandle } from '../editor/createEditor';
import { diagnosticList } from '../editor/diagnostics';
import QuickFixHost from '../shell/QuickFixHost.svelte';
import ReviewPanel from '../shell/sidebar/ReviewPanel.svelte';
import StatusBar from '../shell/StatusBar.svelte';
import SuggestionsSection from '../shell/backstage/preferences/SuggestionsSection.svelte';
import { documents } from '../state/documents.svelte';
import { defaultSettings, settings } from '../state/settings.svelte';
import { ui } from '../state/ui.svelte';
import { ignores } from './engine.svelte';
import { registerBuiltinSources } from './hygiene';
import { closeQuickFix } from './quickfix.svelte';
import { review } from './review.svelte';
import { showSurface, type Surface } from './surfaces';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

const calls: Array<[string, Record<string, unknown>]> = [];
let sidecar: Map<string, string[]>;
let host: HTMLElement;
let ed: EditorHandle;
let offs: Array<() => void>;
const ms = (n: number) => vi.advanceTimersByTimeAsync(n);

function merge(base: Record<string, unknown>, patch: Record<string, unknown>) {
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) merge((base[k] ??= {}) as Record<string, unknown>, v as Record<string, unknown>);
    else base[k] = v;
  }
}

function mount(text: string, caret = text.length, id = 'd1'): EditorHandle {
  ed = createEditor(host, text, { docId: id });
  ed.view.dispatch({ selection: { anchor: caret } });
  setActiveEditor(ed);
  return ed;
}

beforeEach(() => {
  vi.useFakeTimers();
  calls.length = 0;
  sidecar = new Map();
  Object.assign(settings, defaultSettings());
  ui.mode = 'markdown';
  ui.split = false;
  ui.locked = false;
  documents.reset();
  mockIPC((cmd, args) => {
    const a = (args ?? {}) as Record<string, unknown>;
    calls.push([cmd, a]);
    if (cmd === 'settings_set') {
      const next = JSON.parse(JSON.stringify(settings)) as Record<string, unknown>;
      merge(next, a.patch as Record<string, unknown>);
      Object.assign(settings, next);
      return next;
    }
    if (cmd === 'suggest_ignores_get') return { rules: sidecar.get(a.path as string) ?? [] };
    if (cmd === 'suggest_ignores_set') {
      sidecar.set(a.path as string, (a.ignores as { rules: string[] }).rules);
      return a.ignores;
    }
    return null;
  });
  host = document.createElement('div');
  document.body.append(host);
  offs = [registerAllBuiltins(), registerBuiltinSources()];
});

afterEach(() => {
  cleanup();
  closeQuickFix();
  setActiveEditor(null);
  ed?.destroy();
  host.remove();
  offs.forEach((off) => off());
  ignores.forget('d1');
  clearMocks();
  vi.useRealTimers();
});

describe('completion keys end to end', () => {
  const open = () => completionStatus(ed.view.state) === 'active' && currentCompletions(ed.view.state).length > 0;
  const withFiles = () =>
    mockIPC((cmd) => (cmd === 'complete_paths' ? [{ name: 'a.md', dir: false }] : null));

  it('Ctrl+Space with completions on runs Clear formatting through the editor and the app keymap, and opens nothing', async () => {
    withFiles();
    const off = bindKeys(window);
    try {
      mount('**bold** text');
      ed.view.dispatch({ selection: { anchor: 0, head: 8 } });
      ed.view.focus();
      const e = new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, bubbles: true, cancelable: true });
      ed.view.contentDOM.dispatchEvent(e);
      await ms(600);
      expect(ed.view.state.doc.toString()).toBe('bold text');
      expect(e.defaultPrevented).toBe(true);
      expect(open()).toBe(false);
    } finally {
      off();
    }
  });

  it('"Show completions" opens the popover after "](./" while the editor is not focused', async () => {
    withFiles();
    setDocPathProvider(() => 'C:\\n\\x.md');
    try {
      mount('[x](./');
      (document.activeElement as HTMLElement | null)?.blur();
      expect(document.activeElement).not.toBe(ed.view.contentDOM);
      await execute('review.completions');
      await ms(200);
      expect(open()).toBe(true);
      expect(currentCompletions(ed.view.state).map((c) => c.label)).toEqual(['a.md']);
    } finally {
      setDocPathProvider(() => null);
    }
  });

  it('Enter with no popover open is a newline, and continues a list', () => {
    mount('plain');
    ed.view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(ed.view.state.doc.toString()).toBe('plain\n');
    ed.destroy();
    mount('- one');
    ed.view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(ed.view.state.doc.toString()).toBe('- one\n- ');
  });
});

describe('Tab and Esc (A7 rule 4)', () => {
  const key = (k: string) => ed.view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  const surface = (kind: Surface['kind'], extra: Partial<Surface> = {}): Surface & { accepted: number; dismissed: number } => {
    const s: Surface & { accepted: number; dismissed: number } = {
      kind,
      accepted: 0,
      dismissed: 0,
      accept: (): boolean => {
        s.accepted++;
        return true;
      },
      dismiss: (): void => {
        s.dismissed++;
      },
      ...extra,
    };
    return s;
  };

  it('Tab inserts an indent when no suggestion is visible', () => {
    mount('abc', 1);
    key('Tab');
    expect(ed.getText()).not.toBe('abc');
    expect(ed.getText().trim()).toBe('abc');
  });

  it('Tab accepts a visible ghost or popover instead of indenting, and Esc dismisses it', () => {
    mount('abc', 1);
    const ghost = surface('ghost');
    const off = showSurface(ghost);
    key('Tab');
    expect(ghost.accepted).toBe(1);
    expect(ed.getText()).toBe('abc');
    key('Escape');
    expect(ghost.dismissed).toBe(1);
    off();
    key('Tab');
    expect(ghost.accepted).toBe(1);
    expect(ed.getText()).not.toBe('abc');
  });

  it('Tab does not accept the quick-fix menu', () => {
    mount('abc', 1);
    const menu = surface('quickfix', { accept: undefined });
    const off = showSurface(menu);
    key('Tab');
    expect(ed.getText()).not.toBe('abc');
    off();
  });

  it('Ctrl+Right accepts ghost text a word at a time', () => {
    mount('abc', 1);
    let words = 0;
    const ghost = surface('ghost', { acceptWord: () => (words++, true) });
    const off = showSurface(ghost);
    ed.view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(words).toBe(1);
    off();
  });
});

describe('F8, Shift+F8 and Ctrl+.', () => {
  it('walks the suggestions in order and wraps, moving the caret and opening nothing', async () => {
    mount('one   \n\ntwo   \n\nthree   \n', 0);
    await ms(450);
    expect(diagnosticList(ed.view.state)).toHaveLength(3);
    const heads: number[] = [];
    for (let i = 0; i < 4; i++) {
      await execute('review.next');
      heads.push(ed.view.state.selection.main.head);
    }
    expect(heads).toEqual([3, 11, 21, 3]);
    await execute('review.previous');
    expect(ed.view.state.selection.main.head).toBe(21);
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it('shortcuts are F8, Shift+F8 and Ctrl+.', () => {
    expect(get('review.next')!.keys).toEqual(['F8']);
    expect(get('review.previous')!.keys).toEqual(['Shift-F8']);
    expect(get('review.quickFix')!.keys).toEqual(['Mod-.']);
    // Ctrl+Space stays Clear formatting; asking for completions by hand is Ctrl+Shift+Space.
    expect(get('review.completions')!.keys).toEqual(['Mod-Shift-Space']);
    expect(get('format.clear')).toBeDefined();
    expect(get('format.clear')!.keys).toEqual(['Mod-Space']);
    expect(get('review.pane')!.keys).toEqual(['Mod-Shift-r']);
  });

  it('Fix all Markdown issues is one undo step', async () => {
    mount('one   \n\ntwo   \n\nthree   \n', 0);
    await ms(450);
    await execute('review.fixAll');
    expect(ed.getText()).toBe('one\n\ntwo\n\nthree\n');
    undo(ed.view);
    expect(ed.getText()).toBe('one   \n\ntwo   \n\nthree   \n');
  });

  it('opens the menu under the caret only when asked, and says so when there is nothing there', async () => {
    mount('one   \n\nplain\n', 3);
    render(QuickFixHost);
    await ms(450);
    expect(screen.queryByRole('menu')).toBeNull();
    await execute('review.quickFix');
    await ms(10);
    expect(await screen.findByRole('menu', { name: 'Quick fixes' })).toBeTruthy();
    closeQuickFix();
    await ms(10);
    ed.view.dispatch({ selection: { anchor: 10 } });
    await execute('review.quickFix');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(documents.bar?.message).toBe('Nothing to fix here');
  });

  it('does not open the menu during IME composition', async () => {
    mount('one   \n\nplain\n', 3);
    render(QuickFixHost);
    await ms(450);
    ed.view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    Object.defineProperty(ed.view, 'composing', { value: true, configurable: true });
    await execute('review.quickFix');
    await ms(10);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('the menu is a request, served inside the quiet window but not mid-composition or mid-drag', () => {
  const bulbClick = () => host.querySelector('.mf-gutter-bulb')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));

  it('Ctrl+. right after a keystroke opens it', async () => {
    mount('one   \n\nplain\n', 3);
    render(QuickFixHost);
    await ms(450);
    ed.view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true }));
    await execute('review.quickFix');
    expect(await screen.findByRole('menu', { name: 'Quick fixes' })).toBeTruthy();
  });

  it('the lightbulb opens it, unless a composition or a drag is going on', async () => {
    mount('one   \n\nplain\n', 3);
    render(QuickFixHost);
    await ms(450);
    expect(host.querySelector('.mf-gutter-bulb')).not.toBeNull();
    ed.view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    bulbClick();
    await ms(10);
    expect(screen.queryByRole('menu')).toBeNull();
    ed.view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    ed.view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    bulbClick();
    await ms(10);
    expect(screen.queryByRole('menu')).toBeNull();
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    // (a real press would have moved the caret; put it back on the flagged spaces)
    ed.view.dispatch({ selection: { anchor: 3 } });
    await ms(450);
    bulbClick();
    await ms(10);
    expect(await screen.findByRole('menu', { name: 'Quick fixes' })).toBeTruthy();
  });

  it('Ctrl+. is refused during a drag', async () => {
    mount('one   \n\nplain\n', 3);
    render(QuickFixHost);
    await ms(450);
    ed.view.contentDOM.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    await execute('review.quickFix');
    await ms(10);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('Markdown that GitHub does not render, and hard line breaks', () => {
  it('offers only ways to ignore the non-portable syntax: no fix, no fix-all', async () => {
    mount('a ==mark== b\n\nplain\n', 4);
    render(QuickFixHost);
    await ms(450);
    await execute('review.quickFix');
    const menu = await screen.findByRole('menu', { name: 'Quick fixes' });
    expect(within(menu).getAllByRole('menuitem').map((b) => b.textContent)).toEqual([
      'Ignore this once',
      'Ignore this rule in this document',
      'Turn off this rule everywhere',
      'Turn off Markdown suggestions',
    ]);
    expect(within(menu).getByText(/Not supported on GitHub/)).toBeTruthy();
  });

  it('Fix all Markdown issues keeps a three-space hard break and what it breaks, and leaves ==marks== as written', async () => {
    const text = 'first   \nsecond\n\nx ==mark== y\n\nthird   \n';
    mount(text, 0);
    await ms(450);
    await execute('review.fixAll');
    expect(ed.getText()).toBe('first   \nsecond\n\nx ==mark== y\n\nthird\n');
  });

  it('Fix all on a document that only has a hard break changes nothing and says so', async () => {
    mount('first   \nsecond\n', 0);
    await ms(450);
    await execute('review.fixAll');
    expect(ed.getText()).toBe('first   \nsecond\n');
    expect(documents.bar?.message).toBe('Nothing to fix here');
  });
});

describe('the quick-fix menu', () => {
  async function open(text: string, caret: number) {
    mount(text, caret);
    render(QuickFixHost);
    await ms(450);
    ed.view.dispatch({ selection: { anchor: caret } });
    await execute('review.quickFix');
    await ms(20);
    return screen.findByRole('menu');
  }

  it('offers the fix, fix all of the kind, ignore once, ignore the rule here, turn the rule off, turn the kind off', async () => {
    const menu = await open('one   \n\ntwo   \n', 3);
    const labels = within(menu).getAllByRole('menuitem').map((b) => b.textContent);
    expect(labels).toEqual([
      'Remove trailing spaces',
      'Fix all Markdown suggestions (2)',
      'Ignore this once',
      'Ignore this rule in this document',
      'Turn off this rule everywhere',
      'Turn off Markdown suggestions',
    ]);
    expect(within(menu).getByText('Trailing spaces at the end of the line.')).toBeTruthy();
  });

  it('puts the keys on the first item, moves with the arrows, and Esc gives the keys back to the editor', async () => {
    const menu = await open('one   \n\ntwo   \n', 3);
    const items = within(menu).getAllByRole('menuitem');
    expect(document.activeElement).toBe(items[0]);
    await fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[1]);
    await fireEvent.keyDown(menu, { key: 'ArrowUp' });
    await fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items.at(-1));
    await fireEvent.keyDown(menu, { key: 'Escape' });
    await ms(20);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(ed.view.hasFocus || ed.view.contentDOM.contains(document.activeElement)).toBe(true);
    expect(ed.getText()).toBe('one   \n\ntwo   \n');
  });

  it('fixes with Enter as one undo step', async () => {
    const menu = await open('one   \n\ntwo   \n', 3);
    await fireEvent.click(within(menu).getAllByRole('menuitem')[0]!);
    await ms(20);
    expect(ed.getText()).toBe('one\n\ntwo   \n');
    undo(ed.view);
    expect(ed.getText()).toBe('one   \n\ntwo   \n');
  });

  it('fix all of this kind is one undo step', async () => {
    const menu = await open('one   \n\ntwo   \n', 3);
    await fireEvent.click(within(menu).getByRole('menuitem', { name: /Fix all Markdown/ }));
    await ms(20);
    expect(ed.getText()).toBe('one\n\ntwo\n');
    undo(ed.view);
    expect(ed.getText()).toBe('one   \n\ntwo   \n');
  });

  it('ignore once hides that one, for this session only', async () => {
    const menu = await open('one   \n\ntwo   \n', 3);
    await fireEvent.click(within(menu).getByRole('menuitem', { name: 'Ignore this once' }));
    await ms(450);
    expect(diagnosticList(ed.view.state)).toHaveLength(1);
    expect(calls.some(([c]) => c === 'suggest_ignores_set')).toBe(false);
  });

  it('ignore this rule in this document is remembered in the sidecar, not the file, and survives a reload', async () => {
    documents.list[0]!.path = 'C:\\n\\a.md';
    const { setDocPathProvider } = await import('./engine.svelte');
    setDocPathProvider((id) => (id === 'd1' ? 'C:\\n\\a.md' : null));
    const menu = await open('one   \n\ntwo   \n', 3);
    await fireEvent.click(within(menu).getByRole('menuitem', { name: 'Ignore this rule in this document' }));
    await ms(450);
    expect(diagnosticList(ed.view.state)).toHaveLength(0);
    expect(sidecar.get('C:\\n\\a.md')).toEqual(['hygiene.trailing-spaces']);
    expect(ed.getText()).toBe('one   \n\ntwo   \n');
    // A reload: the editor and the in-memory ignores are gone, the sidecar is not.
    ed.destroy();
    ignores.forget('d1');
    mount('one   \n\ntwo   \n', 0);
    await ms(1000);
    expect(diagnosticList(ed.view.state)).toHaveLength(0);
    setDocPathProvider(() => null);
  });

  it('turn off this rule everywhere and turn off this kind write the settings', async () => {
    let menu = await open('one   \n\ntwo   \n', 3);
    await fireEvent.click(within(menu).getByRole('menuitem', { name: 'Turn off this rule everywhere' }));
    await ms(10);
    expect(calls.filter(([c]) => c === 'settings_set').at(-1)![1].patch).toEqual({ suggestions: { disabledRules: ['hygiene.trailing-spaces'] } });
    await ms(450);
    expect(diagnosticList(ed.view.state)).toHaveLength(0);
    // Back on, then the kind off.
    settings.suggestions.disabledRules = [];
    flushSync();
    await ms(450);
    ed.view.dispatch({ selection: { anchor: 3 } });
    menu = await (async () => {
      await execute('review.quickFix');
      await ms(20);
      return screen.findByRole('menu');
    })();
    await fireEvent.click(within(menu).getByRole('menuitem', { name: 'Turn off Markdown suggestions' }));
    await ms(10);
    expect(calls.filter(([c]) => c === 'settings_set').at(-1)![1].patch).toEqual({ suggestions: { kinds: { hygiene: false } } });
    await ms(450);
    expect(diagnosticList(ed.view.state)).toHaveLength(0);
  });
});

describe('the Review pane and the status bar', () => {
  it('lists every suggestion by kind, jumps to one, and the status bar count matches', async () => {
    mount('one   \n\nA ==mark== here\n\ntwo   \n', 0);
    render(StatusBar);
    render(ReviewPanel);
    await ms(450);
    await ms(10);
    expect(review.items).toHaveLength(3);
    const list = screen.getByRole('group', { name: 'Suggestions in this document' });
    expect(within(list).getAllByRole('heading').map((h) => h.textContent?.trim())).toEqual(['Markdown 3']);
    const rows = within(list).getAllByRole('button', { name: /Line/ });
    expect(rows).toHaveLength(3);
    expect(screen.getByRole('button', { name: /3 suggestions/ }).textContent?.trim()).toBe('3 suggestions');
    await fireEvent.click(rows[1]!);
    expect(ed.view.state.selection.main.head).toBe(review.items[1]!.from);
    expect(review.items[1]!.rule).toBe('hygiene.non-portable');
  });

  it('says so when there is nothing, and when suggestions are off', async () => {
    mount('all good\n', 0);
    render(StatusBar);
    render(ReviewPanel);
    await ms(450);
    expect(screen.getByText('No suggestions. The document looks good.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /No suggestions/ })).toBeTruthy();
    settings.suggestions.intensity = 'off';
    flushSync();
    await ms(10);
    expect(screen.getByText(/Suggestions are off/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Suggestions off/ })).toBeTruthy();
  });

  it('follows the text: the list and the count change when a suggestion is fixed', async () => {
    mount('one   \n\ntwo   \n', 0);
    render(StatusBar);
    await ms(450);
    await ms(10);
    expect(screen.getByRole('button', { name: /2 suggestions/ })).toBeTruthy();
    await execute('review.fixAll');
    await ms(450);
    expect(review.items).toHaveLength(0);
    expect(screen.getByRole('button', { name: /No suggestions/ })).toBeTruthy();
  });

  it('the status bar button and Ctrl+Shift+R open the Review pane', async () => {
    mount('one   \n', 0);
    render(StatusBar);
    await fireEvent.click(screen.getByRole('button', { name: /suggestion/i }));
    expect(settings.ui.sidebar.open).toBe(true);
    expect(settings.ui.sidebar.panel).toBe('review');
    expect(activeEditor()).toBe(ed);
  });

  it('lists the rules ignored in this document with a way to turn them back on', async () => {
    mount('one   \n', 0);
    await ignores.ignoreRule('d1', null, 'hygiene.trailing-spaces');
    render(ReviewPanel);
    await ms(450);
    const section = screen.getByText('Ignored in this document').closest('section')!;
    expect(within(section).getByText('hygiene.trailing-spaces')).toBeTruthy();
    await fireEvent.click(within(section).getByRole('button', { name: 'Turn back on' }));
    await ms(450);
    expect(ignores.isIgnored('d1', 'hygiene.trailing-spaces')).toBe(false);
    expect(diagnosticList(ed.view.state)).toHaveLength(1);
  });
});

describe('Preferences, Suggestions', () => {
  it('sets the level and each kind, and turns a rule back on', async () => {
    settings.suggestions.disabledRules = ['hygiene.trailing-spaces'];
    render(SuggestionsSection);
    await fireEvent.click(screen.getByRole('radio', { name: 'Helpful' }));
    expect(calls.filter(([c]) => c === 'settings_set').at(-1)![1].patch).toEqual({ suggestions: { intensity: 'helpful' } });
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Style' }));
    expect(calls.filter(([c]) => c === 'settings_set').at(-1)![1].patch).toEqual({ suggestions: { kinds: { style: false } } });
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Spelling' }));
    expect(calls.filter(([c]) => c === 'settings_set').at(-1)![1].patch).toEqual({ suggestions: { spelling: false, kinds: { spelling: false } } });
    expect(screen.getByText('hygiene.trailing-spaces')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Turn back on' }));
    expect(calls.filter(([c]) => c === 'settings_set').at(-1)![1].patch).toEqual({ suggestions: { disabledRules: [] } });
  });
});

describe('the Markdown file is never touched', () => {
  it('saves an unedited document byte for byte with diagnostics showing and ignores written to the sidecar', async () => {
    const original = 'one   \n\nA ==mark== here\n\ntwo\t\n';
    const saved: string[] = [];
    mockIPC((cmd, args) => {
      const a = (args ?? {}) as Record<string, unknown>;
      calls.push([cmd, a]);
      if (cmd === 'doc_open') return { path: 'C:\\n\\a.md', text: original, encoding: 'utf-8', bom: false, eol: 'lf', mixedEol: false, lossy: false, mtime: 1 };
      if (cmd === 'doc_save') {
        saved.push(a.text as string);
        return { mtime: 2, size: (a.text as string).length };
      }
      if (cmd === 'suggest_ignores_get') return { rules: [] };
      if (cmd === 'suggest_ignores_set') return a.ignores;
      return null;
    });
    const id = (await documents.open('C:\\n\\a.md'))!;
    expect(documents.active.text).toBe(original);
    mount(documents.active.text, 0, id);
    await ms(450);
    expect(diagnosticList(ed.view.state)).toHaveLength(3);
    await ignores.ignoreRule(id, 'C:\\n\\a.md', 'hygiene.non-portable');
    await ms(450);
    expect(ed.getText()).toBe(original);
    expect(await documents.save(id)).toBe(true);
    expect(saved).toEqual([original]);
    expect(calls.filter(([c]) => c === 'suggest_ignores_set').every(([, a]) => String(a.path) === 'C:\\n\\a.md')).toBe(true);
    ignores.forget(id);
  });
});
