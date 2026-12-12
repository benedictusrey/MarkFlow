import { acceptCompletion, closeCompletion, completionStatus, currentCompletions, setSelectedCompletion, startCompletion, type Completion } from '@codemirror/autocomplete';
import { flushSync } from 'svelte';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { setDocPathProvider } from '../../suggest/engine.svelte';
import { hygieneSource } from '../../suggest/hygiene';
import { registerDiagnosticSource } from '../../suggest/sources';
import { visibleSurface } from '../../suggest/surfaces';
import { defaultSettings, settings } from '../../state/settings.svelte';
import { workspace } from '../../state/workspace.svelte';
import { createEditor, type EditorHandle } from '../createEditor';
import { clearPathCache } from './paths';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

interface Entry {
  name: string;
  dir: boolean;
}
const file = (name: string): Entry => ({ name, dir: false });
const folder = (name: string): Entry => ({ name, dir: true });

let host: HTMLElement;
let ed: EditorHandle | undefined;
let offs: Array<() => void>;
/** What the disk "holds": the listing of each folder part (as typed after "](", up to the last slash). */
let listings: Record<string, Entry[]>;
let headingsOfFile: Record<string, Array<{ level: number; text: string; slug: string; line: number }>>;
let keysBeside: string[];
let calls: Array<{ cmd: string; args: Record<string, unknown> }>;

const ms = (n: number) => vi.advanceTimersByTimeAsync(n);
const key = (view: EditorHandle['view'], k = 'a', init: KeyboardEventInit = {}) => view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
const compositionState = (view: EditorHandle['view']) => (view as unknown as { inputState: { composing: number } }).inputState;

function make(text: string, caret = text.length) {
  ed = createEditor(host, text, { docId: 'd1' });
  ed.view.dispatch({ selection: { anchor: caret } });
  return ed.view;
}
/** Characters typed one by one at the caret, as the user would. */
function type(view: EditorHandle['view'], text: string) {
  for (const ch of text) {
    key(view, ch);
    const at = view.state.selection.main.head;
    view.dispatch({ changes: { from: at, insert: ch }, selection: { anchor: at + 1 }, userEvent: 'input.type' });
  }
}
/** Type, wait out the pause, and let the sources answer. */
async function typeAndWait(view: EditorHandle['view'], text: string, wait = 600) {
  type(view, text);
  await ms(wait);
}
const labels = (view: EditorHandle['view']) => currentCompletions(view.state).map((c) => c.label);
const option = (view: EditorHandle['view'], label: string): Completion => {
  const o = currentCompletions(view.state).find((c) => c.label === label);
  if (!o) throw new Error(`no option ${label} in ${JSON.stringify(labels(view))}`);
  return o;
};
const isOpen = (view: EditorHandle['view']) => completionStatus(view.state) === 'active' && currentCompletions(view.state).length > 0;
/** Choose the row and accept it, as Enter would. */
function pick(view: EditorHandle['view'], label: string) {
  option(view, label);
  view.dispatch({ effects: setSelectedCompletion(labels(view).indexOf(label)) });
  expect(acceptCompletion(view)).toBe(true);
}
const text = (view: EditorHandle['view']) => view.state.doc.toString();
const marks = () => host.querySelectorAll('.mf-diag').length;

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(settings, defaultSettings());
  workspace.root = null;
  clearPathCache();
  listings = { '': [folder('assets'), folder('notes'), file('a.md'), file('b.md')], './': [folder('assets'), folder('notes'), file('a.md'), file('b.md')] };
  headingsOfFile = {};
  keysBeside = [];
  calls = [];
  mockIPC((cmd, args) => {
    calls.push({ cmd, args: (args ?? {}) as Record<string, unknown> });
    if (cmd === 'complete_paths') {
      const partial = String((args as { partial: string }).partial);
      const dir = partial.slice(0, partial.lastIndexOf('/') + 1);
      return listings[dir] ?? [];
    }
    if (cmd === 'workspace_headings') return headingsOfFile[String((args as { path: string }).path).split('/').pop() ?? ''] ?? [];
    if (cmd === 'complete_front_matter_keys') return keysBeside;
    return null;
  });
  setDocPathProvider(() => 'C:\\notes\\a.md');
  host = document.createElement('div');
  document.body.append(host);
  offs = [];
});
afterEach(() => {
  ed?.destroy();
  ed = undefined;
  host.remove();
  offs.forEach((off) => off());
  setDocPathProvider(() => null);
  clearMocks();
  vi.useRealTimers();
});

beforeAll(async () => {
  // The lazy lists, loaded now: a dynamic import takes real time, which the fake clock does not give it.
  await import('@codemirror/language-data');
  await import('../../shell/popups/emojiData');
});

describe('what the popover lists', () => {
  it('lists the files beside the document after "](./", folders first', async () => {
    const view = make('See ');
    await typeAndWait(view, '[the note](./');
    expect(isOpen(view)).toBe(true);
    expect(labels(view)).toEqual(['assets/', 'notes/', 'a.md', 'b.md']);
    expect(calls.find((c) => c.cmd === 'complete_paths')?.args).toEqual({ docPath: 'C:\\notes\\a.md', partial: './' });
  });

  it('narrows as more is typed and lists a subfolder once it is named', async () => {
    listings['./notes/'] = [file('x.md'), file('y.md')];
    const view = make('');
    await typeAndWait(view, '[n](./');
    type(view, 'no');
    expect(labels(view)).toEqual(['notes/']);
    closeCompletion(view);
    await typeAndWait(view, 'tes/');
    // Only the part up to the last slash goes to the disk; the popover filters what comes back.
    expect(calls.at(-1)?.args).toEqual({ docPath: 'C:\\notes\\a.md', partial: './notes/' });
    expect(labels(view)).toEqual(['x.md', 'y.md']);
  });

  it('lists the headings of this document as GitHub slugs after "](#"', async () => {
    const view = make('# Alpha\n\n## Beta\n\n## Beta\n\ntext ');
    await typeAndWait(view, '[](#');
    expect(labels(view)).toEqual(['alpha', 'beta', 'beta-1']);
    expect(calls.some((c) => c.cmd === 'workspace_headings')).toBe(false);
    type(view, 'be');
    expect(labels(view)).toEqual(['beta', 'beta-1']);
    pick(view, 'beta-1');
    expect(text(view).endsWith('[](#beta-1')).toBe(true);
  });

  it("lists another file's headings after \"](other.md#\"", async () => {
    headingsOfFile['other.md'] = [{ level: 1, text: 'Other', slug: 'other', line: 1 }, { level: 2, text: 'Second part', slug: 'second-part', line: 3 }];
    const view = make('');
    await typeAndWait(view, '[o](other.md#');
    expect(labels(view)).toEqual(['other', 'second-part']);
    expect(calls.find((c) => c.cmd === 'workspace_headings')?.args.path).toBe('C:/notes/other.md');
  });

  it('lists headings and files after "[" and some text; a heading becomes a link to its slug', async () => {
    workspace.root = 'C:\\notes';
    listings[''] = [file('intro-notes.md'), file('other.md'), file('logo.png')];
    const view = make('# Introduction\n\n## Setup\n\n');
    await typeAndWait(view, 'See [intro');
    expect([...labels(view)].sort()).toEqual(['Introduction', 'intro-notes']);
    pick(view, 'Introduction');
    expect(text(view)).toBe('# Introduction\n\n## Setup\n\nSee [Introduction](#introduction)');
  });

  it('offers a file as a link to its path after "[" and some text', async () => {
    workspace.root = 'C:\\notes';
    listings[''] = [file('intro-notes.md'), file('my notes.md')];
    const view = make('');
    await typeAndWait(view, '[my');
    pick(view, 'my notes');
    expect(text(view)).toBe('[my notes](<my notes.md>)');
  });

  it('offers no files while no folder is open', async () => {
    listings[''] = [file('intro-notes.md')];
    const view = make('# Introduction\n\n');
    await typeAndWait(view, '[intro');
    expect(labels(view)).toEqual(['Introduction']);
    expect(calls.some((c) => c.cmd === 'complete_paths')).toBe(false);
  });

  it('lists the images of assets/ and beside the document after "![alt]("', async () => {
    listings[''] = [folder('assets'), file('pic.jpg'), file('a.md'), file('doc.pdf')];
    listings['assets/'] = [file('p.png'), file('notes.txt'), file('v.SVG')];
    const view = make('');
    await typeAndWait(view, '![a](');
    expect(labels(view)).toEqual(['assets/', 'pic.jpg', 'assets/p.png', 'assets/v.SVG']);
    pick(view, 'assets/p.png');
    expect(text(view)).toBe('![a](assets/p.png');
  });

  it('turns an image name typed after "![" into an image with that path', async () => {
    listings[''] = [folder('assets'), file('sun.png')];
    listings['assets/'] = [file('sunset.webp'), file('moon.png')];
    const view = make('');
    await typeAndWait(view, '![su');
    expect(labels(view)).toEqual(['sun', 'sunset']);
    pick(view, 'sunset');
    expect(text(view)).toBe('![sunset](assets/sunset.webp)');
  });

  it('lists the languages that start with the letters typed after a fence', async () => {
    const view = make('Some text\n\n');
    await typeAndWait(view, '```py');
    const got = labels(view);
    expect(got).toContain('python');
    expect(got.every((l) => l.startsWith('py'))).toBe(true);
    pick(view, 'python');
    expect(text(view)).toBe('Some text\n\n```python');
  });

  it('knows a language by its aliases', async () => {
    const view = make('');
    await typeAndWait(view, '~~~js');
    expect(labels(view)).toContain('js');
    expect(labels(view).every((l) => l.startsWith('js'))).toBe(true);
  });

  it('lists emoji after ":" and two letters, and types the character', async () => {
    const view = make('Nice ');
    await typeAndWait(view, ':smi');
    expect(labels(view)).toContain(':smile:');
    pick(view, ':smile:');
    expect(text(view)).toBe('Nice 😄');
  });

  it('lists the usual front matter keys and the ones other documents use, but not the ones already there', async () => {
    keysBeside = ['layout', 'weight'];
    const doc = '---\ntitle: Hi\n\n---\n\nBody\n';
    const at = doc.indexOf('\n\n---') + 1;
    const view = make(doc, at);
    await typeAndWait(view, 'ti');
    expect(labels(view)).toEqual([]);
    view.dispatch({ changes: { from: at, to: at + 2, insert: '' }, selection: { anchor: at } });
    await typeAndWait(view, 'la');
    expect(labels(view)).toEqual(['layout']);
    view.dispatch({ changes: { from: at, to: at + 2, insert: '' }, selection: { anchor: at } });
    closeCompletion(view);
    await typeAndWait(view, 'd');
    expect(labels(view)).toEqual(['date', 'description', 'draft']);
    pick(view, 'date');
    expect(text(view)).toBe('---\ntitle: Hi\ndate: \n---\n\nBody\n');
  });

  it('says "No matches" when it was asked for and has nothing', async () => {
    const view = make('');
    key(view, ' ', { ctrlKey: true, shiftKey: true, code: 'Space' });
    await ms(50);
    expect(isOpen(view)).toBe(false);
    const v2 = make('[x](./zzz', 9);
    startCompletion(v2);
    await ms(150);
    expect(labels(v2)).toEqual(['No matches']);
    pick(v2, 'No matches');
    expect(text(v2)).toBe('[x](./zzz');
  });
});

describe('when it opens', () => {
  it('never opens on plain prose, whatever is typed', async () => {
    const view = make('');
    await typeAndWait(view, 'Hello there, this is plain prose: a sentence (with parentheses) and a list [of things]. ');
    await typeAndWait(view, '10:30 is the time; see you at 5pm. Done.');
    expect(isOpen(view)).toBe(false);
    expect(calls.filter((c) => c.cmd.startsWith('complete_') || c.cmd === 'workspace_headings')).toEqual([]);
  });

  it('waits for the pause in typing', async () => {
    const view = make('');
    type(view, '[x](./');
    await ms(250);
    expect(isOpen(view)).toBe(false);
    await ms(250);
    expect(isOpen(view)).toBe(true);
  });

  it('opens at once on Ctrl+Shift+Space, inside the pause', async () => {
    const view = make('');
    type(view, '[x](./');
    key(view, ' ', { ctrlKey: true, shiftKey: true, code: 'Space' });
    await ms(100);
    expect(isOpen(view)).toBe(true);
    expect(labels(view)).toContain('a.md');
  });

  it('leaves Ctrl+Space to Clear formatting: no popover, and the key is not taken', async () => {
    const view = make('');
    type(view, '[x](./');
    const e = new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, bubbles: true, cancelable: true });
    view.contentDOM.dispatchEvent(e);
    // Inside the pause: only a request by hand could open it now.
    await ms(150);
    // Not taken by the editor, so the app's own shortcut (format.clear) still sees it.
    expect(e.defaultPrevented).toBe(false);
    expect(isOpen(view)).toBe(false);
  });

  it('does not open during IME composition, and not when the composition ends either', async () => {
    const view = make('');
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    compositionState(view).composing = 1;
    type(view, '[x](./');
    await ms(600);
    expect(isOpen(view)).toBe(false);
    key(view, ' ', { ctrlKey: true, shiftKey: true, code: 'Space' });
    await ms(50);
    expect(isOpen(view)).toBe(false);
    compositionState(view).composing = -1;
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    await ms(600);
    expect(isOpen(view)).toBe(false);
    expect(calls.some((c) => c.cmd === 'complete_paths')).toBe(false);
  });

  it('has no path completions for a document that was never saved, but still lists its headings', async () => {
    setDocPathProvider(() => null);
    const view = make('# Top\n\n');
    await typeAndWait(view, '[x](./');
    expect(isOpen(view)).toBe(false);
    await typeAndWait(view, '\n\n[y](#');
    expect(labels(view)).toEqual(['top']);
    expect(calls.some((c) => c.cmd === 'complete_paths')).toBe(false);
  });

  it('stays off at the Off level and when the Completions kind is off, and follows a change at once', async () => {
    settings.suggestions.intensity = 'off';
    const a = make('');
    await typeAndWait(a, '[x](./');
    expect(isOpen(a)).toBe(false);
    ed?.destroy();

    Object.assign(settings, defaultSettings());
    settings.suggestions.kinds.completions = false;
    const b = make('');
    await typeAndWait(b, '[x](./');
    expect(isOpen(b)).toBe(false);
    expect(calls.some((c) => c.cmd === 'complete_paths')).toBe(false);
    ed?.destroy();

    Object.assign(settings, defaultSettings());
    const c = make('');
    await typeAndWait(c, '[x](./');
    expect(isOpen(c)).toBe(true);
    settings.suggestions.kinds.completions = false;
    flushSync();
    await ms(10);
    expect(isOpen(c)).toBe(false);
    expect(visibleSurface()).toBeNull();
    await typeAndWait(c, '\n[y](./');
    expect(isOpen(c)).toBe(false);
    settings.suggestions.kinds.completions = true;
    flushSync();
    await ms(10);
    await typeAndWait(c, '\n[y](./');
    expect(isOpen(c)).toBe(true);
  });
});

describe('keys', () => {
  it('Tab accepts while the popover is open, and indents a list item when it is not', async () => {
    const view = make('# Alpha\n\n');
    await typeAndWait(view, '[x](#');
    expect(isOpen(view)).toBe(true);
    key(view, 'Tab');
    expect(text(view)).toBe('# Alpha\n\n[x](#alpha');
    expect(isOpen(view)).toBe(false);
    ed?.destroy();

    const list = make('- a\n- b');
    key(list, 'Tab');
    expect(text(list)).toMatch(/^- a\n\s+- b$/);
  });

  it('Enter accepts the selected option, the arrows move, and Esc closes without changing the text', async () => {
    const view = make('');
    await typeAndWait(view, '[x](./');
    key(view, 'Escape');
    expect(isOpen(view)).toBe(false);
    expect(visibleSurface()).toBeNull();
    expect(text(view)).toBe('[x](./');
    key(view, ' ', { ctrlKey: true, shiftKey: true, code: 'Space' });
    await ms(300);
    expect(isOpen(view)).toBe(true);
    key(view, 'ArrowDown');
    key(view, 'Enter');
    expect(text(view)).toBe('[x](./notes/');
  });

  it('is the policy surface while it is open, and gives it back when it closes', async () => {
    const view = make('');
    expect(visibleSurface()).toBeNull();
    await typeAndWait(view, '[x](./');
    expect(visibleSurface()?.kind).toBe('completion');
    closeCompletion(view);
    expect(visibleSurface()).toBeNull();
  });

  it('holds back underlines while it is open and shows them once it is closed', async () => {
    offs.push(registerDiagnosticSource({ id: 'hygiene', kind: 'hygiene', run: hygieneSource.run }));
    const view = make('# Alpha\n\ntext\n\n');
    await ms(1000);
    expect(marks()).toBe(0);
    await typeAndWait(view, '[x](#');
    expect(isOpen(view)).toBe(true);
    view.dispatch({ changes: { from: 0, insert: 'zzz   \n\n' } });
    await ms(2500);
    expect(isOpen(view)).toBe(true);
    expect(marks()).toBe(0);
    key(view, 'Escape');
    await ms(1500);
    expect(marks()).toBe(1);
  });
});

describe('what is inserted', () => {
  it('writes a path with forward slashes, and wraps one with spaces or parentheses in <...>', async () => {
    listings['./'] = [folder('my notes'), file('plain.md'), file('a (1).md'), file('two words.md')];
    const run = async (label: string, start = '[x](./') => {
      ed?.destroy();
      const view = make('');
      await typeAndWait(view, start);
      pick(view, label);
      return text(view);
    };
    expect(await run('plain.md')).toBe('[x](./plain.md');
    expect(await run('a (1).md')).toBe('[x](<./a (1).md>');
    expect(await run('two words.md')).toBe('[x](<./two words.md>');
    // A folder keeps the link open to go on.
    expect(await run('my notes/')).toBe('[x](<./my notes/');
    // Typed "<" already: no second one, and the closing one is added.
    expect(await run('two words.md', '[x](<./')).toBe('[x](<./two words.md>');
    expect(await run('plain.md', '[x](<./')).toBe('[x](<./plain.md>');
  });

  it('percent-encodes %, #, < and > in a name, and the trigger reads the encoding back', async () => {
    listings['./'] = [file('a#b.md'), file('100%.md'), file('my file (1).md'), file('x<y>.md'), folder('c#d')];
    const run = async (label: string) => {
      ed?.destroy();
      const view = make('');
      await typeAndWait(view, '[x](./');
      pick(view, label);
      return view;
    };
    expect(text(await run('a#b.md'))).toBe('[x](./a%23b.md');
    expect(text(await run('100%.md'))).toBe('[x](./100%25.md');
    expect(text(await run('my file (1).md'))).toBe('[x](<./my file (1).md>');
    expect(text(await run('x<y>.md'))).toBe('[x](./x%3Cy%3E.md');
    // A folder is encoded too, and the next listing asks for the real name.
    const view = await run('c#d/');
    expect(text(view)).toBe('[x](./c%23d/');
    await ms(50);
    expect(calls.at(-1)?.args).toEqual({ docPath: 'C:\\notes\\a.md', partial: './c#d/' });
  });

  it('writes a linked file name with the same encoding', async () => {
    workspace.root = 'C:\\notes';
    listings[''] = [file('a#b.md')];
    const view = make('');
    await typeAndWait(view, '[a');
    pick(view, 'a#b');
    expect(text(view)).toBe('[a#b](a%23b.md)');
  });

  it('goes on listing after a folder is picked', async () => {
    listings['./notes/'] = [file('x.md')];
    const view = make('');
    await typeAndWait(view, '[x](./');
    pick(view, 'notes/');
    await ms(50);
    expect(text(view)).toBe('[x](./notes/');
    expect(labels(view)).toEqual(['x.md']);
  });

  it('is one undo step', async () => {
    const view = make('');
    await typeAndWait(view, '[x](./');
    pick(view, 'a.md');
    expect(text(view)).toBe('[x](./a.md');
    const { undo } = await import('@codemirror/commands');
    undo(view);
    expect(text(view)).toBe('[x](./');
  });
});

describe('the paths listed are cached for a short while', () => {
  it('asks the disk once for the same folder within two seconds, and again after', async () => {
    const view = make('');
    await typeAndWait(view, '[x](./');
    closeCompletion(view);
    await typeAndWait(view, '\n[y](./');
    expect(calls.filter((c) => c.cmd === 'complete_paths')).toHaveLength(1);
    closeCompletion(view);
    await ms(2100);
    await typeAndWait(view, '\n[z](./');
    expect(calls.filter((c) => c.cmd === 'complete_paths')).toHaveLength(2);
  });
});
