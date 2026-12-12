import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { cleanup, render } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setActiveEditor } from '../editor/active';
import type { EditorHandle } from '../editor/createEditor';
import { ui, openDialog } from '../state/ui.svelte';
import ThemeStudio from '../theme/ThemeStudio.svelte';
import GuideDialog from './dialogs/GuideDialog.svelte';
import ShortcutsDialog from './dialogs/ShortcutsDialog.svelte';
import WhatsNewDialog from './dialogs/WhatsNewDialog.svelte';

beforeEach(() => {
  mockIPC(() => null);
  ui.dialog = null;
});
afterEach(() => {
  cleanup();
  clearMocks();
  setActiveEditor(null);
  document.body.innerHTML = '';
});

const opener = () => {
  const b = document.createElement('button');
  b.textContent = 'open';
  document.body.append(b);
  b.focus();
  return b;
};

// The page goes inert (and so loses the focus) the moment a dialog is asked for, before its lazy chunk is up: the
// dialog frame then only sees the body. `openDialog` noted the element at the time of asking.
const cases: Array<[string, typeof GuideDialog | typeof ThemeStudio, 'guide' | 'shortcuts' | 'whatsnew' | 'themeStudio']> = [
  ['the Markdown guide', GuideDialog, 'guide'],
  ['the shortcuts', ShortcutsDialog, 'shortcuts'],
  ['what is new', WhatsNewDialog, 'whatsnew'],
  ['the Theme Studio', ThemeStudio, 'themeStudio'],
];

describe('focus returns to what opened a dialog', () => {
  for (const [label, Component, kind] of cases) {
    it(`for ${label}, though the page was blurred before it mounted`, async () => {
      const b = opener();
      openDialog(kind);
      expect(ui.dialog).toBe(kind);
      b.blur();
      const { unmount } = render(Component as never, { props: { onclose: () => {} } } as never);
      unmount();
      await Promise.resolve();
      await Promise.resolve();
      expect(document.activeElement).toBe(b);
    });
  }

  it('does not let an opener that was inert get the focus: the page is not usable then, so the editor is', async () => {
    const focused: string[] = [];
    setActiveEditor({ focus: () => focused.push('editor') } as unknown as EditorHandle);
    const holder = document.createElement('div');
    holder.setAttribute('inert', '');
    const b = document.createElement('button');
    holder.append(b);
    document.body.append(holder);
    openDialog('guide');
    const { unmount } = render(GuideDialog, { props: { onclose: () => {} } });
    unmount();
    await Promise.resolve();
    await Promise.resolve();
    expect(focused).toEqual(['editor']);
  });

  it('falls back to the editor when the opener is gone (a Preferences button, once the backstage closed)', async () => {
    const focused: string[] = [];
    setActiveEditor({ focus: () => focused.push('editor') } as unknown as EditorHandle);
    const b = opener();
    openDialog('themeStudio');
    b.remove();
    const { unmount } = render(ThemeStudio, { props: { onclose: () => {} } });
    unmount();
    await Promise.resolve();
    await Promise.resolve();
    expect(focused).toEqual(['editor']);
  });

  it('uses the element focused when the dialog mounted when no one asked through openDialog', async () => {
    const b = opener();
    const { unmount } = render(GuideDialog, { props: { onclose: () => {} } });
    expect(document.activeElement).not.toBe(b);
    unmount();
    await Promise.resolve();
    expect(document.activeElement).toBe(b);
  });
});
