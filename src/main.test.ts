import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/svelte';
import App from './App.svelte';

describe('App shell', () => {
  it('renders a focused document area', () => {
    const { getByRole } = render(App);
    expect(document.activeElement).toBe(getByRole('textbox'));
  });
});
