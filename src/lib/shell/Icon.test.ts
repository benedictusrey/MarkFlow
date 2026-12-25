import { cleanup, render } from '@testing-library/svelte';
import { afterEach, expect, it, vi } from 'vitest';
import Icon from './Icon.svelte';
import { icons, lazyIconNames } from './icons';

afterEach(cleanup);
const name = [...lazyIconNames].find((n) => !icons[n])!;

// The ribbon measures its groups in the frame a tab opens: icons that came a frame later were not counted.
it('an icon that is still loading holds its place, and once loaded it is there at once', async () => {
  const first = render(Icon, { name, size: 24 });
  const place = first.container.querySelector<HTMLElement>('.mf-icon');
  expect(place?.style.inlineSize).toBe('24px');
  await vi.waitFor(() => expect(first.container.querySelector('svg')).not.toBeNull(), { timeout: 15_000 });
  expect(render(Icon, { name }).container.querySelector('svg')).not.toBeNull();
}, 20_000);

it('an unknown name draws nothing', () => {
  expect(render(Icon, { name: 'no-such-icon' }).container.querySelector('*')).toBeNull();
});
