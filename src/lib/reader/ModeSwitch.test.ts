import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import ModeSwitch from './ModeSwitch.svelte';
import { setMode, ui } from '../state/ui.svelte';

const radios = () => [...document.querySelectorAll<HTMLElement>('[role="radio"]')];
const pill = () => document.querySelector<HTMLElement>('.pill')!;

beforeEach(() => {
  ui.mode = 'markdown';
  ui.instant = false;
});
afterEach(cleanup);

describe('ModeSwitch', () => {
  it('is a radiogroup of two radios with a roving tabindex', () => {
    render(ModeSwitch);
    expect(document.querySelector('[role="radiogroup"]')).not.toBeNull();
    const [md, pv] = radios();
    expect(md!.getAttribute('aria-checked')).toBe('true');
    expect(pv!.getAttribute('aria-checked')).toBe('false');
    expect(md!.tabIndex).toBe(0);
    expect(pv!.tabIndex).toBe(-1);
  });

  it('moves and selects with the arrow keys, Home and End', async () => {
    render(ModeSwitch);
    const [md, pv] = radios();
    md!.focus();
    await fireEvent.keyDown(md!, { key: 'ArrowRight' });
    expect(ui.mode).toBe('preview');
    expect(pv!.getAttribute('aria-checked')).toBe('true');
    expect(md!.getAttribute('aria-checked')).toBe('false');
    expect(document.activeElement).toBe(pv);
    expect(pv!.tabIndex).toBe(0);
    await fireEvent.keyDown(pv!, { key: 'ArrowLeft' });
    expect(ui.mode).toBe('markdown');
    await fireEvent.keyDown(md!, { key: 'End' });
    expect(ui.mode).toBe('preview');
    await fireEvent.keyDown(pv!, { key: 'Home' });
    expect(ui.mode).toBe('markdown');
    expect(document.activeElement).toBe(md);
  });

  it('selects on click', async () => {
    render(ModeSwitch);
    await fireEvent.click(radios()[1]!);
    expect(ui.mode).toBe('preview');
  });

  it('slides the pill by one segment width per index', async () => {
    render(ModeSwitch);
    expect(pill().style.transform).toBe('translateX(0%)');
    setMode('preview');
    await tick();
    expect(pill().style.transform).toBe('translateX(100%)');
  });

  it('animates for a click and not for the shortcut', async () => {
    render(ModeSwitch);
    await fireEvent.click(radios()[1]!);
    expect(pill().classList.contains('instant')).toBe(false);
    setMode('markdown', { instant: true });
    await tick();
    expect(pill().classList.contains('instant')).toBe(true);
  });

  it('names each segment with its shortcut', () => {
    render(ModeSwitch);
    expect(radios()[0]!.getAttribute('aria-label')).toBe('Markdown');
    expect(radios()[1]!.getAttribute('aria-label')).toBe('Preview');
  });

  it('can be disabled', async () => {
    render(ModeSwitch, { disabled: true });
    radios()[1]!.click();
    expect(ui.mode).toBe('markdown');
    expect(radios()[0]!.hasAttribute('disabled')).toBe(true);
  });
});
