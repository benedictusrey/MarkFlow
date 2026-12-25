import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
import { effectiveKeys, setKeyOverrides } from '../../../commands/keymap';
import { register } from '../../../commands/registry';
import { documents } from '../../../state/documents.svelte';
import { loadSettings, settings } from '../../../state/settings.svelte';
import { initSettingsFile, isSettingsFile, noteSettingsFile, reloadAfterSave, validateSettingsWrite } from '../../../state/settingsFile';
import { backstage } from '../backstageState.svelte';
import PreferencesPage from '../pages/PreferencesPage.svelte';
import { mockBackend, settle } from '../testSupport';
import AdvancedSection from './AdvancedSection.svelte';
import KeyboardSection from './KeyboardSection.svelte';
import { registerPreferencesSection } from './registry.svelte';

const offs: Array<() => void> = [];
const cmd = (id: string, title: string, keys?: string[]) => offs.push(register({ id, title, keys, run: () => {} }));

beforeEach(() => {
  documents.reset();
  backstage.open = true;
  backstage.section = 'general';
  setKeyOverrides({});
});
afterEach(() => {
  cleanup();
  offs.splice(0).forEach((off) => off());
  clearMocks();
  setKeyOverrides({});
  backstage.open = false;
});

const press = (el: Element, init: KeyboardEventInit) => fireEvent.keyDown(el, init);
const ctrl = (letter: string, extra: KeyboardEventInit = {}): KeyboardEventInit => ({ key: letter, code: `Key${letter.toUpperCase()}`, ctrlKey: true, ...extra });

describe('Preferences page', () => {
  it('lists the sections in order, including ones other tasks register, and shows the one picked', async () => {
    mockBackend();
    const Later = (() => {}) as never;
    offs.push(registerPreferencesSection({ id: 'later', title: 'Later task', order: 95, component: Later }));
    render(PreferencesPage);
    await settle();
    const names = within(screen.getByRole('list', { name: 'Preferences sections' })).getAllByRole('button').map((b) => b.textContent);
    expect(names).toEqual(['General', 'Editor', 'Preview', 'Suggestions', 'AI providers', 'Appearance', 'Files and saving', 'Keyboard shortcuts', 'Advanced', 'Later task']);
    expect(screen.getByRole('heading', { level: 3, name: 'General' })).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Editor' }));
    expect(screen.getByRole('heading', { level: 3, name: 'Editor' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editor' }).getAttribute('aria-current')).toBe('true');
  });

  it('every control writes through settings.update at once, with no Apply button', async () => {
    const calls = mockBackend();
    render(PreferencesPage);
    await settle();
    expect(screen.queryByRole('button', { name: /apply/i })).toBeNull();
    await fireEvent.click(screen.getByRole('radio', { name: 'Auto-hide' }));
    await settle();
    expect(calls.of('settings_set').at(-1)).toEqual({ patch: { ui: { ribbonMode: 'autoHide' } } });
    expect(settings.ui.ribbonMode).toBe('autoHide');
    await fireEvent.click(screen.getByRole('checkbox', { name: /Follow system/ }));
    await settle();
    expect(calls.of('settings_set').at(-1)).toEqual({ patch: { theme: { followSystem: false } } });

    await fireEvent.click(screen.getByRole('button', { name: 'Editor' }));
    const size = screen.getByRole('spinbutton', { name: /^Font size/ }) as HTMLInputElement;
    await fireEvent.input(size, { target: { value: '19' } });
    await fireEvent.change(size);
    await settle();
    expect(calls.of('settings_set').at(-1)).toEqual({ patch: { editor: { fontSize: 19 } } });
    // Outside its limits it is not written.
    await fireEvent.input(size, { target: { value: '400' } });
    await fireEvent.change(size);
    await settle();
    expect(settings.editor.fontSize).toBe(19);
    expect(size.value).toBe('19');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Line numbers' }));
    await settle();
    expect(settings.editor.lineNumbers).toBe(true);

    await fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    await fireEvent.click(screen.getByRole('radio', { name: 'Serif' }));
    await fireEvent.click(screen.getByRole('checkbox', { name: /^Load images from the web/ }));
    await settle();
    expect(settings.preview).toMatchObject({ font: 'serif', remoteImages: false });

    await fireEvent.click(screen.getByRole('button', { name: 'Appearance' }));
    await fireEvent.click(screen.getByRole('checkbox', { name: /^Mica backdrop/ }));
    await settle();
    expect(settings.appearance.mica).toBe(false);
  });

  it('Appearance has a button that opens the Theme Studio', async () => {
    mockBackend();
    let opened = 0;
    offs.push(register({ id: 'view.themeStudio', title: 'Theme Studio', run: () => void opened++ }));
    backstage.section = 'appearance';
    render(PreferencesPage);
    await settle();
    expect(screen.getByText('Make a theme from one accent colour, or bring one in from VS Code.')).toBeTruthy();
    await fireEvent.click(screen.getByRole('button', { name: 'Open Theme Studio' }));
    expect(opened).toBe(1);
  });

  it('Files and saving offers no control it cannot honour', async () => {
    mockBackend();
    backstage.section = 'files';
    render(PreferencesPage);
    await settle();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    // AutoSave: off, after a pause, on leaving.
    expect(screen.queryAllByRole('radio')).toHaveLength(3);
    expect((screen.getByRole('radio', { name: 'Off' }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText('Unsaved work is kept')).toBeTruthy();
    expect(screen.getByText(/After 5 seconds without typing/)).toBeTruthy();
    expect(screen.getByText(/for 30 days, up to 50 per file/)).toBeTruthy();
    expect(screen.getByText('Pasted and dropped images')).toBeTruthy();
    expect(screen.getByText(/assets folder beside the document/)).toBeTruthy();
  });

  it('F9: Files and saving sets the image file name pattern, and an empty box puts the default back', async () => {
    const calls = mockBackend();
    backstage.section = 'files';
    render(PreferencesPage);
    await settle();
    const box = screen.getByRole('textbox', { name: 'Image file names' }) as HTMLInputElement;
    expect(box.value).toBe('<doc-name>-<yyyyMMdd-HHmmss>.png');
    await fireEvent.change(box, { target: { value: 'shot-<HHmmss>' } });
    await settle();
    expect(calls.of('settings_set').at(-1)).toEqual({ patch: { files: { imageName: 'shot-<HHmmss>' } } });
    await fireEvent.change(box, { target: { value: '   ' } });
    await settle();
    expect(calls.of('settings_set').at(-1)).toEqual({ patch: { files: { imageName: null } } });
  });

  it('edits the Quick Access Toolbar: add from the list, reorder, remove', async () => {
    const calls = mockBackend();
    cmd('t.alpha', 'Alpha action');
    cmd('t.beta', 'Beta action');
    cmd('file.save', 'Save');
    cmd('edit.undo', 'Undo');
    cmd('edit.redo', 'Redo');
    render(PreferencesPage);
    await settle();
    const toolbar = () => within(screen.getByRole('list', { name: 'Quick Access Toolbar' })).getAllByRole('listitem').map((li) => li.querySelector('.title')?.textContent);
    expect(toolbar()).toEqual(['Save', 'Undo', 'Redo']);
    await fireEvent.input(screen.getByRole('searchbox', { name: 'Search commands to add' }), { target: { value: 'beta' } });
    const available = within(screen.getByRole('list', { name: 'Commands you can add' }));
    expect(available.getAllByRole('listitem')).toHaveLength(1);
    await fireEvent.click(screen.getByRole('button', { name: 'Add Beta action to the toolbar' }));
    await settle();
    expect(calls.of('settings_set').at(-1)).toEqual({ patch: { ui: { qat: ['file.save', 'edit.undo', 'edit.redo', 't.beta'] } } });
    await fireEvent.click(screen.getByRole('button', { name: 'Move Beta action up' }));
    await settle();
    expect(toolbar()).toEqual(['Save', 'Undo', 'Beta action', 'Redo']);
    await fireEvent.click(screen.getByRole('button', { name: 'Remove Undo from the toolbar' }));
    await settle();
    expect(toolbar()).toEqual(['Save', 'Beta action', 'Redo']);
    expect((screen.getByRole('button', { name: 'Move Save up' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('Keyboard shortcuts', () => {
  beforeEach(() => {
    cmd('t.alpha', 'Alpha action', ['Mod-k']);
    cmd('t.beta', 'Beta action');
  });

  it('lists every command with its shortcut, and filters', async () => {
    mockBackend();
    render(KeyboardSection);
    expect(screen.getByText('Ctrl+K')).toBeTruthy();
    await fireEvent.input(screen.getByRole('searchbox', { name: 'Search commands and shortcuts' }), { target: { value: 'ctrl+k' } });
    expect(within(screen.getByRole('list', { name: 'Keyboard shortcuts' })).getAllByRole('listitem')).toHaveLength(1);
  });

  it('rebinds by pressing a chord: written to the settings and live at once', async () => {
    const calls = mockBackend();
    render(KeyboardSection);
    await fireEvent.click(screen.getByRole('button', { name: 'Change the shortcut for Beta action' }));
    const field = screen.getByRole('textbox', { name: /Press the new shortcut for Beta action/ });
    expect(document.activeElement).toBe(field);
    await press(field, { key: 'Control', code: 'ControlLeft', ctrlKey: true });
    expect(calls.of('settings_set')).toHaveLength(0);
    await press(field, ctrl('j'));
    await settle();
    expect(calls.of('settings_set').at(-1)).toEqual({ patch: { keys: { overrides: { 't.beta': ['Mod-j'] } } } });
    expect(effectiveKeys('t.beta')).toEqual(['Mod-j']);
    expect(screen.getByText('Ctrl+J')).toBeTruthy();
  });

  it('names both commands when the chord is taken, and takes it only when asked', async () => {
    const calls = mockBackend();
    render(KeyboardSection);
    await fireEvent.click(screen.getByRole('button', { name: 'Change the shortcut for Beta action' }));
    await press(screen.getByRole('textbox', { name: /Press the new shortcut/ }), ctrl('k'));
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Ctrl+K is already used by Alpha action. Use it for Beta action as well?');
    expect(calls.of('settings_set')).toHaveLength(0);
    expect(effectiveKeys('t.beta')).toEqual([]);
    await fireEvent.click(screen.getByRole('button', { name: 'Use it anyway' }));
    await settle();
    expect(effectiveKeys('t.beta')).toEqual(['Mod-k']);
    expect(settings.keys.overrides).toEqual({ 't.beta': ['Mod-k'] });
    // Both rows say they share it.
    expect(screen.getAllByText(/Ctrl\+K is also used by/)).toHaveLength(2);
  });

  it('Esc cancels the capture without leaving the page, and a plain letter asks for Ctrl or Alt', async () => {
    const calls = mockBackend();
    render(KeyboardSection);
    await fireEvent.click(screen.getByRole('button', { name: 'Change the shortcut for Beta action' }));
    const field = screen.getByRole('textbox', { name: /Press the new shortcut/ });
    await press(field, { key: 'q', code: 'KeyQ' });
    expect(screen.getByText(/Hold Ctrl or Alt/)).toBeTruthy();
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    field.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    await settle();
    expect(screen.queryByRole('textbox', { name: /Press the new shortcut/ })).toBeNull();
    expect(calls.of('settings_set')).toHaveLength(0);
  });

  it('removes a shortcut, and resets a changed one to its default', async () => {
    mockBackend();
    render(KeyboardSection);
    await fireEvent.click(screen.getByRole('button', { name: 'Remove the shortcut for Alpha action' }));
    await settle();
    expect(effectiveKeys('t.alpha')).toEqual([]);
    expect(settings.keys.overrides['t.alpha']).toEqual([]);
    await fireEvent.click(screen.getByRole('button', { name: 'Reset the shortcut for Alpha action to its default' }));
    await settle();
    expect(effectiveKeys('t.alpha')).toEqual(['Mod-k']);
    expect(settings.keys.overrides).toEqual({});
  });

  it('assigning a command its own default drops the override, so the file keeps only real changes', async () => {
    const calls = mockBackend();
    render(KeyboardSection);
    await fireEvent.click(screen.getByRole('button', { name: 'Change the shortcut for Alpha action' }));
    await press(screen.getByRole('textbox', { name: /Press the new shortcut/ }), ctrl('k'));
    await settle();
    expect(calls.of('settings_set').at(-1)).toEqual({ patch: { keys: { overrides: { 't.alpha': null } } } });
  });

  it('applies the saved overrides when the settings load', async () => {
    mockBackend({}, { keys: { overrides: { 't.beta': ['Mod-Alt-b'] } } });
    await loadSettings();
    expect(effectiveKeys('t.beta')).toEqual(['Mod-Alt-b']);
  });
});

describe('Advanced', () => {
  it('Open settings.json opens it as a document tab and steps aside', async () => {
    mockBackend({
      settings_issues: () => [],
      settings_path: () => 'C:\\cfg\\MarkFlow\\settings.json',
      doc_open: () => ({ path: 'C:\\cfg\\MarkFlow\\settings.json', text: '{}', encoding: 'utf-8', bom: false, eol: 'lf', mixedEol: false, lossy: false, mtime: 1 }),
      recent_add: () => null,
    });
    render(AdvancedSection);
    await settle();
    expect(screen.queryByRole('alert')).toBeNull();
    await fireEvent.click(screen.getByRole('button', { name: /Open settings.json/ }));
    await settle();
    expect(documents.active.path).toBe('C:\\cfg\\MarkFlow\\settings.json');
    expect(isSettingsFile('c:/cfg/markflow/settings.json')).toBe(true);
    expect(backstage.open).toBe(false);
  });

  it('names a section that is not valid and says the defaults are in use for it', async () => {
    mockBackend({ settings_issues: () => ['editor', 'ui'] });
    render(AdvancedSection);
    await settle();
    expect(screen.getByRole('alert').textContent).toContain('The editor, ui settings in settings.json aren\'t valid, so MarkFlow is using the defaults for those sections.');
  });

  it('says so when the whole file is not JSON', async () => {
    mockBackend({ settings_issues: () => ['json'] });
    render(AdvancedSection);
    await settle();
    expect(screen.getByRole('alert').textContent).toContain("isn't valid JSON");
  });
});

describe('saving the settings.json tab', () => {
  const file = 'C:\\cfg\\MarkFlow\\settings.json';

  it('loads the settings again, and says so calmly when a section is not valid', async () => {
    const calls = mockBackend({ settings_issues: () => ['ui'], doc_save: () => ({ mtime: 2, size: 2 }), recent_add: () => null });
    noteSettingsFile(file);
    documents.afterSave = (doc) => void reloadAfterSave(doc);
    Object.assign(documents.active, { path: file, name: 'settings.json' });
    expect(await documents.save(documents.active.id)).toBe(true);
    await settle();
    expect(calls.of('settings_get')).toHaveLength(1);
    expect(documents.bar?.tone).toBe('warning');
    expect(documents.bar?.message).toBe("The ui settings in settings.json aren't valid, so MarkFlow is using the defaults for that section. Fix it and save the file again.");
    documents.afterSave = null;
  });

  it('refuses to write text that is not a JSON object: the file is untouched, the tab stays edited, and the bar says why', async () => {
    const calls = mockBackend({ settings_issues: () => [], doc_save: () => ({ mtime: 2, size: 2 }), recent_add: () => null });
    noteSettingsFile(file);
    documents.afterSave = (doc) => void reloadAfterSave(doc);
    documents.validateWrite = validateSettingsWrite;
    Object.assign(documents.active, { path: file, name: 'settings.json' });
    for (const bad of ['{ "editor": ', '[1, 2]', 'null', ' ']) {
      documents.setText(documents.active.id, bad);
      expect(await documents.save(documents.active.id)).toBe(false);
      await settle();
      expect(calls.of('doc_save'), bad).toHaveLength(0);
      expect(calls.of('settings_get')).toHaveLength(0);
      expect(documents.isDirty(documents.active.id)).toBe(true);
      expect(documents.bar?.conflictDocId).toBeUndefined();
      expect(documents.bar?.tone).toBe('error');
      expect(documents.bar?.message).toMatch(/^settings\.json (isn't valid JSON: .+\. Nothing was saved\.|must hold one JSON object)/);
    }
    documents.setText(documents.active.id, '{ "editor": ');
    await documents.save(documents.active.id);
    expect(documents.bar?.message).toContain("settings.json isn't valid JSON: ");
    expect(documents.bar?.message).toContain('Nothing was saved.');
    documents.afterSave = null;
    documents.validateWrite = null;
  });

  it('saves valid JSON and loads it, however the document was opened', async () => {
    const calls = mockBackend({
      settings_path: () => file,
      settings_issues: () => [],
      doc_read: () => ({ text: '{}', encoding: 'utf-8', bom: false, eol: 'lf', lossy: false, mtime: 1, size: 2 }),
      doc_save: () => ({ mtime: 2, size: 2 }),
      recent_add: () => null,
    });
    await initSettingsFile();
    expect(isSettingsFile(file.toUpperCase().replace(/\\/g, '/'))).toBe(true);
    documents.afterSave = (doc) => void reloadAfterSave(doc);
    documents.validateWrite = validateSettingsWrite;
    Object.assign(documents.active, { path: file, name: 'settings.json' });
    documents.setText(documents.active.id, '{ nope');
    expect(await documents.save(documents.active.id)).toBe(false);
    expect(calls.of('doc_save')).toHaveLength(0);
    documents.setText(documents.active.id, '{ "editor": {} }');
    expect(await documents.save(documents.active.id)).toBe(true);
    await settle();
    expect(calls.of('settings_get')).toHaveLength(1);
    documents.afterSave = null;
    documents.validateWrite = null;
  });

  it('opened through documents.open, a save is validated and reloaded; Save as and Save a copy onto it are refused too', async () => {
    const text = '{}';
    const calls = mockBackend({
      settings_path: () => file,
      settings_issues: () => [],
      doc_open: (a) => ({ path: a.path, text, encoding: 'utf-8', bom: false, eol: 'lf', lossy: false, mixedEol: false, mtime: 1 }),
      doc_save: () => ({ mtime: 2, size: 2 }),
      dialog_save: () => file,
      recent_add: () => null,
    });
    await initSettingsFile();
    documents.afterSave = (doc) => void reloadAfterSave(doc);
    documents.validateWrite = validateSettingsWrite;
    const id = await documents.open(file.toLowerCase());
    expect(id).not.toBeNull();
    documents.setText(id!, '{ nope');
    expect(await documents.save(id!)).toBe(false);
    expect(calls.of('doc_save')).toHaveLength(0);
    expect(documents.isDirty(id!)).toBe(true);
    expect(documents.bar?.message).toContain("isn't valid JSON");
    documents.setText(id!, '{ "editor": {} }');
    expect(await documents.save(id!)).toBe(true);
    await settle();
    expect(calls.of('doc_save')).toHaveLength(1);
    expect(calls.of('settings_get')).toHaveLength(1);
    documents.afterSave = null;
    documents.validateWrite = null;
  });

  it('Save as and Save a copy onto settings.json, which is open in no tab, write nothing and give the JSON refusal', async () => {
    const calls = mockBackend({ settings_path: () => file, dialog_save: () => file, doc_save: () => ({ mtime: 2, size: 2 }), recent_add: () => null });
    await initSettingsFile();
    documents.validateWrite = validateSettingsWrite;
    try {
      const other = documents.newUntitled();
      documents.setText(other, 'not json');
      for (const run of [() => documents.saveCopy(other), () => documents.saveAs(other)]) {
        documents.bar = null;
        expect(await run()).toBe(false);
        expect(calls.of('doc_save')).toHaveLength(0);
        const message = (): string | undefined => documents.bar?.message;
        expect(message()).toBe(validateSettingsWrite(file, 'not json'));
        expect(message()).toMatch(/^settings\.json isn't valid JSON: .+ Nothing was saved\./);
        expect(documents.list.find((d) => d.id === other)!.path).toBeNull();
      }
    } finally {
      documents.validateWrite = null;
    }
  });

  it('recognises the settings path however it is spelled', () => {
    noteSettingsFile('C:\\cfg\\MarkFlow\\settings.json');
    for (const p of ['c:/CFG/markflow/settings.json', '\\\\?\\C:\\cfg\\MarkFlow\\settings.json', 'C:\\cfg\\\\MarkFlow//settings.json', 'C:\\cfg\\x\\..\\MarkFlow\\.\\settings.json']) {
      expect(isSettingsFile(p), p).toBe(true);
    }
    for (const p of ['C:\\cfg\\MarkFlow\\settings.json.bak', 'C:\\cfg\\..\\MarkFlow\\settings.json', 'D:\\cfg\\MarkFlow\\settings.json']) expect(isSettingsFile(p), p).toBe(false);
  });

  it('keeps the drive or the UNC share as the root when comparing settings paths', () => {
    noteSettingsFile('\\\\server\\share\\x\\settings.json');
    for (const p of ['//SERVER/Share/x/settings.json', '\\\\server\\share\\\\x\\.\\settings.json', '\\\\server\\share\\y\\..\\x\\settings.json', '\\\\?\\UNC\\server\\share\\x\\settings.json', '\\\\server\\share\\..\\x\\settings.json']) {
      expect(isSettingsFile(p), p).toBe(true);
    }
    for (const p of ['\\\\server\\other\\x\\settings.json', '\\\\other\\share\\x\\settings.json', 'C:\\server\\share\\x\\settings.json', 'unc\\server\\share\\x\\settings.json']) expect(isSettingsFile(p), p).toBe(false);
    noteSettingsFile('\\\\server\\MarkFlow\\settings.json');
    expect(isSettingsFile('\\\\server\\share\\..\\MarkFlow\\settings.json')).toBe(false);
    noteSettingsFile('C:\\x');
    expect(isSettingsFile('C:\\..\\x')).toBe(true);
    expect(isSettingsFile('c:/x')).toBe(true);
    expect(isSettingsFile('D:\\x')).toBe(false);
    expect(isSettingsFile('D:\\..\\C:\\x')).toBe(false);
  });

  it('leaves every other document alone', async () => {
    const calls = mockBackend({ settings_issues: () => [], doc_save: () => ({ mtime: 2, size: 2 }), recent_add: () => null });
    noteSettingsFile(file);
    documents.afterSave = (doc) => void reloadAfterSave(doc);
    Object.assign(documents.active, { path: 'C:\\docs\\a.md', name: 'a.md' });
    await documents.save(documents.active.id);
    await settle();
    expect(calls.of('settings_get')).toHaveLength(0);
    expect(documents.bar).toBeNull();
    documents.afterSave = null;
  });
});
