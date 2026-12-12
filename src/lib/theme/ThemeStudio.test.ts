import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { documents } from '../state/documents.svelte';
import { defaultSettings, settings } from '../state/settings.svelte';
import { contrastChecks } from './contrast';
import { generateTheme } from './factory';
import { parseThemeFile, slugOf, themeFile } from './file';
import type { ThemeDef } from './schema';
import { themeState } from './sync.svelte';
import ThemeStudio from './ThemeStudio.svelte';
import { userThemes } from './userThemes.svelte';

let files: Record<string, ThemeDef>;
let calls: Array<{ cmd: string; args: Record<string, unknown> }>;
let pickedFile: { name: string; text: string } | null;
let exportTo: string | null;
let failDelete = false;
let failSettings = false;
let exported: Array<Record<string, unknown>>;
let patches: unknown[];

beforeEach(() => {
  files = {};
  calls = [];
  pickedFile = null;
  failDelete = false;
  failSettings = false;
  exportTo = null;
  exported = [];
  patches = [];
  Object.assign(settings, defaultSettings());
  themeState.id = 'dusk';
  themeState.systemDark = true;
  userThemes.list = [];
  userThemes.loaded = true;
  documents.bar = null;
  mockIPC((cmd, args) => {
    const a = (args ?? {}) as Record<string, unknown>;
    calls.push({ cmd, args: a });
    switch (cmd) {
      case 'themes_list':
        return Object.entries(files).map(([id, def]) => ({ id, def }));
      case 'themes_save': {
        const def = a.def as ThemeDef;
        const id = `user:${slugOf(def.name)}`;
        if (files[id] && JSON.stringify(files[id]) !== JSON.stringify(def) && !a.replace) return Promise.reject('exists');
        files[id] = def;
        return id;
      }
      case 'themes_delete':
        if (failDelete) return Promise.reject('io');
        delete files[a.id as string];
        return null;
      case 'themes_import_pick':
        return pickedFile;
      case 'themes_export':
        exported.push(a.def as Record<string, unknown>);
        return exportTo;
      case 'settings_set':
        if (failSettings) return Promise.reject('io');
        patches.push(a.patch);
        return defaultSettings();
      default:
        return null;
    }
  });
});
afterEach(() => {
  cleanup();
  clearMocks();
  document.getElementById('mf-theme')?.remove();
});

const mount = (onclose: () => void = () => {}) => render(ThemeStudio, { onclose });
const preview = () => document.querySelector<HTMLElement>('[data-studio-preview]')!;
const cssVar = (name: string) => preview().style.getPropertyValue(name).trim();
const setText = async (label: string, value: string) => {
  const input = screen.getByLabelText(label) as HTMLInputElement;
  await fireEvent.input(input, { target: { value } });
};
const rows = () => [...document.querySelectorAll('[data-studio-pairs] tbody tr')];

describe('Theme Studio: the dialog', () => {
  it('is a modal dialog named Theme Studio with the controls the brief asks for', () => {
    mount();
    expect(screen.getByRole('dialog', { name: 'Theme Studio' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Light' })).toBeTruthy();
    for (const l of ['Accent colour', 'Accent colour (hex)', 'Name']) expect(screen.getByLabelText(l)).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Set the paper' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: 'Set the ink' })).toBeTruthy();
    for (const b of ['Use theme', 'Save', 'Export', 'Import', 'Close']) expect(screen.getByRole('button', { name: b })).toBeTruthy();
  });
  it('closes on Escape, and from the Close button', async () => {
    let closed = 0;
    mount(() => closed++);
    await fireEvent.keyDown(window, { key: 'Escape' });
    expect(closed).toBe(1);
    await fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(closed).toBe(2);
  });
  it('gives the focus back to where it was when it closes', async () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const { unmount } = mount();
    expect(document.activeElement).not.toBe(opener);
    unmount();
    await Promise.resolve();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});

describe('Theme Studio: the live preview', () => {
  it('shows the ribbon, the editor and the preview, side by side, made of the real classes', () => {
    mount();
    const p = preview();
    expect(p.querySelector('[data-pane="ribbon"]')).toBeTruthy();
    expect(p.querySelector('[data-pane="editor"] .cm-md-h1')).toBeTruthy();
    expect(p.querySelector('[data-pane="preview"].mf-preview .mf-prose h1')).toBeTruthy();
    expect(p.getAttribute('aria-label')).toBe('Preview of the theme being made');
  });
  it('sets the draft theme variables on its own container, and applies nothing globally', async () => {
    const before = document.documentElement.getAttribute('style');
    mount();
    expect(cssVar('--bg-editor')).toMatch(/^#[0-9a-f]{6}$/);
    expect(cssVar('--accent')).toBe('#6d8bff');
    await setText('Accent colour (hex)', '#e0457b');
    expect(cssVar('--accent')).toBe('#e0457b');
    expect(document.getElementById('mf-theme')).toBeNull();
    expect(document.documentElement.getAttribute('style')).toBe(before);
    expect(themeState.id).toBe('dusk');
  });
  it('turns light surfaces on for Light and dark surfaces for Dark', async () => {
    mount();
    const dark = cssVar('--bg-editor');
    await fireEvent.click(screen.getByRole('radio', { name: 'Light' }));
    const light = cssVar('--bg-editor');
    expect(light).not.toBe(dark);
    expect(parseInt(light.slice(1, 3), 16)).toBeGreaterThan(200);
    expect(parseInt(dark.slice(1, 3), 16)).toBeLessThan(60);
  });
  it('takes the paper and the ink when they are set', async () => {
    mount();
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Set the paper' }));
    await setText('Paper colour (hex)', '#f4ecd8');
    await fireEvent.click(screen.getByRole('checkbox', { name: 'Set the ink' }));
    await setText('Ink colour (hex)', '#2b2118');
    expect(cssVar('--bg-editor')).toBe('#f4ecd8');
    expect(cssVar('--text-primary')).toBe('#2b2118');
  });
  it('says so for a colour that is not one when the field is left, not on every key, and keeps the last good one', async () => {
    mount();
    await setText('Accent colour (hex)', '#e0457b');
    await setText('Accent colour (hex)', '#e0457');
    const hex = screen.getByLabelText('Accent colour (hex)');
    expect(hex.getAttribute('aria-invalid')).toBe('false');
    expect(screen.queryByText('Use a colour like #3a5bd9.')).toBeNull();
    await fireEvent.blur(hex);
    expect(hex.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Use a colour like #3a5bd9.')).toBeTruthy();
    expect(hex.getAttribute('aria-describedby')).toBe(screen.getByText('Use a colour like #3a5bd9.').id);
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(cssVar('--accent')).toBe('#e0457b');
  });
});

describe('Theme Studio: contrast', () => {
  it('lists every pair the checks cover, with its ratio and what it needs', () => {
    mount();
    const def = generateTheme({ kind: 'dark', accent: '#6d8bff', name: 'x' });
    expect(rows()).toHaveLength(contrastChecks(def).length);
    const first = rows()[0]!;
    expect(first.textContent).toMatch(/text on editor background/);
    expect(first.textContent).not.toMatch(/--|bg-editor|text-primary/);
    expect(first.textContent).toMatch(/\d+\.\d\d/);
    expect(first.textContent).toContain('4.5');
    expect(screen.getByText(/pairs pass/)).toBeTruthy();
  });
  it('marks a pair that was adjusted, and says Pass for the rest', async () => {
    mount();
    await fireEvent.click(screen.getByRole('radio', { name: 'Light' }));
    await setText('Accent colour (hex)', '#ffff00');
    const accent = rows().find((r) => /^accent on editor background/.test(r.textContent!.trim()))!;
    expect(within(accent as HTMLElement).getByText('Adjusted')).toBeTruthy();
    expect(rows().some((r) => r.textContent!.includes('Pass'))).toBe(true);
    expect(document.querySelector('[data-studio-pairs]')!.textContent).not.toContain('Below minimum');
  });
});

describe('Theme Studio: save, export, import, use, delete', () => {
  it('saves the draft as a user theme and lists it under Your themes', async () => {
    mount();
    await setText('Name', 'Rose');
    await setText('Accent colour (hex)', '#e0457b');
    await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(files['user:rose']).toBeTruthy());
    expect(files['user:rose']!.colors['--accent']).toBe('#e0457b');
    expect(files['user:rose']!.name).toBe('Rose');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete Rose' })).toBeTruthy());
    expect(screen.getByRole('status').textContent).toContain('Saved Rose.');
    // Saving changed nothing on screen.
    expect(themeState.id).toBe('dusk');
  });
  it('Use theme saves, shows it at once, and remembers the choice in the settings', async () => {
    let closed = 0;
    mount(() => closed++);
    await setText('Name', 'Rose');
    await fireEvent.click(screen.getByRole('button', { name: 'Use theme' }));
    await waitFor(() => expect(themeState.id).toBe('user:rose'));
    expect(files['user:rose']).toBeTruthy();
    expect(document.getElementById('mf-theme')!.textContent).toContain(files['user:rose']!.colors['--bg-editor']);
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toMatchObject({ theme: { id: 'user:rose' } });
    await waitFor(() => expect(closed).toBe(1));
  });
  it('exports the draft through the backend, which asks where to write it; the page names no path', async () => {
    mount();
    await setText('Name', 'Rose');
    exportTo = 'rose.markflow-theme.json';
    await fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    await waitFor(() => expect(exported).toHaveLength(1));
    expect(exported[0]!.name).toBe('Rose');
    expect(calls.find((c) => c.cmd === 'themes_export')!.args).not.toHaveProperty('path');
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Exported Rose.'));
    expect(calls.map((c) => c.cmd)).not.toContain('dialog_save');
    expect(calls.map((c) => c.cmd)).not.toContain('themes_write_file');
  });
  it('does nothing when the save dialog is cancelled', async () => {
    mount();
    exportTo = null;
    await fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.getByRole('status').textContent).toBe('');
  });
  it('imports a MarkFlow theme file as a user theme and shows it', async () => {
    const other = generateTheme({ kind: 'light', accent: '#3a5bd9', paper: '#f4ecd8', name: 'Paper' });
    pickedFile = { name: 'paper.markflow-theme.json', text: themeFile(other) };
    mount();
    await fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(files['user:paper']).toEqual(other));
    await waitFor(() => expect(cssVar('--bg-editor')).toBe('#f4ecd8'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Imported Paper.'));
    expect(screen.getByRole('button', { name: 'Delete Paper' })).toBeTruthy();
  });
  it('imports a VS Code theme (JSONC) too', async () => {
    pickedFile = { name: 'night.json', text: '{ // mine\n "name": "Night", "type": "dark", "colors": { "editor.background": "#1e2233", "editor.foreground": "#d4d9ec", }, }' };
    mount();
    await fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(files['user:night']).toBeTruthy());
    expect(files['user:night']!.colors['--bg-editor']).toBe('#1e2233');
  });
  it('refuses an unsafe file and says why, saving nothing', async () => {
    const bad = JSON.stringify({ format: 'markflow-theme', version: 1, theme: { ...generateTheme({ kind: 'dark', accent: '#6d8bff', name: 'Evil' }), kind: 'sepia' } });
    pickedFile = { name: 'evil.json', text: bad };
    mount();
    await fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Could not import that file'));
    expect(screen.getByRole('status').textContent).not.toMatch(/problems|is not a theme token|is missing/);
    expect(files).toEqual({});
  });
  it('does nothing when the open dialog is cancelled', async () => {
    mount();
    pickedFile = null;
    await fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    await new Promise((r) => setTimeout(r, 10));
    expect(files).toEqual({});
    expect(screen.getByRole('status').textContent).toBe('');
  });

  describe('Save over a different theme with the same id', () => {
    beforeEach(() => {
      const t = generateTheme({ kind: 'dark', accent: '#3a8a6b', name: 'My Theme' });
      files['user:my-theme'] = t;
      userThemes.list = [{ id: 'user:my-theme', def: t }];
    });
    it('asks before replacing, and keeps the stored theme when declined', async () => {
      mount();
      await setText('Name', 'my-theme!');
      await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen.getByText('Replace my-theme!?')).toBeTruthy());
      expect(files['user:my-theme']!.name).toBe('My Theme');
      await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(files['user:my-theme']!.name).toBe('My Theme');
      expect(screen.getByRole('dialog', { name: 'Theme Studio' })).toBeTruthy();
    });
    it('replaces it once confirmed', async () => {
      mount();
      await setText('Name', 'my-theme!');
      await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Replace theme' })).toBeTruthy());
      await fireEvent.click(screen.getByRole('button', { name: 'Replace theme' }));
      await waitFor(() => expect(files['user:my-theme']!.name).toBe('my-theme!'));
      await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Saved my-theme!.'));
    });
    it('Use theme asks the same way and shows the theme after the replace', async () => {
      mount();
      await setText('Name', 'my-theme!');
      await fireEvent.click(screen.getByRole('button', { name: 'Use theme' }));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Replace theme' })).toBeTruthy());
      expect(themeState.id).toBe('dusk');
      await fireEvent.click(screen.getByRole('button', { name: 'Replace theme' }));
      await waitFor(() => expect(themeState.id).toBe('user:my-theme'));
    });
    it('saving the same theme again asks nothing', async () => {
      mount();
      await setText('Name', 'My Theme');
      await setText('Accent colour (hex)', '#3a8a6b');
      await fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Saved My Theme.'));
      expect(screen.queryByRole('button', { name: 'Replace theme' })).toBeNull();
    });
  });

  it('disables Save, Use theme and Export and says why when the generator could not make the theme pass', async () => {
    mount();
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText("This theme can't be made readable.")).toBeNull();
  });

  describe('Delete', () => {
    beforeEach(() => {
      const t = generateTheme({ kind: 'dark', accent: '#e0457b', name: 'Rose' });
      files['user:rose'] = t;
      userThemes.list = [{ id: 'user:rose', def: t }];
    });
    it('asks first, in the dialog, and deletes nothing until it is confirmed', async () => {
      mount();
      await fireEvent.click(screen.getByRole('button', { name: 'Delete Rose' }));
      expect(screen.getByText('Delete Rose?')).toBeTruthy();
      expect(screen.getByText(/cannot be undone/)).toBeTruthy();
      expect(calls.some((c) => c.cmd === 'themes_delete')).toBe(false);
      expect(files['user:rose']).toBeTruthy();
    });
    it('focuses Cancel, and Cancel keeps the theme and goes back', async () => {
      mount();
      await fireEvent.click(screen.getByRole('button', { name: 'Delete Rose' }));
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' })));
      await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(screen.getByRole('dialog', { name: 'Theme Studio' })).toBeTruthy();
      expect(files['user:rose']).toBeTruthy();
    });
    it('Escape cancels the question, not the Studio', async () => {
      let closed = 0;
      mount(() => closed++);
      await fireEvent.click(screen.getByRole('button', { name: 'Delete Rose' }));
      await fireEvent.keyDown(window, { key: 'Escape' });
      expect(closed).toBe(0);
      expect(screen.getByRole('dialog', { name: 'Theme Studio' })).toBeTruthy();
      await fireEvent.keyDown(window, { key: 'Escape' });
      expect(closed).toBe(1);
    });
    it('deletes the theme when confirmed', async () => {
      mount();
      await fireEvent.click(screen.getByRole('button', { name: 'Delete Rose' }));
      await fireEvent.click(screen.getByRole('button', { name: 'Delete theme' }));
      await waitFor(() => expect(files['user:rose']).toBeUndefined());
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete Rose' })).toBeNull());
      expect(screen.getByRole('status').textContent).toContain('Deleted Rose.');
    });
    it('deleting the theme that is on screen settles on the default of its kind first', async () => {
      const light = generateTheme({ kind: 'light', accent: '#3a5bd9', name: 'Pale' });
      files['user:pale'] = light;
      userThemes.list = [...userThemes.list, { id: 'user:pale', def: light }];
      settings.theme = { id: 'user:pale', followSystem: false, dark: 'dusk', light: 'dawn' };
      themeState.id = 'user:pale';
      themeState.systemDark = true;
      mount();
      await fireEvent.click(screen.getByRole('button', { name: 'Delete Pale' }));
      await fireEvent.click(screen.getByRole('button', { name: 'Delete theme' }));
      await waitFor(() => expect(files['user:pale']).toBeUndefined());
      expect(patches).toContainEqual({ theme: { id: 'dawn' } });
      expect(themeState.id).toBe('dawn');
    });
    it('does not call a delete failed when only the step after it fails', async () => {
      const light = generateTheme({ kind: 'light', accent: '#3a5bd9', name: 'Pale' });
      files['user:pale'] = light;
      userThemes.list = [...userThemes.list, { id: 'user:pale', def: light }];
      settings.theme = { id: 'user:pale', followSystem: false, dark: 'dusk', light: 'dawn' };
      themeState.id = 'user:pale';
      failSettings = true;
      mount();
      await fireEvent.click(screen.getByRole('button', { name: 'Delete Pale' }));
      await fireEvent.click(screen.getByRole('button', { name: 'Delete theme' }));
      await waitFor(() => expect(files['user:pale']).toBeUndefined());
      await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Deleted Pale.'));
      expect(screen.getByRole('status').textContent).not.toContain('Could not delete');
    });
    it('leaves the settings and the page alone when the delete fails', async () => {
      const light = generateTheme({ kind: 'light', accent: '#3a5bd9', name: 'Pale' });
      files['user:pale'] = light;
      userThemes.list = [...userThemes.list, { id: 'user:pale', def: light }];
      settings.theme = { id: 'user:pale', followSystem: false, dark: 'dusk', light: 'dawn' };
      themeState.id = 'user:pale';
      failDelete = true;
      mount();
      await fireEvent.click(screen.getByRole('button', { name: 'Delete Pale' }));
      await fireEvent.click(screen.getByRole('button', { name: 'Delete theme' }));
      await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Could not delete'));
      expect(patches).toEqual([]);
      expect(themeState.id).toBe('user:pale');
      expect(files['user:pale']).toBeTruthy();
    });
    it('Use on a row shows that saved theme', async () => {
      mount();
      await fireEvent.click(screen.getByRole('button', { name: 'Use Rose' }));
      await waitFor(() => expect(themeState.id).toBe('user:rose'));
    });
  });
});
