import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { BUILTIN_THEMES } from './builtin';
import { generateTheme } from './factory';
import { MAX_THEME_BYTES, parseThemeFile, slugOf, themeFile } from './file';
import { importThemeText, readThemeImport } from './importTheme';
import { effectiveThemeId, isKnownTheme, pickThemePatch, themeDefById } from './select';
import { deleteUserTheme, loadUserThemes, saveUserTheme, userThemes } from './userThemes.svelte';
import type { ThemeDef } from './schema';

const mine = generateTheme({ kind: 'dark', accent: '#e0457b', name: 'Rose' });

describe('the .markflow-theme.json file', () => {
  it('is {format, version, theme}', () => {
    const f = JSON.parse(themeFile(mine));
    expect(Object.keys(f)).toEqual(['format', 'version', 'theme']);
    expect(f.format).toBe('markflow-theme');
    expect(f.version).toBe(1);
    expect(f.theme).toEqual(mine);
  });
  it('round-trips losslessly: every built-in and a generated theme', () => {
    for (const def of [mine, ...BUILTIN_THEMES.map((t) => t.def)]) expect(parseThemeFile(themeFile(def))).toEqual(def);
  });
  it('is byte-stable: export, import, export gives the same text', () => {
    expect(themeFile(parseThemeFile(themeFile(mine)))).toBe(themeFile(mine));
  });
  it('refuses a file that is not ours', () => {
    expect(() => parseThemeFile('nope')).toThrow();
    expect(() => parseThemeFile('{}')).toThrow();
    expect(() => parseThemeFile(JSON.stringify({ format: 'other', version: 1, theme: mine }))).toThrow();
    expect(() => parseThemeFile(JSON.stringify({ format: 'markflow-theme', version: 2, theme: mine }))).toThrow();
  });
  it('refuses a theme with a missing token or an unsafe value', () => {
    const bad: ThemeDef = { ...mine, colors: { ...mine.colors, '--accent': 'red; } body { display: none' } };
    expect(() => parseThemeFile(JSON.stringify({ format: 'markflow-theme', version: 1, theme: bad }))).toThrow(/--accent/);
    const { ['--accent']: _a, ...rest } = mine.colors;
    expect(() => parseThemeFile(JSON.stringify({ format: 'markflow-theme', version: 1, theme: { ...mine, colors: rest } }))).toThrow();
    for (const v of ['url(https://x)', 'a/*b*/', '@import', 'x{y}']) {
      const t2 = { ...mine, syntax: { ...mine.syntax, '--md-link': v } };
      expect(() => parseThemeFile(JSON.stringify({ format: 'markflow-theme', version: 1, theme: t2 }))).toThrow();
    }
  });
  it('refuses a file over 1 MB', () => {
    expect(MAX_THEME_BYTES).toBe(1024 * 1024);
    expect(() => parseThemeFile(' '.repeat(MAX_THEME_BYTES + 1))).toThrow(/large/i);
  });
  it('tells a MarkFlow file from a VS Code theme', () => {
    expect(readThemeImport(themeFile(mine))).toEqual(mine);
    const vs = readThemeImport('{ // c\n "name": "V", "type": "light", "colors": {"editor.background": "#ffffff",},}');
    expect(vs.name).toBe('V');
    expect(vs.colors['--bg-editor']).toBe('#ffffff');
  });
});

describe('slugOf', () => {
  it('makes a safe short id part', () => {
    expect(slugOf('My Theme!')).toBe('my-theme');
    expect(slugOf('  --A  b--  ')).toBe('a-b');
    expect(slugOf('Ünï')).toBe('n');
    expect(slugOf('???')).toBe('theme');
    expect(slugOf('x'.repeat(100))).toHaveLength(48);
  });
});

describe('user themes', () => {
  let files: Record<string, ThemeDef>;
  let calls: string[];
  beforeEach(() => {
    files = {};
    calls = [];
    userThemes.list = [];
    userThemes.loaded = false;
    mockIPC((cmd, args) => {
      calls.push(cmd);
      const a = args as { def?: ThemeDef; id?: string };
      if (cmd === 'themes_list') return Object.entries(files).map(([id, def]) => ({ id, def }));
      if (cmd === 'themes_save') {
        const id = `user:${slugOf(a.def!.name)}`;
        files[id] = a.def!;
        return id;
      }
      if (cmd === 'themes_delete') {
        delete files[a.id!];
        return null;
      }
      throw new Error(`unexpected ${cmd}`);
    });
  });
  afterEach(() => clearMocks());

  it('loads the list, and says when it has', async () => {
    files['user:rose'] = mine;
    expect(userThemes.loaded).toBe(false);
    await loadUserThemes();
    expect(userThemes.loaded).toBe(true);
    expect(userThemes.list.map((x) => x.id)).toEqual(['user:rose']);
  });
  it('counts as loaded even when the list cannot be read', async () => {
    mockIPC(() => {
      throw 'no';
    });
    await loadUserThemes();
    expect(userThemes.loaded).toBe(true);
    expect(userThemes.list).toEqual([]);
  });
  it('lists themes with their keys in the schema order, whatever order the file had', async () => {
    const reversed = { ...mine, colors: Object.fromEntries(Object.entries(mine.colors).reverse()) } as ThemeDef;
    files['user:rose'] = reversed;
    await loadUserThemes();
    expect(themeFile(userThemes.list[0]!.def)).toBe(themeFile(mine));
  });
  it('drops an entry that is not a theme', async () => {
    files['user:ok'] = mine;
    files['user:bad'] = { ...mine, kind: 'sepia' as never };
    await loadUserThemes();
    expect(userThemes.list.map((x) => x.id)).toEqual(['user:ok']);
  });
  it('saves, then knows the theme: known, its definition, and a pick', async () => {
    const id = await saveUserTheme(mine);
    expect(id).toBe('user:rose');
    expect(isKnownTheme(id)).toBe(true);
    expect(themeDefById(id)).toEqual(mine);
    const sys = { id: 'dusk', followSystem: false, dark: 'dusk', light: 'dawn' };
    expect(pickThemePatch(id, sys, true)!.patch).toEqual({ theme: { id } });
    expect(isKnownTheme('user:nothing')).toBe(false);
  });
  it('refuses to save an invalid theme without asking the backend', async () => {
    await expect(saveUserTheme({ ...mine, kind: 'sepia' as never })).rejects.toThrow();
    expect(calls).not.toContain('themes_save');
  });
  it('falls back to the default of the system kind when the chosen user theme is gone', async () => {
    const theme = { id: 'user:gone', followSystem: false, dark: 'dusk', light: 'dawn' };
    expect(effectiveThemeId(theme, true)).toBe('dusk');
    expect(effectiveThemeId(theme, false)).toBe('dawn');
    const follow = { id: 'dusk', followSystem: true, dark: 'user:gone', light: 'user:gone' };
    expect(effectiveThemeId(follow, true)).toBe('dusk');
    expect(effectiveThemeId(follow, false)).toBe('dawn');
    await saveUserTheme({ ...mine, name: 'Gone' });
    expect(effectiveThemeId(theme, true)).toBe('user:gone');
  });
  it('keeps an unknown built-in id on Dusk as before', () => {
    expect(effectiveThemeId({ id: 'nope', followSystem: false, dark: 'dusk', light: 'dawn' }, false)).toBe('dusk');
  });
  it('deletes, and the theme is unknown again', async () => {
    const id = await saveUserTheme(mine);
    await deleteUserTheme(id);
    expect(isKnownTheme(id)).toBe(false);
    expect(userThemes.list).toEqual([]);
  });
  it('lists user themes after nothing but themselves, sorted by name', async () => {
    await saveUserTheme({ ...mine, name: 'Zed' });
    await saveUserTheme({ ...mine, name: 'Alpha' });
    expect(userThemes.list.map((x) => x.def.name)).toEqual(['Alpha', 'Zed']);
  });
  it('import saves a MarkFlow file as a user theme, and never overwrites a different theme of the same name', async () => {
    const first = await importThemeText(themeFile(mine));
    expect(first).toBe('user:rose');
    const other = { ...mine, colors: { ...mine.colors, '--accent': '#00aa88' } };
    const second = await importThemeText(themeFile(other));
    expect(second).toBe('user:rose-2');
    expect(userThemes.list.find((x) => x.id === 'user:rose-2')!.def.name).toBe('Rose 2');
    expect(userThemes.list.find((x) => x.id === 'user:rose')!.def).toEqual(mine);
  });
  it('importing the same theme again changes nothing', async () => {
    await importThemeText(themeFile(mine));
    const again = await importThemeText(themeFile(mine));
    expect(again).toBe('user:rose');
    expect(userThemes.list).toHaveLength(1);
  });
  it('import refuses an unsafe file and saves nothing', async () => {
    const bad = JSON.stringify({ format: 'markflow-theme', version: 1, theme: { ...mine, preview: { ...mine.preview, '--prose-link': 'url(x)' } } });
    await expect(importThemeText(bad)).rejects.toThrow();
    expect(calls).not.toContain('themes_save');
  });
});
