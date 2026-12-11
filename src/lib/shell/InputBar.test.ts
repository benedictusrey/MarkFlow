import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ui } from '../state/ui.svelte';
import InputBar from './InputBar.svelte';

afterEach(() => {
  cleanup();
  ui.inputBar = null;
});
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('InputBar', () => {
  const spec = (over: Partial<NonNullable<typeof ui.inputBar>> = {}) => ({
    kind: 'imageUrl',
    title: 'Image from URL',
    submitLabel: 'Insert',
    fields: [{ id: 'url', label: 'Address', value: '', placeholder: 'https://' }],
    validate: (v: Record<string, string>) => (/^https?:\/\//.test(v.url ?? '') ? null : 'Use an address that starts with http:// or https://.'),
    submit: vi.fn(),
    ...over,
  });

  it('shows the fields and submits their values on Enter when valid', async () => {
    const s = spec();
    ui.inputBar = s;
    render(InputBar);
    const box = screen.getByLabelText('Address') as HTMLInputElement;
    expect(document.activeElement).toBe(box);
    await fireEvent.input(box, { target: { value: 'https://x.test/a.png' } });
    await fireEvent.keyDown(box, { key: 'Enter' });
    await settle();
    expect(s.submit).toHaveBeenCalledWith({ url: 'https://x.test/a.png' });
    expect(ui.inputBar).toBeNull();
  });

  it('says what is wrong and keeps the bar open when the value is not valid', async () => {
    const s = spec();
    ui.inputBar = s;
    render(InputBar);
    const box = screen.getByLabelText('Address');
    await fireEvent.input(box, { target: { value: 'javascript:alert(1)' } });
    await fireEvent.keyDown(box, { key: 'Enter' });
    expect(screen.getByRole('alert').textContent).toContain('http://');
    expect(s.submit).not.toHaveBeenCalled();
    expect(ui.inputBar).not.toBeNull();
  });

  it('Escape closes it and the button submits', async () => {
    ui.inputBar = spec({ validate: undefined });
    render(InputBar);
    await fireEvent.keyDown(screen.getByLabelText('Address'), { key: 'Escape' });
    expect(ui.inputBar).toBeNull();
    const s = spec({ validate: undefined });
    ui.inputBar = s;
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: 'Insert' }));
    await settle();
    expect(s.submit).toHaveBeenCalled();
  });
});
