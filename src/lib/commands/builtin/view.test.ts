import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runEditorCommand, setActiveEditor } from '../../editor/active';
import { toggleInline } from '../../editor/mdCommands';
import { createEditor, type EditorHandle } from '../../editor/createEditor';
import { takeOpener } from '../../theme/studioOpener';
import { backstage } from '../../shell/backstage/backstageState.svelte';
import { ui } from '../../state/ui.svelte';
import { effectiveKeys } from '../keymap';
import { all, execute, get } from '../registry';
import { registerEditCommands } from './edit';
import { registerFormatCommands } from './format';
import { registerInsertCommands } from './insert';
import { registerViewCommands } from './view';

Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect();

let offs: Array<() => void>;
let host: HTMLElement;
let ed: EditorHandle | undefined;

beforeEach(() => {
  mockIPC(() => null);
  ui.mode = 'markdown';
  ui.split = false;
  ui.locked = false;
  offs = [registerViewCommands(), registerFormatCommands(), registerInsertCommands(), registerEditCommands()];
  host = document.createElement('div');
  document.body.append(host);
});
afterEach(() => {
  setActiveEditor(null);
  ed?.destroy();
  ed = undefined;
  host.remove();
  offs.forEach((off) => off());
  clearMocks();
});

describe('Theme Studio command', () => {
  it('is enabled (no longer one of the later commands) and opens the Studio dialog', async () => {
    const cmd = get('view.themeStudio')!;
    expect(cmd).toBeDefined();
    expect(cmd.enabled?.({} as never) ?? true).toBe(true);
    ui.dialog = null;
    expect(await execute('view.themeStudio')).toBe(true);
    expect(ui.dialog).toBe('themeStudio');
    ui.dialog = null;
  });
  it('remembers the button that opened it, for the focus to go back to', async () => {
    const b = document.createElement('button');
    document.body.append(b);
    b.focus();
    await execute('view.themeStudio');
    expect(takeOpener()).toBe(b);
    expect(takeOpener()).toBeNull();
    b.remove();
    ui.dialog = null;
  });
  it('closes the File backstage first, so the Studio is not behind it', async () => {
    backstage.open = true;
    await execute('view.themeStudio');
    expect(backstage.open).toBe(false);
    expect(ui.dialog).toBe('themeStudio');
    ui.dialog = null;
  });
});

describe('view commands', () => {
  it('registers the mode, split, lock and ribbon commands with their shortcuts', () => {
    expect(effectiveKeys('view.toggleMode')).toEqual(['Mod-e']);
    expect(effectiveKeys('view.split')).toEqual(['Mod-\\']);
    expect(effectiveKeys('view.lock')).toEqual([]);
    expect(effectiveKeys('view.toggleRibbon')).toEqual(['Mod-F1']);
    for (const id of ['view.toggleMode', 'view.split', 'view.lock', 'view.toggleRibbon']) expect(get(id), id).toBeDefined();
  });

  it('the shortcut starts the mode switch without sliding, a plain run slides', async () => {
    await execute('view.toggleMode', undefined, 'shortcut');
    expect(ui.mode).toBe('preview');
    expect(ui.source).toBe('shortcut');
    expect(ui.instant).toBe(true);
    await execute('view.toggleMode');
    expect(ui.source).toBe('pointer');
    expect(ui.instant).toBe(false);
  });

  it('toggles the mode and reports it as checked', async () => {
    const cmd = get('view.toggleMode')!;
    expect(cmd.checked?.({ platform: 'win' })).toBe(false);
    await execute('view.toggleMode');
    expect(ui.mode).toBe('preview');
    expect(cmd.checked?.({ platform: 'win' })).toBe(true);
    await execute('view.toggleMode');
    expect(ui.mode).toBe('markdown');
  });

  it('toggles split', async () => {
    await execute('view.split');
    expect(ui.split).toBe(true);
    expect(get('view.split')!.checked?.({ platform: 'win' })).toBe(true);
    await execute('view.split');
    expect(ui.split).toBe(false);
  });

  it('lock makes the editor read-only and disables format commands, unlock restores them', async () => {
    ed = createEditor(host, 'hello', { docId: 'd' });
    ed.view.dispatch({ selection: { anchor: 0, head: 5 } });
    setActiveEditor(ed);
    expect(await execute('format.bold')).toBe(true);
    expect(ed.getText()).toBe('**hello**');

    ed.setOptions({ readOnly: true });
    ui.locked = true;
    expect(ed.view.state.readOnly).toBe(true);
    expect(ed.view.contentDOM.getAttribute('contenteditable')).toBe('false');
    expect(await execute('format.italic')).toBe(false);
    expect(ed.getText()).toBe('**hello**');

    ed.setOptions({ readOnly: false });
    expect(ed.view.state.readOnly).toBe(false);
    expect(ed.view.contentDOM.getAttribute('contenteditable')).toBe('true');
  });

  it('in Preview the hidden editor takes no edits from any command, in split it does again', async () => {
    ed = createEditor(host, 'hello', { docId: 'd' });
    ed.view.dispatch({ selection: { anchor: 0, head: 5 } });
    setActiveEditor(ed);
    ui.mode = 'preview';
    for (const id of ['format.bold', 'format.italic', 'format.code', 'insert.link', 'insert.table', 'insert.codeBlock', 'insert.horizontalRule', 'edit.pastePlain']) {
      expect(get(id)?.enabled?.({ platform: 'win' }) ?? true, id).toBe(false);
    }
    expect(await execute('format.bold')).toBe(false);
    expect(await execute('insert.table')).toBe(false);
    expect(runEditorCommand(toggleInline('**'))).toBe(false);
    expect(ed.getText()).toBe('hello');
    ui.split = true;
    expect(await execute('format.bold')).toBe(true);
    expect(ed.getText()).toBe('**hello**');
  });

  it('the lock command flips ui.locked and reports checked', async () => {
    await execute('view.lock');
    expect(ui.locked).toBe(true);
    expect(get('view.lock')!.checked?.({ platform: 'win' })).toBe(true);
    await execute('view.lock');
    expect(ui.locked).toBe(false);
  });

  it('keeps the lock across a document switch', () => {
    ed = createEditor(host, 'a', { docId: 'a' });
    ed.setOptions({ readOnly: true });
    ed.setDocument('b', 'b text');
    expect(ed.view.state.readOnly).toBe(true);
    ed.setDocument('a', 'a');
    expect(ed.view.state.readOnly).toBe(true);
    ed.setOptions({ readOnly: false });
    ed.setDocument('b', 'b text');
    expect(ed.view.state.readOnly).toBe(false);
  });
});
