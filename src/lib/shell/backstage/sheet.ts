// The first lines of a document as the small sheets of the File pages draw them: plain text and what kind of line it is.

export type SheetKind = 'h1' | 'h2' | 'h3' | 'li' | 'quote' | 'code' | 'p' | 'gap';
export interface SheetLine {
  kind: SheetKind;
  text: string;
}

/** Characters read from the start: more than a sheet can show, whatever the size of the document. */
const READ = 6000;

const plain = (s: string): string =>
  s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|~~|==|`)(.*?)\1/g, '$2')
    .replace(/\$+([^$]+)\$+/g, '$1')
    .replace(/(^|\W)[*_](\S.*?)[*_](?=\W|$)/g, '$1$2')
    .trim();

export function sheetLines(text: string, max = 40): SheetLine[] {
  const out: SheetLine[] = [];
  const head = text.slice(0, READ).replace(/\r\n?/g, '\n').replace(/^---\n[\s\S]*?\n---(\n|$)/, '');
  let fence = false;
  for (const raw of head.split('\n')) {
    if (out.length >= max) break;
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      continue;
    }
    if (fence) {
      out.push({ kind: 'code', text: raw });
      continue;
    }
    const line = raw.trim();
    if (!line) {
      if (out.length && out.at(-1)!.kind !== 'gap') out.push({ kind: 'gap', text: '' });
      continue;
    }
    // The rule under a table's head, and the lines a formula block opens and closes with, say nothing on a sheet.
    if (/^(\|?[\s:]*-+[\s:]*)+\|[\s:|-]*$/.test(line) || line === '$$') continue;
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    const li = /^(?:[-*+]|\d+[.)])(?:\s+\[[ xX]\])?(?:\s+(.*)|$)/.exec(line);
    const quote = /^>\s?(.*)$/.exec(line);
    if (h) out.push({ kind: `h${Math.min(3, h[1]!.length)}` as SheetKind, text: plain(h[2]!) });
    else if (li) out.push({ kind: 'li', text: plain(li[1] ?? '') });
    else if (quote) out.push({ kind: 'quote', text: plain(quote[1]!.replace(/^\[!(\w)(\w*)\].*$/, (_, a: string, z: string) => a + z.toLowerCase())) });
    else if (line.startsWith('|')) out.push({ kind: 'p', text: line.split('|').map(plain).filter(Boolean).join('\u2003') });
    else out.push({ kind: 'p', text: plain(line) });
  }
  return out;
}
