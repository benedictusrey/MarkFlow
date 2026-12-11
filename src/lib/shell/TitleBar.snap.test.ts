import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { documents } from '../state/documents.svelte';
import { defaultSettings, settings } from '../state/settings.svelte';
import { ALT_SUPPRESS_MS, isAltSuppressed, noteSyntheticAlt } from './altGuard';
import TitleBar from './TitleBar.svelte';

let calls: string[];
let build: number;
let flyoutOn: boolean;
let focused: boolean;

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
    await tick();
  }
};
const maximise = () => document.querySelector<HTMLButtonElement>('.controls button:nth-child(2)')!;
const snaps = () => calls.filter((c) => c === 'plugin:decorum|show_snap_overlay').length;
const rest = async (ms = 700) => {
  await fireEvent.mouseEnter(maximise());
  await vi.advanceTimersByTimeAsync(ms);
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  vi.setSystemTime(10_000);
  calls = [];
  build = 22621;
  flyoutOn = true;
  focused = true;
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
  mockWindows('main');
  mockIPC((cmd) => {
    calls.push(cmd);
    if (cmd === 'windows_11_build') return build;
    if (cmd === 'snap_flyout_enabled') return flyoutOn;
    if (cmd === 'plugin:window|is_maximized') return false;
    return null;
  });
  documents.reset();
  Object.assign(settings, defaultSettings());
  noteSyntheticAlt(-ALT_SUPPRESS_MS);
  render(TitleBar);
  await settle();
});
afterEach(() => {
  cleanup();
  clearMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('Snap Layouts hover', () => {
  it('shows the flyout after the pointer rests on maximise in the focused window, without taking the focus', async () => {
    await rest();
    expect(snaps()).toBe(1);
    expect(calls.some((c) => c.includes('set_focus'))).toBe(false);
    expect(isAltSuppressed()).toBe(true);
  });

  it('does nothing when the window is not the focused one', async () => {
    focused = false;
    await rest();
    expect(snaps()).toBe(0);
  });

  it('does nothing if the window lost the focus before the timer fired', async () => {
    await fireEvent.mouseEnter(maximise());
    await vi.advanceTimersByTimeAsync(300);
    focused = false;
    await vi.advanceTimersByTimeAsync(400);
    expect(snaps()).toBe(0);
  });

  it('does nothing if the pointer left before the timer fired', async () => {
    await fireEvent.mouseEnter(maximise());
    await vi.advanceTimersByTimeAsync(300);
    await fireEvent.mouseLeave(maximise());
    await vi.advanceTimersByTimeAsync(700);
    expect(snaps()).toBe(0);
  });

  it('does nothing while a modifier key is held', async () => {
    await fireEvent.keyDown(window, { key: 'Control', ctrlKey: true });
    await rest();
    expect(snaps()).toBe(0);
    await fireEvent.keyUp(window, { key: 'Control', ctrlKey: false });
    await fireEvent.mouseLeave(maximise());
    await rest();
    expect(snaps()).toBe(1);
  });

  it('does nothing if a modifier goes down while waiting', async () => {
    await fireEvent.mouseEnter(maximise());
    await vi.advanceTimersByTimeAsync(300);
    await fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    await vi.advanceTimersByTimeAsync(400);
    expect(snaps()).toBe(0);
  });

  it('waits 1.5 s between calls, so a repeat hover cannot close the flyout again', async () => {
    await rest();
    await fireEvent.mouseLeave(maximise());
    await vi.advanceTimersByTimeAsync(300);
    await rest();
    expect(snaps()).toBe(1);
    await fireEvent.mouseLeave(maximise());
    await vi.advanceTimersByTimeAsync(1500);
    await rest();
    expect(snaps()).toBe(2);
  });

  it('is off when Windows has the flyout turned off', async () => {
    cleanup();
    flyoutOn = false;
    render(TitleBar);
    await settle();
    await rest();
    expect(snaps()).toBe(0);
  });

  it('looks at the Windows setting again when the window gets the focus', async () => {
    flyoutOn = false;
    window.dispatchEvent(new Event('focus'));
    await settle();
    await rest();
    expect(snaps()).toBe(0);
    flyoutOn = true;
    window.dispatchEvent(new Event('focus'));
    await settle();
    await rest();
    expect(snaps()).toBe(1);
  });

  it('is off when the setting is off, and before Windows 11', async () => {
    settings.appearance.snapHover = false;
    await rest();
    expect(snaps()).toBe(0);
    settings.appearance.snapHover = true;
    cleanup();
    build = 0;
    render(TitleBar);
    await settle();
    await fireEvent.mouseLeave(maximise());
    await rest();
    expect(snaps()).toBe(0);
  });

  it('a click cancels the pending flyout', async () => {
    await fireEvent.mouseEnter(maximise());
    await vi.advanceTimersByTimeAsync(300);
    await fireEvent.click(maximise());
    await vi.advanceTimersByTimeAsync(700);
    expect(snaps()).toBe(0);
  });
});
