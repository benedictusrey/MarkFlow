import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const clip = vi.hoisted(() => ({ text: '' }));
vi.mock('@tauri-apps/plugin-clipboard-manager', () => ({
  readText: async () => clip.text,
  writeText: async (t: string) => void (clip.text = t),
}));

import { setActiveEditor } from '../../editor/active';
import { createEditor, type EditorHandle } from '../../editor/createEditor';
import { refreshContext } from '../../editor/context';
import { backstage } from '../../shell/backstage/backstageState.svelte';
import { documents } from '../../state/documents.svelte';
import { defaultSettings, settings, type Settings } from '../../state/settings.svelte';
import { ui } from '../../state/ui.svelte';
import { ignores, setDocPathProvider } from '../../suggest/engine.svelte';
import { showSurface } from '../../suggest/surfaces';
import { effectiveKeys, findConflicts } from '../keymap';
import { all, execute, get } from '../registry';
import { registerAllBuiltins } from '.';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

const patches: unknown[] = [];
function merge(base: Record<string, unknown>, patch: Record<string, unknown>) {
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) merge((base[k] ??= {}) as Record<string, unknown>, v as Record<string, unknown>);
    else base[k] = v;
  }
}

let offs: Array<() => void>;
let host: HTMLElement;
let ed: EditorHandle | undefined;
const mount = (doc: string, from = 0, to = from) => {
  ed = createEditor(host, doc, { docId: 'd' });
  ed.view.dispatch({ selection: { anchor: from, head: to } });
  setActiveEditor(ed);
  refreshContext(ed!);
};
const enabled = (id: string) => get(id)!.enabled?.({ platform: 'win' }) ?? true;
const checked = (id: string) => get(id)!.checked?.({ platform: 'win' });

beforeEach(() => {
  patches.length = 0;
  Object.assign(settings, defaultSettings());
  mockIPC((cmd, args) => {
    if (cmd === 'settings_set') {
      const patch = (args as { patch: Record<string, unknown> }).patch;
      patches.push(patch);
      const next = JSON.parse(JSON.stringify(settings)) as Record<string, unknown>;
      merge(next, patch);
      return next as unknown as Settings;
    }
    return null;
  });
  ui.mode = 'markdown';
  ui.split = false;
  ui.locked = false;
  ui.zen = false;
  ui.popup = null;
  ui.inputBar = null;
  ui.dialog = null;
  documents.bar = null;
  offs = [registerAllBuiltins()];
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  setActiveEditor(null);
  refreshContext(null);
  ed?.destroy();
  ed = undefined;
  host.remove();
  offs.forEach((off) => off());
  clearMocks();
});

describe('every command', () => {
  it('has a title, and no two share a shortcut', () => {
    expect(findConflicts()).toEqual([]);
    expect(all().every((c) => c.title && !/^[a-z]+\.[\w.]+$/.test(c.title))).toBe(true);
  });
  it('registers the shortcuts A6 gives', () => {
    const want: Record<string, string> = {
      'edit.find': 'Mod-f',
      'edit.replace': 'Mod-h',
      'edit.gotoLine': 'Mod-g',
      'edit.selectNext': 'Mod-d',
      'edit.pastePlain': 'Mod-Shift-v',
      'insert.footnote': 'Mod-Alt-f',
      'view.fullscreen': 'F11',
      'view.zoomIn': 'Mod-=',
      'view.zoomOut': 'Mod--',
      'view.zoomReset': 'Mod-Alt-0',
      'view.explorer': 'Mod-Shift-e',
      'view.outline': 'Mod-Shift-o',
      'review.pane': 'Mod-Shift-r',
      'review.next': 'F8',
      'review.previous': 'Shift-F8',
      'file.print': 'Mod-Alt-p',
      'quickOpen.open': 'Mod-p',
      'format.clear': 'Mod-Space',
    };
    for (const [id, key] of Object.entries(want)) expect(effectiveKeys(id), id).toEqual([key]);
  });
});

describe('zoom', () => {
  it('steps the editor font size within 10 to 32 px and persists each step', async () => {
    settings.editor.fontSize = 16;
    await execute('view.zoomIn');
    expect(patches.at(-1)).toEqual({ editor: { fontSize: 18 } });
    expect(settings.editor.fontSize).toBe(18);
    await execute('view.zoomOut');
    await execute('view.zoomOut');
    expect(settings.editor.fontSize).toBe(14);
    await execute('view.zoomReset');
    expect(settings.editor.fontSize).toBe(16);
  });
  it('stops at the bounds without writing', async () => {
    settings.editor.fontSize = 32;
    expect(enabled('view.zoomIn')).toBe(false);
    patches.length = 0;
    expect(await execute('view.zoomIn')).toBe(false);
    expect(patches).toEqual([]);
    settings.editor.fontSize = 10;
    expect(enabled('view.zoomOut')).toBe(false);
    expect(await execute('view.zoomOut')).toBe(false);
    settings.editor.fontSize = 31;
    await execute('view.zoomIn');
    expect(settings.editor.fontSize).toBe(32);
  });
});

describe('view toggles write settings', () => {
  it.each([
    ['view.focusMode', 'focusMode'],
    ['view.typewriter', 'typewriter'],
    ['view.lineNumbers', 'lineNumbers'],
    ['view.wordWrap', 'wordWrap'],
    ['view.readableWidth', 'readableWidth'],
    ['view.syntaxMarks', 'syntaxMarks'],
  ] as const)('%s flips editor.%s and reports it as checked', async (id, key) => {
    const before = settings.editor[key];
    expect(checked(id)).toBe(before);
    await execute(id);
    expect(patches.at(-1)).toEqual({ editor: { [key]: !before } });
    expect(checked(id)).toBe(!before);
  });
  it('Follow system light/dark writes theme.followSystem', async () => {
    await execute('view.followSystem');
    expect(patches.at(-1)).toEqual({ theme: { followSystem: false } });
    expect(checked('view.followSystem')).toBe(false);
  });
});

describe('Themes', () => {
  it('Themes opens the gallery panel', async () => {
    ui.popup = null;
    expect(enabled('view.themes')).toBe(true);
    await execute('view.themes');
    expect((ui.popup as { kind: string } | null)?.kind).toBe('themes');
    ui.popup = null;
  });
});

describe('Zen', () => {
  it('hides the chrome and Escape brings it back', async () => {
    await execute('view.zen');
    expect(ui.zen).toBe(true);
    expect(checked('view.zen')).toBe(true);
    expect(await execute('view.exitZen', undefined, 'shortcut')).toBe(true);
    expect(ui.zen).toBe(false);
    expect(await execute('view.exitZen')).toBe(false);
  });
});

describe('no dead buttons', () => {
  it('only the update check may say "Not available yet"', () => {
    const dead = all().filter((c) => (typeof c.disabledReason === 'function' ? c.disabledReason() : c.disabledReason) === 'Not available yet');
    expect(dead.map((c) => c.id)).toEqual(['help.checkUpdates']);
  });

  it('Report an issue opens the project page, Compare with saved needs unsaved changes', async () => {
    expect(await execute('help.reportIssue')).toBe(true);
    expect(enabled('review.compareSaved')).toBe(false);
  });
});

describe('Check for updates (R136)', () => {
  const reason = () => {
    const r = get('help.checkUpdates')!.disabledReason;
    return typeof r === 'function' ? r() : r;
  };
  afterEach(async () => {
    const { updates } = await import('../../state/updates.svelte');
    Object.assign(updates, { configured: false, busy: false, found: null });
  });

  it('is disabled with "Not available yet" in a build without an update key and endpoint', async () => {
    expect(enabled('help.checkUpdates')).toBe(false);
    expect(reason()).toBe('Not available yet');
    expect(await execute('help.checkUpdates')).toBe(false);
  });

  it('asks Rust for a manual check in a configured build, and offers Install when there is an update', async () => {
    const { updates } = await import('../../state/updates.svelte');
    const calls: unknown[] = [];
    mockIPC((cmd, args) => {
      calls.push([cmd, args]);
      return cmd === 'update_check' ? { version: '1.1.0', notes: null } : null;
    });
    updates.configured = true;
    expect(enabled('help.checkUpdates')).toBe(true);
    expect(reason()).toBeUndefined();
    expect(get('help.installUpdate')!.when?.({ platform: 'win' })).toBe(false);
    expect(await execute('help.checkUpdates')).toBe(true);
    await vi.waitFor(() => expect(updates.found?.version).toBe('1.1.0'));
    expect(calls).toContainEqual(['update_check', { manual: true }]);
    expect(documents.bar?.action?.command).toBe('help.installUpdate');
    expect(get('help.installUpdate')!.when?.({ platform: 'win' })).toBe(true);
  });
});

describe('export, print and copy (Task 23)', () => {
  it.each(['edit.copyRich', 'file.print', 'export.html', 'export.pdf', 'export.docx'])('%s is live', (id) => {
    mount('# Doc');
    expect(get(id), id).toBeDefined();
    expect(enabled(id), id).toBe(true);
    expect(get(id)!.disabledReason).toBeUndefined();
  });
  it('Print opens the Print page of the backstage', async () => {
    const { backstage } = await import('../../shell/backstage/backstageState.svelte');
    expect(await execute('file.print')).toBe(true);
    expect(backstage.open && backstage.page).toBe('print');
    backstage.open = false;
  });
});

describe('Review', () => {
  it('sets the suggestion intensity and shows the one in force as checked', async () => {
    expect(checked('review.intensityQuiet')).toBe(true);
    await execute('review.intensityHelpful');
    expect(patches.at(-1)).toEqual({ suggestions: { intensity: 'helpful' } });
    expect(checked('review.intensityHelpful')).toBe(true);
    await execute('review.intensityOff');
    expect(patches.at(-1)).toEqual({ suggestions: { intensity: 'off' } });
  });
  it('turns spelling on and off', async () => {
    expect(checked('review.spelling')).toBe(true);
    await execute('review.spelling');
    expect(patches.at(-1)).toEqual({ suggestions: { spelling: false, kinds: { spelling: false } } });
    expect(checked('review.spelling')).toBe(false);
  });
});

describe('Assist', () => {
  it('every action shows the setup card while no provider is set up, with its action opening Preferences', async () => {
    mount('some text', 0, 4);
    for (const id of ['assist.improve', 'assist.shorten', 'assist.expand', 'assist.fixGrammar', 'assist.toneFormal', 'assist.toneFriendly', 'assist.toneConcise', 'assist.toneConfident', 'assist.continue', 'assist.summarise', 'assist.outline', 'assist.titles', 'assist.ask', 'assist.translateEs']) {
      documents.bar = null;
      expect(get(id), id).toBeDefined();
      await execute(id);
      expect((documents.bar as unknown as { message?: string } | null)?.message, id).toBe('Set up an AI provider to use Assist.');
      expect((documents.bar as unknown as { action?: unknown } | null)?.action).toEqual({ label: 'Open settings', command: 'assist.manageProviders' });
    }
    expect(ed!.getText()).toBe('some text');
  });
  it('Manage providers (the setup card too) opens Preferences on the AI providers page', async () => {
    backstage.section = 'general';
    expect(enabled('assist.manageProviders')).toBe(true);
    await execute('assist.manageProviders');
    expect(backstage.open).toBe(true);
    expect([backstage.page, backstage.section]).toEqual(['preferences', 'ai']);
    backstage.open = false;
  });
  it('the writing actions are off in a locked editor and in Preview; Never send is a checked toggle', async () => {
    mount('some text', 0, 4);
    for (const id of ['assist.improve', 'assist.continue', 'assist.summarise', 'assist.translateFr']) expect(enabled(id), id).toBe(true);
    ui.locked = true;
    for (const id of ['assist.improve', 'assist.continue', 'assist.summarise', 'assist.translateFr']) expect(enabled(id), id).toBe(false);
    ui.locked = false;
    ui.mode = 'preview';
    expect(enabled('assist.improve')).toBe(false);
    ui.mode = 'markdown';
    expect(checked('assist.neverSend')).toBe(false);
    await execute('assist.neverSend');
    expect(checked('assist.neverSend')).toBe(true);
    await execute('assist.neverSend');
    expect(checked('assist.neverSend')).toBe(false);
  });
  it('the Never send command is mixed while the setting of a new path is being read', () => {
    mount('some text', 0, 4);
    mockIPC((c) => (c === 'suggest_ignores_get' ? new Promise(() => {}) : null));
    expect(checked('assist.neverSend')).toBe(false);
    void ignores.moveTo(documents.active.id, 'C:/docs/new.md');
    expect(checked('assist.neverSend')).toBe('mixed');
    ignores.forget(documents.active.id);
  });
  it('the Never send command says when the AI setting could not be read', async () => {
    mount('some text', 0, 4);
    const cmd = get('assist.neverSend')!;
    expect(cmd.hint?.()).toBeUndefined();
    setDocPathProvider(() => 'C:/docs/bad.md');
    mockIPC((c) => {
      if (c === 'suggest_ignores_get') throw new Error('corrupt');
      return null;
    });
    await ignores.ensure(documents.active.id, 'C:/docs/bad.md');
    expect(cmd.hint?.()).toBe("Couldn't read this document's AI setting, so nothing is sent until it can be read.");
    // Neither on nor off: the ribbon shows it as mixed.
    expect(checked('assist.neverSend')).toBe('mixed');
    setDocPathProvider(() => null);
    ignores.forget(documents.active.id);
  });
  it('Privacy explains what gets sent, in a dialog', async () => {
    await execute('assist.privacy');
    expect(ui.dialog).toBe('privacy');
  });
});

describe('Help', () => {
  it('opens the guide, the shortcut list and What’s new as dialogs', async () => {
    await execute('help.markdownGuide');
    expect(ui.dialog).toBe('guide');
    await execute('help.shortcuts');
    expect(ui.dialog).toBe('shortcuts');
    await execute('help.whatsNew');
    expect(ui.dialog).toBe('whatsnew');
  });
});

describe('non-portable syntax', () => {
  it('inserts the syntax without a bar or a remembered hint: the note is a Markdown suggestion on the text', async () => {
    mount('word', 0, 4);
    const before = patches.length;
    await execute('format.highlight');
    expect(ed!.getText()).toBe('==word==');
    expect(documents.bar).toBeNull();
    expect(patches.length).toBe(before);
    ed!.view.dispatch({ selection: { anchor: 2 } });
    await execute('format.superscript');
    expect(ed!.getText()).toContain('^');
    expect(documents.bar).toBeNull();
  });
  it('superscript and subscript insert their syntax', async () => {
    mount('x2', 0, 2);
    await execute('format.subscript');
    expect(ed!.getText()).toBe('~x2~');
  });
});

describe('Insert', () => {
  it('Table opens the grid picker without a size, and inserts with one', async () => {
    mount('');
    await execute('insert.table');
    expect(ui.popup?.kind).toBe('table');
    expect(ed!.getText()).toBe('');
    await execute('insert.table', { rows: 4, cols: 3 });
    expect(ed!.getText().split('\n')).toHaveLength(5);
  });
  it('Code block opens the language picker, and inserts the chosen language', async () => {
    mount('');
    await execute('insert.codeBlock');
    expect(ui.popup?.kind).toBe('codeLanguage');
    await execute('insert.codeBlock', 'python');
    expect(ed!.getText()).toBe('```python\n\n```');
  });
  it('Link to heading, Special character and Emoji open their popovers', async () => {
    mount('# A');
    for (const [id, kind] of [['insert.linkToHeading', 'headings'], ['insert.symbol', 'symbols'], ['insert.emoji', 'emoji']] as const) {
      ui.popup = null;
      await execute(id);
      expect((ui.popup as unknown as { kind?: string } | null)?.kind, id).toBe(kind);
    }
  });
  it('Image from URL asks for an address in an inline bar and only takes http and https', async () => {
    mount('');
    await execute('insert.imageUrl');
    const bar = ui.inputBar!;
    expect(bar.kind).toBe('imageUrl');
    expect(bar.validate?.({ url: 'javascript:alert(1)' })).toMatch(/http/);
    expect(bar.validate?.({ url: 'https://x.test/a.png' })).toBeNull();
    await bar.submit({ url: 'https://x.test/a.png' });
    expect(ed!.getText()).toBe('![](https://x.test/a.png)');
    expect(ui.inputBar).toBeNull();
  });
  it('Date and time insert the chosen format', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 5, 9, 7));
    mount('');
    await execute('insert.dateIso');
    expect(ed!.getText()).toBe('2026-12-05');
    vi.useRealTimers();
    expect(get('insert.dateLong')).toBeDefined();
    expect(get('insert.time')).toBeDefined();
  });
  it('Footnote, comment, details, math and Mermaid run through the registry', async () => {
    mount('text', 4);
    await execute('insert.footnote');
    expect(ed!.getText()).toBe('text[^1]\n\n[^1]: ');
    mount('');
    await execute('insert.mermaidFlowchart');
    expect(ed!.getText()).toContain('```mermaid\nflowchart TD');
    mount('');
    await execute('insert.mathBlock');
    expect(ed!.getText()).toBe('$$\n\n$$\n');
  });
  it('Callout wraps the selection as a GitHub alert', async () => {
    mount('careful', 0, 7);
    await execute('format.calloutWarning');
    expect(ed!.getText()).toBe('> [!WARNING]\n> careful');
  });
  it('is disabled while the document is locked or in Preview', () => {
    mount('x');
    ui.locked = true;
    for (const id of ['insert.table', 'insert.footnote', 'insert.emoji', 'insert.imageUrl', 'insert.toc', 'insert.frontMatter']) expect(enabled(id), id).toBe(false);
  });
});

describe('contextual commands', () => {
  const TABLE = 'intro\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\nafter';
  it('table commands work only with the caret in a table', async () => {
    mount(TABLE, 0);
    expect(enabled('table.insertRowBelow')).toBe(false);
    ed!.view.dispatch({ selection: { anchor: TABLE.indexOf('| 1 |') + 2 } });
    refreshContext(ed!);
    expect(enabled('table.insertRowBelow')).toBe(true);
    await execute('table.insertRowBelow');
    expect(ed!.getText()).toContain('|     |     |');
  });
  it('code commands know the fence', async () => {
    const doc = '```json\n{"a":1}\n```';
    mount(doc, 10);
    expect(enabled('code.formatJson')).toBe(true);
    await execute('code.formatJson');
    expect(ed!.getText()).toContain('"a": 1');
    await execute('code.language', 'js');
    expect(ed!.getText().startsWith('```js\n')).toBe(true);
  });
  it('Format JSON on text that is not JSON says so calmly and changes nothing, but not over another bar', async () => {
    const doc = '```json\n{"a":1,}\n```';
    mount(doc, 10);
    documents.bar = null;
    await execute('code.formatJson');
    expect(ed!.getText()).toBe(doc);
    expect((documents.bar as unknown as { message?: string } | null)?.message).toBe("This JSON couldn't be formatted. Nothing was changed.");
    documents.bar = { tone: 'error', message: 'Save failed' };
    await execute('code.formatJson');
    expect((documents.bar as unknown as { message?: string } | null)?.message).toBe('Save failed');
    documents.bar = null;
  });
  it('image and link commands open an inline bar', async () => {
    mount('![cat](a.png)', 4);
    await execute('image.editAlt');
    expect(ui.inputBar?.kind).toBe('imageAlt');
    expect(ui.inputBar?.fields[0]?.value).toBe('cat');
    await ui.inputBar!.submit({ alt: 'a cat' });
    expect(ed!.getText()).toBe('![a cat](a.png)');
    mount('see [docs](https://x.test) now', 7);
    await execute('link.edit');
    expect(ui.inputBar?.kind).toBe('linkEdit');
  });
  it('web links cannot be checked yet, relative ones can', () => {
    mount('[a](https://x.test) [b](notes.md)', 3);
    expect(enabled('link.check')).toBe(false);
    ed!.view.dispatch({ selection: { anchor: 24 } });
    refreshContext(ed!);
    expect(enabled('link.check')).toBe(true);
  });
  it('an anchor with a malformed percent escape is checked and opened as written, without throwing', async () => {
    mockIPC((cmd) => (cmd === 'render_markdown' ? { html: '', headings: [], hasMath: false, hasMermaid: false, frontMatter: null } : null));
    mount('[x](#100%) end', 3);
    refreshContext(ed!);
    documents.bar = null;
    await expect(execute('link.check')).resolves.toBe(true);
    expect((documents.bar as unknown as { message?: string } | null)?.message).toContain('#100%');
    documents.bar = null;
    await expect(execute('link.open')).resolves.toBe(true);
    expect((documents.bar as unknown as { message?: string } | null)?.message).toContain('#100%');
  });
});
