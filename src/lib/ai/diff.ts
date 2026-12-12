// A word-level diff for the result card (A8: every AI change arrives as a diff). In-house: a longest common
// subsequence over the words, so a changed word is one deletion and one insertion and the rest stays put.

/** Longer than this many words (either side) and the card shows the new text plainly, with no marks. */
export const MAX_DIFF_WORDS = 2000;

export type DiffKind = 'same' | 'del' | 'add';
export interface DiffPart {
  kind: DiffKind;
  text: string;
}
export interface WordDiff {
  parts: DiffPart[];
  /** Too long to compare: `parts` is the new text as it is. */
  plain: boolean;
}

interface Token {
  /** The word, compared. */
  w: string;
  /** The word with the space that follows it, shown. */
  text: string;
}

/** Words with the white space after each; white space at the start is a token of its own (an empty word). */
function tokens(s: string): Token[] {
  const out: Token[] = [];
  const lead = /^\s+/.exec(s);
  if (lead) out.push({ w: '', text: lead[0] });
  for (const m of s.matchAll(/(\S+)(\s*)/g)) out.push({ w: m[1]!, text: m[0] });
  return out;
}

const words = (t: Token[]) => t.filter((x) => x.w !== '').length;

function push(parts: DiffPart[], kind: DiffKind, text: string): void {
  const last = parts.at(-1);
  if (last && last.kind === kind) last.text += text;
  else parts.push({ kind, text });
}

/** The words of `before` that were taken out and the words of `after` that went in, in reading order. */
export function wordDiff(before: string, after: string): WordDiff {
  const a = tokens(before);
  const b = tokens(after);
  if (words(a) > MAX_DIFF_WORDS || words(b) > MAX_DIFF_WORDS) return { parts: after === '' ? [] : [{ kind: 'same', text: after }], plain: true };
  const n = a.length;
  const m = b.length;
  // lcs[i][j]: length of the common words of a[i..] and b[j..], in one flat array.
  const w = m + 1;
  const lcs = new Uint16Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] = a[i]!.w === b[j]!.w ? lcs[(i + 1) * w + j + 1]! + 1 : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!);
    }
  }
  const parts: DiffPart[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i]!.w === b[j]!.w) {
      push(parts, 'same', b[j]!.text);
      i++;
      j++;
    } else if (lcs[(i + 1) * w + j]! >= lcs[i * w + j + 1]!) push(parts, 'del', a[i++]!.text);
    else push(parts, 'add', b[j++]!.text);
  }
  while (i < n) push(parts, 'del', a[i++]!.text);
  while (j < m) push(parts, 'add', b[j++]!.text);
  return { parts, plain: false };
}
