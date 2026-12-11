// Names for untitled documents: the first heading, shortened for tabs and sanitised for file names.

const MAX_TITLE = 40;
const FENCE = /^ {0,3}(```|~~~)/;
const ATX = /^ {0,3}#{1,6}[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;

/** The text of the first ATX heading outside a code fence, or null. */
export function headingOf(text: string): string | null {
  let fence: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const f = FENCE.exec(line);
    if (f) {
      if (fence === null) fence = f[1]!;
      else if (f[1] === fence) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const m = ATX.exec(line);
    const title = m?.[1]?.trim();
    if (title && !/^#+$/.test(title)) return title;
  }
  return null;
}

/** The heading as a tab title: at most 40 characters, with an ellipsis when cut. */
export function headingTitle(text: string): string | null {
  const h = headingOf(text);
  if (h === null) return null;
  const chars = [...h];
  return chars.length <= MAX_TITLE ? h : chars.slice(0, MAX_TITLE - 1).join('').trimEnd() + '…';
}

const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

/** Make `s` safe as a Windows file name (without extension). May return an empty string. */
export function safeFileName(s: string): string {
  // eslint-disable-next-line no-control-regex
  let out = s.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim();
  out = out.replace(/[. ]+$/, '');
  if (RESERVED.test(out)) out = `_${out}`;
  return out;
}
