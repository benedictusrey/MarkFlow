import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../../i18n/en.json';

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'template-files' ? [] : sources(path);
    return /\.(svelte|ts)$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

describe('backstage strings', () => {
  it('every literal t() key used by the backstage exists in en.json', () => {
    const missing: string[] = [];
    for (const file of sources('src/lib/shell/backstage')) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/\bt\(\s*(?:\w[\w.]*\s*\?\s*)?'([^']+)'(?:\s*:\s*'([^']+)')?/g)) {
        for (const key of [m[1], m[2]]) if (key && !(key in en)) missing.push(`${file}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('has a name for every page', () => {
    for (const id of ['new', 'open', 'save', 'export', 'print', 'properties', 'history', 'preferences', 'about', 'close']) expect(`backstage.page.${id}` in en).toBe(true);
  });
});
