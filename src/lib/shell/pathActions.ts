// What the tab menu and the Explorer menu do with a path.
import { writeText } from '@tauri-apps/plugin-clipboard-manager';
import { notify } from '../commands/builtin/util';
import { t } from '../i18n/t';
import { pathReveal } from '../ipc/api';
import { basename } from '../state/documents.svelte';
import { workspace } from '../state/workspace.svelte';
import type { MenuItem } from './Menu.svelte';

/** `path` as seen from the open folder, with forward slashes as links use them; null when it lies elsewhere. */
export function relativePath(path: string, root: string | null = workspace.root): string | null {
  if (!root) return null;
  const p = path.replace(/\\/g, '/');
  const r = root.replace(/\\/g, '/').replace(/\/+$/, '') + '/';
  return p.toLowerCase().startsWith(r.toLowerCase()) ? p.slice(r.length) : null;
}

const copy = (text: string) => void writeText(text).then(() => notify(t('path.copied')));

export function pathItems(path: string | null): MenuItem[] {
  const relative = path && relativePath(path);
  return [
    { label: t('path.copy'), disabled: !path, run: () => copy(path!) },
    { label: t('path.copyRelative'), disabled: !relative, run: () => copy(relative!) },
    { label: t('path.reveal'), disabled: !path, run: () => void pathReveal(path!).catch(() => notify(t('path.revealFailed', { name: basename(path!) }), 'error')) },
  ];
}
