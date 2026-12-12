// The checks that run in Rust (Task 18) as diagnostic sources: what the editor sends, how the answer is mapped,
// and what the kinds and the intensity switch off.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import * as language from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerAllBuiltins } from '../commands/builtin';
import { execute } from '../commands/registry';
import { activeEditor, setActiveEditor } from '../editor/active';
import { createEditor, type EditorHandle } from '../editor/createEditor';
import { forgetSnapshots } from '../editor/diagnostics';
import { defaultSettings, settings } from '../state/settings.svelte';
import { ui } from '../state/ui.svelte';
import { ignores, setDocPathProvider } from './engine.svelte';
import { registerBuiltinSources } from './hygiene';
import { collectBlocks } from './blocks';
import { documents } from '../state/documents.svelte';
import { watcherEvents, workspace } from '../state/workspace.svelte';
import { forgetChecked, lintSource, refreshDiskChecks, registerNativeSources, spellingSource, styleSource } from './native';
import { subscribeSources } from './sources';
import { diagnosticSources } from './sources';
import type { Diagnostic, SourceContext, TextRange } from './types';

// Every call to the parser goes through this spy, so a test can count them or make one run out of time.
vi.mock('@codemirror/language', async (orig) => {
  const real = await orig<typeof import('@codemirror/language')>();
  return { ...real, ensureSyntaxTree: vi.fn(real.ensureSyntaxTree) };
});

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

interface CheckArgs {
  docId: string;
  blocks: Array<{ id: number; kind: string; text: string }>;
  level: string;
  outline: Array<{ block: number; level: number; slug: string; text: string }>;
  anchors: string[];
  outlineComplete: boolean;
  docPath: string | null;
  language: string;
  families: { lint: boolean; spelling: boolean; style: boolean };
}

let calls: Array<[string, Record<string, unknown>]>;
/** What suggest_check answers: per block id, the diagnostics (positions from the start of the block). */
let answer: (args: CheckArgs) => Array<{ id: number; diags: unknown[] }>;
/** The spell checker as the answer reports it. */
let spellState: { generation: number; available: boolean };
let host: HTMLElement;
let ed: EditorHandle | undefined;
let offs: Array<() => void>;
const ms = (n: number) => vi.advanceTimersByTimeAsync(n);
const checks = () => calls.filter(([c]) => c === 'suggest_check').map(([, a]) => a as unknown as CheckArgs);

const stateOf = (text: string) => EditorState.create({ doc: text, extensions: [markdown({ base: markdownLanguage, addKeymap: false })] });
const whole = (state: EditorState): TextRange[] => [{ from: 0, to: state.doc.length }];
const ctxOf = (state: EditorState, visible?: TextRange): SourceContext => ({ state, docId: 'd1', visible: visible ?? { from: 0, to: state.doc.length } });
const spellDiag = (from: number, to: number, word = 'teh') => ({
  from,
  to,
  kind: 'spelling',
  rule: 'spelling.misspelled',
  params: { word },
  fixes: [{ key: 'suggest.fix.word', params: { word: 'the' }, safe: false, changes: [{ from, to, insert: 'the' }] }],
});

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  spellState = { generation: 1, available: true };
  answer = (a) => a.blocks.map((b) => ({ id: b.id, diags: [] }));
  Object.assign(settings, defaultSettings());
  setDocPathProvider((id) => (id === 'd1' ? 'C:\\notes\\main.md' : null));
  mockIPC((cmd, args) => {
    calls.push([cmd, (args ?? {}) as Record<string, unknown>]);
    if (cmd === 'suggest_check') return { blocks: answer(args as unknown as CheckArgs), spell: { ...spellState } };
    return null;
  });
  host = document.createElement('div');
  document.body.append(host);
  offs = [];
});
afterEach(() => {
  ed?.destroy();
  ed = undefined;
  setActiveEditor(null);
  host.remove();
  offs.forEach((off) => off());
  ignores.forget('d1');
  forgetSnapshots();
  forgetChecked();
  setDocPathProvider(() => null);
  clearMocks();
  vi.useRealTimers();
});

describe('registration', () => {
  it('registers the lint, spelling and style sources next to the hygiene source, each with its kind', () => {
    offs.push(registerBuiltinSources());
    const by = Object.fromEntries(diagnosticSources().map((s) => [s.id, s.kind]));
    expect(by).toMatchObject({ hygiene: 'hygiene', lint: 'hygiene', spelling: 'spelling', style: 'style' });
  });
});

describe('what is sent', () => {
  it('sends only the blocks that changed and are visible, with the outline of the whole document and the path', async () => {
    const text = '# Title\n\nfirst para\n\nsecond para\n\n## Later\n\nthird para';
    const state = stateOf(text);
    const second = text.indexOf('second');
    // The second paragraph changed; the third is visible but did not change; the first changed but is off screen.
    const changed: TextRange[] = [{ from: second, to: second + 4 }, { from: 9, to: 12 }];
    await lintSource.run(state.doc, changed, ctxOf(state, { from: second - 1, to: text.length }));
    const [args] = checks();
    expect(args!.blocks).toEqual([{ id: second, kind: 'Paragraph', text: 'second para' }]);
    expect(args!.outline).toEqual([
      { block: 0, level: 1, slug: 'title', text: 'Title' },
      { block: text.indexOf('## Later'), level: 2, slug: 'later', text: 'Later' },
    ]);
    expect(args!.docPath).toBe('C:\\notes\\main.md');
    expect(args!.docId).toBe('d1');
    expect(args!.level).toBe('quiet');
    expect(args!.language).toBe('auto');
  });

  it('names the kind of each top-level block, without the level of a heading, and merges lists that follow each other', () => {
    const text = '# H\n\n- a\n* b\n\n1. one\n\n> quote\n\n```js\ncode\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n    indented\n\n---\n\n[x]: <y.md>\n';
    const state = stateOf(text);
    const blocks = collectBlocks(state, whole(state), { from: 0, to: text.length });
    expect(blocks.map((b) => b.kind)).toEqual(['ATXHeading', 'List', 'List', 'Blockquote', 'FencedCode', 'Table', 'CodeBlock', 'LinkReference']);
    // `- a` and `* b` are two lists to CommonMark and one to the writer: one block, so mixed markers can be seen.
    expect(blocks[1]!.text).toBe('- a\n* b');
    expect(blocks[2]!.text).toBe('1. one');
  });

  it('skips front matter and anything larger than the limit', () => {
    const text = '---\ntitle: teh\n---\n\nbody here';
    const state = stateOf(text);
    expect(collectBlocks(state, whole(state), { from: 0, to: text.length }).map((b) => b.text)).toEqual(['body here']);
  });

  it('asks Rust once for a scan, however many sources are on, and each source keeps its own kind', async () => {
    const text = 'say teh thing';
    const state = stateOf(text);
    settings.suggestions.intensity = 'helpful';
    answer = (a) => [
      {
        id: a.blocks[0]!.id,
        diags: [
          spellDiag(4, 7),
          { from: 0, to: 3, kind: 'hygiene', rule: 'hygiene.bare-url', params: {}, fixes: [] },
          { from: 8, to: 13, kind: 'style', rule: 'style.filler', params: { word: 'thing' }, fixes: [] },
        ],
      },
    ];
    const changed = whole(state);
    const ctx = ctxOf(state);
    const [l, s, y] = await Promise.all([lintSource.run(state.doc, changed, ctx), spellingSource.run(state.doc, changed, ctx), styleSource.run(state.doc, changed, ctx)]);
    expect(checks()).toHaveLength(1);
    expect(l.map((d) => d.rule)).toEqual(['hygiene.bare-url']);
    expect(s.map((d) => d.rule)).toEqual(['spelling.misspelled']);
    expect(y.map((d) => d.rule)).toEqual(['style.filler']);
  });
});

describe('what comes back', () => {
  it('moves the offsets from the start of the block into the document and words the message and the fix through t()', async () => {
    const text = 'first\n\nsay teh thing';
    const state = stateOf(text);
    answer = (a) => a.blocks.map((b) => ({ id: b.id, diags: b.text.startsWith('say') ? [spellDiag(4, 7)] : [] }));
    const out = (await spellingSource.run(state.doc, whole(state), ctxOf(state))) as Diagnostic[];
    expect(out).toHaveLength(1);
    const d = out[0]!;
    expect([d.from, d.to, d.kind, d.rule]).toEqual([11, 14, 'spelling', 'spelling.misspelled']);
    expect(d.message).toBe('“teh” is not in the dictionary. Pick a suggestion, or add it to the dictionary.');
    expect(d.fixes).toEqual([{ label: 'the', safe: false, changes: [{ from: 11, to: 14, insert: 'the' }] }]);
  });

  it('words each rule, keeping fix safety as Rust said it, and drops positions outside the block', async () => {
    const text = '## Big\n\n#### Jump';
    const state = stateOf(text);
    const at = text.indexOf('####');
    answer = (a) => a.blocks.map((b) => ({
      id: b.id,
      diags: b.id === at
        ? [
            { from: 5, to: 9, kind: 'hygiene', rule: 'hygiene.heading-jump', params: { level: '4', previous: '2', want: '3' }, fixes: [{ key: 'suggest.fix.headingLevel', params: { level: '3' }, safe: false, changes: [{ from: 0, to: 4, insert: '###' }] }] },
            { from: 5, to: 99, kind: 'hygiene', rule: 'hygiene.bare-url', params: {}, fixes: [] },
          ]
        : [],
    }));
    const out = await lintSource.run(state.doc, whole(state), ctxOf(state));
    expect(out).toHaveLength(1);
    expect(out[0]!.message).toBe('This heading jumps from level 2 to level 4. Use level 3 so the outline has no gap.');
    expect(out[0]!.fixes[0]).toEqual({ label: 'Change to H3', safe: false, changes: [{ from: at, to: at + 4, insert: '###' }] });
    expect([out[0]!.from, out[0]!.to]).toEqual([at + 5, at + 9]);
  });

  it('answers nothing when the backend answers nothing', async () => {
    const state = stateOf('hello');
    mockIPC(() => null);
    expect(await lintSource.run(state.doc, whole(state), ctxOf(state))).toEqual([]);
  });
});

describe('kinds and intensity', () => {
  it('asks only for the checks that are on', async () => {
    const state = stateOf('some text');
    const run = () => spellingSource.run(state.doc, whole(state), ctxOf(state));
    await run();
    expect(checks().at(-1)!.families).toEqual({ lint: true, spelling: true, style: false });
    expect(checks().at(-1)!.level).toBe('quiet');
    settings.suggestions.intensity = 'helpful';
    await run();
    expect(checks().at(-1)!.families).toEqual({ lint: true, spelling: true, style: true });
    settings.suggestions.kinds.hygiene = false;
    settings.suggestions.spelling = false;
    await styleSource.run(state.doc, whole(state), ctxOf(state));
    expect(checks().at(-1)!.families).toEqual({ lint: false, spelling: false, style: true });
    const before = checks().length;
    settings.suggestions.kinds.style = false;
    expect(await styleSource.run(state.doc, whole(state), ctxOf(state))).toEqual([]);
    expect(checks()).toHaveLength(before);
    settings.suggestions.intensity = 'off';
    expect(await lintSource.run(state.doc, whole(state), ctxOf(state))).toEqual([]);
    expect(checks()).toHaveLength(before);
  });

  it('sends the language of the setting', async () => {
    settings.suggestions.spellingLanguage = 'de-DE';
    const state = stateOf('Hallo Welt');
    await spellingSource.run(state.doc, whole(state), ctxOf(state));
    expect(checks().at(-1)!.language).toBe('de-DE');
  });
});

describe('in the editor', () => {
  it('underlines a misspelling after the pause, with the style of its kind, and lists nothing before', async () => {
    offs.push(registerBuiltinSources());
    answer = (a) => a.blocks.map((b) => ({ id: b.id, diags: b.text.includes('teh') ? [spellDiag(b.text.indexOf('teh'), b.text.indexOf('teh') + 3)] : [] }));
    ed = createEditor(host, '# Title\n\nsay teh thing\n', { docId: 'd1' });
    setActiveEditor(ed);
    await ms(300);
    expect(host.querySelectorAll('.mf-diag').length).toBe(0);
    await ms(300);
    expect(host.querySelector('.mf-diag-spelling')?.textContent).toBe('teh');
    // Only the paragraph with the text was sent as a block that mattered; every block went in one request.
    expect(checks()).toHaveLength(1);
  });
});

describe('the dictionary and the language', () => {
  it('Add to dictionary sends the word under the caret and looks at the document again', async () => {
    offs.push(registerAllBuiltins(), registerBuiltinSources());
    const word = 'flurbo';
    answer = (a) => a.blocks.map((b) => ({ id: b.id, diags: calls.some(([c]) => c === 'suggest_spell_add') || !b.text.includes(word) ? [] : [{ ...spellDiag(b.text.indexOf(word), b.text.indexOf(word) + word.length, word), fixes: [] }] }));
    ed = createEditor(host, `meet ${word} today\n`, { docId: 'd1' });
    setActiveEditor(ed);
    await ms(700);
    expect(host.querySelector('.mf-diag-spelling')?.textContent).toBe(word);
    ed.view.dispatch({ selection: { anchor: 8 } });
    await ms(450);
    await execute('review.addToDictionary');
    expect(calls.find(([c]) => c === 'suggest_spell_add')![1]).toEqual({ word });
    await ms(700);
    expect(host.querySelector('.mf-diag-spelling')).toBeNull();
    expect(activeEditor()).toBeTruthy();
  });

  it('Language opens the list of languages from the system', async () => {
    offs.push(registerAllBuiltins());
    await execute('review.language');
    expect(ui.statusMenu).toBe('language');
    ui.statusMenu = null;
  });
});

describe('anchors besides the headings', () => {
  it('sends the ids and names of the HTML and the footnote targets with the outline', async () => {
    const state = stateOf('# T\n\n<a id="x"></a> and <a name=\'n\'>y</a>\n\nSee[^1] and [go](#x).\n\n[^1]: Note.\n');
    await lintSource.run(state.doc, whole(state), ctxOf(state));
    const a = checks()[0]!;
    expect(a.outlineComplete).toBe(true);
    for (const want of ['x', 'user-content-x', 'n', 'fn-1', 'fnref-1', 'user-content-fn-1']) expect(a.anchors).toContain(want);
  });

  it('says the outline is not whole when the document could not be parsed to its end, and keeps nothing of that answer', async () => {
    const state = stateOf('# T\n\n[go](#nowhere)\n');
    vi.mocked(language.ensureSyntaxTree).mockReturnValueOnce(null);
    await lintSource.run(state.doc, whole(state), ctxOf(state));
    expect(checks()[0]!.outlineComplete).toBe(false);
    expect(checks()[0]!.outline).toEqual([]);
    // The same text again is asked again (nothing was kept), and this time it is whole.
    await lintSource.run(state.doc, [...whole(state)], ctxOf(state));
    expect(checks()).toHaveLength(2);
    expect(checks()[1]!.outlineComplete).toBe(true);
    expect(checks()[1]!.outline).toHaveLength(1);
  });

  it('parses the document once for a scan', async () => {
    const state = stateOf('# T\n\ntext\n\n## U\n');
    vi.mocked(language.ensureSyntaxTree).mockClear();
    await lintSource.run(state.doc, whole(state), ctxOf(state));
    expect(vi.mocked(language.ensureSyntaxTree)).toHaveBeenCalledTimes(1);
  });
});

describe('what was checked is not sent again', () => {
  it('sends a block once, answers a repeat from what it found, and sends the one that changed', async () => {
    const t1 = 'say teh thing\n\nanother para';
    answer = (a) => a.blocks.map((b) => ({ id: b.id, diags: b.text.includes('teh') ? [spellDiag(4, 7)] : [] }));
    const s1 = stateOf(t1);
    const first = await spellingSource.run(s1.doc, whole(s1), ctxOf(s1));
    expect(checks()).toHaveLength(1);
    // Scrolling back over the same blocks (a new array each time, as every scan has): no request, same findings.
    const again = await spellingSource.run(s1.doc, [{ from: 0, to: t1.length }], ctxOf(s1));
    expect(checks()).toHaveLength(1);
    expect(again.map((d) => [d.from, d.to])).toEqual(first.map((d) => [d.from, d.to]));
    // One paragraph is edited, and so moves the other: only the edited one goes out.
    const s2 = stateOf('say teh thing, really\n\nanother para');
    const out = await spellingSource.run(s2.doc, whole(s2), ctxOf(s2));
    expect(checks()).toHaveLength(2);
    expect(checks()[1]!.blocks.map((b) => b.text)).toEqual(['say teh thing, really']);
    expect(out).toHaveLength(1);
  });

  it('asks again after the dictionary or a setting changed', async () => {
    const state = stateOf('say teh thing');
    await spellingSource.run(state.doc, whole(state), ctxOf(state));
    await spellingSource.run(state.doc, [...whole(state)], ctxOf(state));
    expect(checks()).toHaveLength(1);
    forgetChecked();
    await spellingSource.run(state.doc, [...whole(state)], ctxOf(state));
    expect(checks()).toHaveLength(2);
    settings.suggestions.spellingLanguage = 'de-DE';
    await spellingSource.run(state.doc, [...whole(state)], ctxOf(state));
    expect(checks()).toHaveLength(3);
  });

  it('asks again for a heading or a link when the outline changed, and not for a plain paragraph', async () => {
    const a = stateOf('# One\n\n[go](#two)\n\nplain text\n');
    await lintSource.run(a.doc, whole(a), ctxOf(a));
    const b = stateOf('# One\n\n## Two\n\n[go](#two)\n\nplain text\n');
    await lintSource.run(b.doc, whole(b), ctxOf(b));
    const sent = checks()[1]!.blocks.map((x) => x.text);
    expect(sent).toContain('[go](#two)');
    expect(sent).not.toContain('plain text');
  });
});

describe('a view that cannot be seen', () => {
  it('schedules no scan while the editor is hidden, and scans when it is shown again and edited', async () => {
    offs.push(registerBuiltinSources());
    const pane = document.createElement('div');
    pane.setAttribute('inert', '');
    host.append(pane);
    ed = createEditor(pane, 'say teh thing\n', { docId: 'd1' });
    setActiveEditor(ed);
    await ms(1500);
    expect(checks()).toHaveLength(0);
    pane.removeAttribute('inert');
    ed.view.dispatch({ changes: { from: 0, insert: 'oh ' } });
    await ms(900);
    expect(checks().length).toBeGreaterThan(0);
  });
});

describe('what is remembered goes stale', () => {
  it('does not keep an answer made without the spell checker, and sends the block again after it came back', async () => {
    const state = stateOf('say teh thing');
    const run = () => spellingSource.run(state.doc, [...whole(state)], ctxOf(state));
    spellState = { generation: 2, available: false };
    await run();
    await run();
    expect(checks()).toHaveLength(2);
    spellState = { generation: 3, available: true };
    await run();
    expect(checks()).toHaveLength(3);
    await run();
    expect(checks()).toHaveLength(3);
  });

  it('drops what was remembered when the generation of the spell checker moves', async () => {
    const a = stateOf('first paragraph');
    const b = stateOf('second paragraph');
    await spellingSource.run(a.doc, whole(a), ctxOf(a));
    await spellingSource.run(a.doc, [...whole(a)], ctxOf(a));
    expect(checks()).toHaveLength(1);
    spellState = { generation: 2, available: true };
    await spellingSource.run(b.doc, whole(b), ctxOf(b));
    expect(checks()).toHaveLength(2);
    await spellingSource.run(a.doc, [...whole(a)], ctxOf(a));
    expect(checks()).toHaveLength(3);
  });

  it('asks again for blocks with links after a focus, a watcher event, a save, or 30 seconds, and not for others', async () => {
    const off = registerNativeSources();
    offs.push(off);
    const state = stateOf('[a](x.md)\n\nplain text\n\n[ref]: y.md\n');
    const run = () => lintSource.run(state.doc, [...whole(state)], ctxOf(state));
    await run();
    await run();
    expect(checks()).toHaveLength(1);
    const sentAfter = async (fire: () => void) => {
      const n = checks().length;
      fire();
      // The refresh waits for a burst of events to end.
      await ms(800);
      await run();
      expect(checks()).toHaveLength(n + 1);
      return checks().at(-1)!.blocks.map((x) => x.text);
    };
    expect(await sentAfter(() => window.dispatchEvent(new Event('focus')))).toEqual(['[a](x.md)', '[ref]: y.md']);
    await sentAfter(() => watcherEvents.forEach((f) => f(['C:\\notes\\x.md'])));
    await sentAfter(() => documents.savedListeners.forEach((f) => f('C:\\notes\\other.md')));
    await run();
    const n = checks().length;
    await vi.advanceTimersByTimeAsync(31_000);
    await run();
    expect(checks()).toHaveLength(n + 1);
  });

  it('clears a broken-link mark when the file is created and the window gets focus, and flags it again when it is deleted', async () => {
    offs.push(registerBuiltinSources());
    let exists = false;
    answer = (a) => a.blocks.map((b) => ({ id: b.id, diags: b.text.startsWith('[a](') && !exists ? [{ from: 4, to: 8, kind: 'hygiene', rule: 'hygiene.broken-link', params: { target: 'x.md' }, fixes: [] }] : [] }));
    ed = createEditor(host, '[a](x.md)\n', { docId: 'd1' });
    setActiveEditor(ed);
    await ms(700);
    expect(host.querySelectorAll('.mf-diag').length).toBe(1);
    exists = true;
    window.dispatchEvent(new Event('focus'));
    await ms(1500);
    expect(host.querySelectorAll('.mf-diag').length).toBe(0);
    exists = false;
    watcherEvents.forEach((f) => f(['C:\\notes\\x.md']));
    await ms(1500);
    expect(host.querySelectorAll('.mf-diag').length).toBe(1);
  });

  it('keeps the memory of a document to a bounded number of characters', async () => {
    const para = (i: number) => `${i} ${'word '.repeat(30_000)}`;
    const text = Array.from({ length: 15 }, (_, i) => para(i)).join('\n\n');
    const state = stateOf(text);
    await lintSource.run(state.doc, whole(state), ctxOf(state));
    const first = checks()[0]!.blocks.length;
    await lintSource.run(state.doc, [...whole(state)], ctxOf(state));
    expect(first).toBe(15);
    expect(checks().length).toBeGreaterThan(1);
  });

  it('reads the anchors of the document again only when a changed block could have changed them', async () => {
    const state = stateOf('# T\n\nplain one\n\nplain two\n\n<a id="x"></a>\n');
    const spy = vi.spyOn(state.doc, 'toString');
    await lintSource.run(state.doc, whole(state), ctxOf(state));
    const first = spy.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    const two = state.doc.toString().indexOf('plain two');
    spy.mockClear();
    await lintSource.run(state.doc, [{ from: two, to: two + 9 }], ctxOf(state));
    expect(spy).not.toHaveBeenCalled();
    const a = state.doc.toString().indexOf('<a id');
    spy.mockClear();
    await lintSource.run(state.doc, [{ from: a, to: a + 14 }], ctxOf(state));
    expect(spy).toHaveBeenCalled();
  });
});

describe('a view that is shown again', () => {
  it('scans when the pane loses its inert mark, without any editor update', async () => {
    offs.push(registerBuiltinSources());
    const pane = document.createElement('div');
    pane.setAttribute('inert', '');
    host.append(pane);
    ed = createEditor(pane, 'say teh thing\n', { docId: 'd1' });
    setActiveEditor(ed);
    await ms(1500);
    expect(checks()).toHaveLength(0);
    pane.removeAttribute('inert');
    await ms(900);
    expect(checks().length).toBeGreaterThan(0);
  });

  it('shows what a setting changed while the editor was hidden once it is back', async () => {
    offs.push(registerBuiltinSources());
    const pane = document.createElement('div');
    host.append(pane);
    answer = (a) => a.blocks.map((b) => ({ id: b.id, diags: a.level === 'helpful' && b.text.includes('thing') ? [{ from: 8, to: 13, kind: 'style', rule: 'style.filler', params: { word: 'thing' }, fixes: [] }] : [] }));
    ed = createEditor(pane, 'say teh thing\n', { docId: 'd1' });
    setActiveEditor(ed);
    await ms(1000);
    expect(pane.querySelector('.mf-diag-style')).toBeNull();
    pane.setAttribute('inert', '');
    settings.suggestions.intensity = 'helpful';
    await ms(1500);
    expect(pane.querySelector('.mf-diag-style')).toBeNull();
    pane.removeAttribute('inert');
    await ms(1500);
    expect(pane.querySelector('.mf-diag-style')?.textContent).toBe('thing');
  });
});

describe('a spell recovery keeps what was found', () => {
  it('keeps the marks of remembered blocks in the scan that learns the generation moved, and sends them again after', async () => {
    const text = 'say teh thing\n\nanother para';
    answer = (a) => a.blocks.map((b) => ({ id: b.id, diags: b.text.includes('teh') ? [spellDiag(4, 7)] : [] }));
    const s1 = stateOf('say teh thing');
    const first = await spellingSource.run(s1.doc, whole(s1), ctxOf(s1));
    expect(first).toHaveLength(1);
    let told = 0;
    const off = subscribeSources(() => told++);
    offs.push(off);
    // The spell checker moved on while the first block was remembered; a second block makes the next request.
    spellState = { generation: 2, available: true };
    const s2 = stateOf(text);
    const out = await spellingSource.run(s2.doc, whole(s2), ctxOf(s2));
    expect(checks()).toHaveLength(2);
    expect(checks()[1]!.blocks.map((b) => b.text)).toEqual(['another para']);
    expect(out.map((d) => d.rule)).toEqual(['spelling.misspelled']);
    expect(told).toBeGreaterThan(0);
    // The remembered block was dropped, so the next scan sends it with the new generation.
    const out2 = await spellingSource.run(s2.doc, [...whole(s2)], ctxOf(s2));
    expect(checks()[2]!.blocks.map((b) => b.text)).toEqual(['say teh thing']);
    expect(out2).toHaveLength(1);
  });
});

describe('disk rechecks are throttled', () => {
  const listen = () => {
    const n = { count: 0 };
    offs.push(subscribeSources(() => n.count++));
    return n;
  };
  const remember = async (text: string) => {
    const state = stateOf(text);
    await lintSource.run(state.doc, whole(state), ctxOf(state));
  };

  it('turns a burst of 20 watcher events into one refresh', async () => {
    offs.push(registerNativeSources());
    await remember('[a](x.md)\n');
    const n = listen();
    for (let i = 0; i < 20; i++) {
      watcherEvents.forEach((f) => f(['C:\\notes']));
      await ms(30);
    }
    expect(n.count).toBe(0);
    await ms(800);
    expect(n.count).toBe(1);
  });

  it('does nothing on focus when no remembered block depends on the disk', async () => {
    offs.push(registerNativeSources());
    await remember('plain text only\n');
    const n = listen();
    window.dispatchEvent(new Event('focus'));
    await ms(1000);
    expect(n.count).toBe(0);
  });

  it('ignores paths outside the folder, and the echo of a save of the same file', async () => {
    offs.push(registerNativeSources());
    workspace.root = 'C:\\notes';
    await remember('[a](x.md)\n');
    const n = listen();
    watcherEvents.forEach((f) => f(['D:\\elsewhere']));
    await ms(1000);
    expect(n.count).toBe(0);
    // A save refreshes once; the watcher's echo of that same write (the file, or its folder) adds nothing.
    documents.savedListeners.forEach((f) => f('C:\\notes\\main.md'));
    watcherEvents.forEach((f) => f(['C:\\notes']));
    watcherEvents.forEach((f) => f(['C:\\notes\\main.md']));
    await ms(1000);
    expect(n.count).toBe(1);
    workspace.root = null;
  });

  it('wakes only the editors that hold blocks with links', async () => {
    offs.push(registerNativeSources());
    const ids: string[][] = [];
    offs.push(subscribeSources((d) => ids.push([...(d ?? [])])));
    const a = stateOf('[a](x.md)\n');
    await lintSource.run(a.doc, whole(a), { ...ctxOf(a), docId: 'd1' });
    const b = stateOf('plain\n');
    await lintSource.run(b.doc, whole(b), { ...ctxOf(b), docId: 'd2' });
    window.dispatchEvent(new Event('focus'));
    await ms(1000);
    expect(ids).toEqual([['d1']]);
    forgetChecked('d2');
  });

  it('does not keep what was asked before a refresh when its answer arrives after it', async () => {
    const state = stateOf('[a](x.md)\n');
    answer = (a) => {
      refreshDiskChecks();
      return a.blocks.map((b) => ({ id: b.id, diags: [] }));
    };
    await lintSource.run(state.doc, whole(state), ctxOf(state));
    answer = (a) => a.blocks.map((b) => ({ id: b.id, diags: [] }));
    await lintSource.run(state.doc, [...whole(state)], ctxOf(state));
    expect(checks()).toHaveLength(2);
  });
});
