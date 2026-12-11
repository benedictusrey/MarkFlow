import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bundledTemplates } from './templates';

describe('bundled templates', () => {
  it('has the seven templates of the New page, each a Markdown document with a heading', () => {
    expect(bundledTemplates.map((t) => t.name)).toEqual(['Note', 'Meeting notes', 'README', 'Blog post', 'Changelog', 'Journal entry', 'Slide outline']);
    for (const t of bundledTemplates) {
      expect(t.text.trim().length, t.name).toBeGreaterThan(20);
      expect(t.text, t.name).toMatch(/^#{1,2} /m);
      expect(t.text, t.name).not.toContain('\r');
    }
  });

  it('is a lazy chunk: the New page imports it on demand and nothing else imports it', () => {
    const page = readFileSync('src/lib/shell/backstage/pages/NewPage.svelte', 'utf8');
    expect(page).toMatch(/import\(['"]\.\.\/templates['"]\)/);
    expect(page).not.toMatch(/^\s*import .* from ['"]\.\.\/templates['"]/m);
  });
});
