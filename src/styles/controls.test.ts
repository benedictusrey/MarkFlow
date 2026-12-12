import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// R117 and R120 as a scan of the sources: a control's edge is `--border-control`, text in a signal colour is its `-ink`,
// and text on an accent fill is `--text-on-accent`. The colour of a quiet divider stays `--border-subtle`.

const src = join(__dirname, '..');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const files = walk(src).filter((f) => /\.(svelte|css)$/.test(f) && !/tokens\.css$|forced\.css$/.test(f));

/** [file, selector, declaration] for every declaration of every rule in the file's CSS (comments removed). */
function declarations(file: string): Array<[string, string, string]> {
  const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Array<[string, string, string]> = [];
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) for (const d of m[2]!.split(';')) if (d.includes(':') && !m[1]!.includes('<')) out.push([file, m[1]!.trim().replace(/\s+/g, ' '), d.trim().replace(/\s+/g, ' ')]);
  return out;
}
const all = files.flatMap(declarations);
const CONTROL = /^(input|select|textarea|button)\b|(^|[ ,])button\b|\.cell\b|\.filter\b|\.small\b|^\.search\b|\.toggle\b|\.entry\b|\.leave-zen|\.mf-load-image|\.buttons button|^\.switch$|^\.card$/;

describe('colours of controls and text', () => {
  it('scans something', () => {
    expect(all.length).toBeGreaterThan(1000);
  });
  it('a control edge is --border-control, not --border-subtle', () => {
    const bad = all.filter(([f, sel, d]) => /^border(-color)?:/.test(d) && d.includes('var(--border-subtle)') && CONTROL.test(sel) && !/ModeSwitch|NewPage|prose\.css/.test(f) === true).map(([f, sel, d]) => `${f.slice(src.length)}: ${sel} { ${d} }`);
    expect(bad).toEqual([]);
    // Two that are controls although their selector is plain.
    expect(all.filter(([f, sel, d]) => /ModeSwitch|NewPage/.test(f) && /^(\.switch|\.card)$/.test(sel) && d.startsWith('border:') && d.includes('--border-subtle'))).toEqual([]);
  });
  it('the current item of a list is marked by more than a tint: a control border and aria-current', () => {
    const bad = all.filter(([, sel, d]) => /\.current$/.test(sel) && /^border-color:/.test(d) && !d.includes('var(--border-control)'));
    expect(bad).toEqual([]);
    expect(readFileSync(join(src, 'lib', 'shell', 'backstage', 'preferences', 'AiSection.svelte'), 'utf8')).toContain('aria-current');
  });
  it('every ::selection rule uses the tested --selection token', () => {
    const sel = all.filter(([, s]) => s.includes('::selection'));
    expect(sel.length).toBeGreaterThan(0);
    for (const [f, , d] of sel) if (/^background/.test(d)) expect(d, f).toContain('var(--selection)');
  });
  it('text in a signal colour uses its -ink', () => {
    const bad = all.filter(([, , d]) => /^color:\s*var\(--(signal-(teal|coral|amber)|brand-violet)\)/.test(d)).map(([f, sel, d]) => `${f.slice(src.length)}: ${sel} { ${d} }`);
    expect(bad).toEqual([]);
  });
  it('text on an accent fill uses --text-on-accent', () => {
    const bad: string[] = [];
    const bySelector = new Map<string, Array<[string, string]>>();
    for (const [f, sel, d] of all) bySelector.set(`${f}|${sel}`, [...(bySelector.get(`${f}|${sel}`) ?? []), [f, d]]);
    for (const [key, ds] of bySelector) {
      const onAccent = ds.some(([, d]) => /^background(-color)?:\s*var\(--accent\)$/.test(d));
      const color = ds.find(([, d]) => /^color:\s*var\(--(bg-[a-z]+|text-primary)\)$/.test(d));
      if (onAccent && color) bad.push(`${key.slice(src.length)}: ${color[1]}`);
    }
    expect(bad).toEqual([]);
  });
});
