// An answer from the model, read into pieces a template can draw as text. Nothing here makes markup: every piece is
// a string with a few flags, so whatever the model wrote (HTML included) stays words on the page. A heading the
// answer points at becomes a citation the panel turns into a link that jumps there; every other link is only its words.

export interface Heading {
  text: string;
  slug: string;
}

export interface Seg {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  /** The slug of the heading this points at. */
  cite?: string;
}

export interface Block {
  kind: 'p' | 'li' | 'heading';
  /** The bullet or number of a list item. */
  marker?: string;
  segs: Seg[];
}

const INLINE = /\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))*)\)|\*\*([^*\n]+)\*\*|`([^`\n]+)`|\*([^*\s][^*\n]*?)\*|"([^"\n]+)"|“([^”\n]+)”|\[([^\]\n]+)\]/g;

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

function inline(text: string, headings: readonly Heading[]): Seg[] {
  const byText = (s: string) => headings.find((h) => norm(h.text) === norm(s));
  const bySlug = (s: string) => {
    let slug = s;
    try {
      slug = decodeURIComponent(s);
    } catch {
      // Left as written.
    }
    return headings.find((h) => h.slug === slug.toLowerCase());
  };
  const out: Seg[] = [];
  let last = 0;
  const plain = (to: number) => {
    if (to > last) out.push({ text: text.slice(last, to) });
  };
  for (const m of text.matchAll(INLINE)) {
    const at = m.index!;
    plain(at);
    last = at + m[0].length;
    if (m[1] !== undefined) {
      const target = m[2]!.startsWith('#') ? (bySlug(m[2]!.slice(1)) ?? byText(m[1])) : undefined;
      out.push(target ? { text: m[1], cite: target.slug } : { text: m[1] });
    } else if (m[3] !== undefined) out.push({ text: m[3], bold: true });
    else if (m[4] !== undefined) out.push({ text: m[4], code: true });
    else if (m[5] !== undefined) out.push({ text: m[5], italic: true });
    else if (m[6] !== undefined || m[7] !== undefined) {
      const target = byText((m[6] ?? m[7])!);
      out.push(target ? { text: m[0], cite: target.slug } : { text: m[0] });
    } else {
      const target = byText(m[8]!);
      out.push(target ? { text: m[8]!, cite: target.slug } : { text: m[0] });
    }
  }
  plain(text.length);
  return out;
}

export function parseAnswer(text: string, headings: readonly Heading[]): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: 'p', segs: inline(para.join(' '), headings) });
    para = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trimEnd();
    let m: RegExpExecArray | null;
    if (line.trim() === '') flush();
    else if ((m = /^\s*#{1,6}\s+(.*)$/.exec(line))) {
      flush();
      blocks.push({ kind: 'heading', segs: inline(m[1]!, headings) });
    } else if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) {
      flush();
      blocks.push({ kind: 'li', marker: '•', segs: inline(m[1]!, headings) });
    } else if ((m = /^\s*(\d{1,9})[.)]\s+(.*)$/.exec(line))) {
      flush();
      blocks.push({ kind: 'li', marker: `${m[1]}.`, segs: inline(m[2]!, headings) });
    } else para.push(line.trim());
  }
  flush();
  return blocks;
}
