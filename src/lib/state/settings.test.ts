import { afterEach, describe, expect, it } from 'vitest';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { defaultSettings, loadSettings, settings, update } from './settings.svelte';

afterEach(() => clearMocks());

describe('settings store', () => {
  it('loadSettings fills state from settings_get', async () => {
    mockIPC((cmd) => {
      expect(cmd).toBe('settings_get');
      return { ...defaultSettings(), theme: { id: 'dawn', followSystem: false } };
    });
    await loadSettings();
    expect(settings.theme.id).toBe('dawn');
  });

  it('update sends the patch and replaces state with the returned settings', async () => {
    let seen: unknown;
    mockIPC((cmd, args) => {
      expect(cmd).toBe('settings_set');
      seen = (args as { patch: unknown }).patch;
      return { ...defaultSettings(), editor: { ...defaultSettings().editor, fontSize: 22 } };
    });
    await update({ editor: { fontSize: 22 } });
    expect(seen).toEqual({ editor: { fontSize: 22 } });
    expect(settings.editor.fontSize).toBe(22);
    expect(settings.editor.lineHeight).toBe(1.65);
  });
});

describe('settings store errors', () => {
  it('rejects update and leaves state unchanged when settings_set fails', async () => {
    const before = JSON.stringify(settings);
    mockIPC(() => {
      throw 'settings JSON error: invalid type';
    });
    await expect(update({ editor: { fontSize: 'x' } })).rejects.toBeTruthy();
    expect(JSON.stringify(settings)).toBe(before);
  });
});
