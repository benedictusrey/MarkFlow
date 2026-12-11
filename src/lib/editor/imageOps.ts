// The image the caret is in (Markdown or HTML), and what the Image tab and Insert > Image from URL write.
import { EditorSelection, type EditorState, type StateCommand } from '@codemirror/state';

export interface ImageInfo {
  from: number;
  to: number;
  alt: string;
  src: string;
  /** The title as written, quotes included (Markdown images only). */
  title?: string;
  width?: number;
  html: boolean;
}

/** http and https addresses with a host only; anything else (script, data, file, relative) is refused. */
export function checkImageUrl(raw: string): string | null {
  const text = raw.trim();
  if (!/^https?:\/\/[^/?#\s]/i.test(text)) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

const encodeParens = (s: string) => s.replace(/\(/g, '%28').replace(/\)/g, '%29');

export function insertImageUrl(url: string): StateCommand {
  return ({ state, dispatch }) => {
    const sel = state.selection.main;
    const alt = state.sliceDoc(sel.from, sel.to).replace(/[[\]\n]/g, ' ');
    const text = `![${alt}](${encodeParens(url)})`;
    dispatch(
      state.update({
        changes: { from: sel.from, to: sel.to, insert: text },
        selection: EditorSelection.cursor(sel.from + 2 + alt.length),
        userEvent: 'input.format',
        scrollIntoView: true,
      }),
    );
    return true;
  };
}

const MD_IMAGE = /!\[([^\]\n]*)\]\(\s*<?([^)\s>]+)>?(?:\s+("[^"]*"|'[^']*'))?\s*\)/g;
const HTML_IMAGE = /<img\b[^>]*>/gi;
const attr = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  const v = m?.[1] ?? m?.[2];
  return v === undefined ? undefined : v.replace(/&quot;/g, '"').replace(/&amp;/g, '&');
};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

export function imageAt(state: EditorState): ImageInfo | null {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const within = (start: number, len: number) => head >= line.from + start && head <= line.from + start + len;
  for (const m of line.text.matchAll(MD_IMAGE)) {
    if (within(m.index!, m[0].length)) return { from: line.from + m.index!, to: line.from + m.index! + m[0].length, alt: m[1]!, src: m[2]!, title: m[3], html: false };
  }
  for (const m of line.text.matchAll(HTML_IMAGE)) {
    if (!within(m.index!, m[0].length)) continue;
    const w = Number(attr(m[0], 'width'));
    return {
      from: line.from + m.index!,
      to: line.from + m.index! + m[0].length,
      alt: attr(m[0], 'alt') ?? '',
      src: attr(m[0], 'src') ?? '',
      title: attr(m[0], 'title') === undefined ? undefined : `"${attr(m[0], 'title')!.replace(/"/g, '\\"')}"`,
      width: Number.isFinite(w) && w > 0 ? w : undefined,
      html: true,
    };
  }
  return null;
}

const mdOf = (alt: string, src: string, title?: string) => `![${alt}](${src}${title ? ` ${title}` : ''})`;
// A title is kept as Markdown writes it, quotes included; \" inside is a quote. Decoded once on reading, escaped once on writing.
const unquote = (t: string) => t.slice(1, -1).replace(/\\"/g, '"');
const htmlOf = (alt: string, src: string, width?: number, title?: string) =>
  `<img src="${esc(src)}" alt="${esc(alt)}"${title ? ` title="${esc(unquote(title))}"` : ''}${width ? ` width="${width}"` : ''}>`;

function replaceImage(make: (i: ImageInfo) => string | null): StateCommand {
  return ({ state, dispatch }) => {
    const img = imageAt(state);
    if (!img) return false;
    const text = make(img);
    if (text === null) return false;
    dispatch(state.update({ changes: { from: img.from, to: img.to, insert: text }, selection: EditorSelection.cursor(img.from + text.length), userEvent: 'input.format', scrollIntoView: true }));
    return true;
  };
}

export const setImageAlt = (alt: string): StateCommand =>
  replaceImage((i) => (i.html ? htmlOf(alt, i.src, i.width, i.title) : mdOf(alt.replace(/[[\]\n]/g, ' '), i.src, i.title)));

/** An HTML image of the given width in pixels; null goes back to plain Markdown. */
export const setImageWidth = (width: number | null): StateCommand =>
  replaceImage((i) => {
    if (width === null) return mdOf(i.alt, i.src, i.title);
    if (!Number.isFinite(width) || width <= 0) return null;
    return htmlOf(i.alt, i.src, Math.round(width), i.title);
  });
