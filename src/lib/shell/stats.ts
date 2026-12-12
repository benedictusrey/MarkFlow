// Document statistics for the status bar. Plain functions over text: the caller decides when to run them
// (off the keystroke path, after a pause).

export const WORDS_PER_MINUTE = 230;

export interface DocStats {
  words: number;
  /** Code points, line breaks not counted. */
  characters: number;
  /** Reading time in whole minutes at `WORDS_PER_MINUTE` (0 for an empty document). */
  minutes: number;
}

/** A YAML (`---`) or TOML (`+++`) block at the very start, closed by its own fence. */
const FRONT_MATTER = /^(---|\+\+\+)[ \t]*\r?\n[\s\S]*?\r?\n\1[ \t]*(?:\r?\n|$)/;
/** A letter or digit (beyond ASCII): what a word is made of. */
const WORD_CHAR = /^[\p{L}\p{N}]$/u;
/** Joiners inside a word: it's, it’s, 3.5, well-known, snake_case. */
const isJoiner = (c: number) => c === 39 || c === 0x2019 || c === 46 || c === 95 || c === 45;
/** Non-ASCII code points already classified (letters or digits or not), so each is tested once. */
const seen = new Map<number, boolean>();

function isWordChar(cp: number): boolean {
  if (cp < 128) return (cp >= 48 && cp <= 57) || (cp >= 65 && cp <= 90) || (cp >= 97 && cp <= 122);
  let known = seen.get(cp);
  if (known === undefined) {
    known = WORD_CHAR.test(String.fromCodePoint(cp));
    if (seen.size < 8192) seen.set(cp, known);
  }
  return known;
}

export function stripFrontMatter(text: string): string {
  const m = FRONT_MATTER.exec(text);
  return m ? text.slice(m[0].length) : text;
}

/**
 * Words are runs of letters or digits, joined by single inner apostrophes, dots, hyphens and underscores (it's, 3.5,
 * well-known). One pass over the text that makes no strings, match arrays or iterator objects: it runs on every
 * pause in typing, and on a large document the garbage of a regular-expression count was megabytes each time.
 */
export function docStats(text: string): DocStats {
  const body = stripFrontMatter(text);
  let words = 0;
  let characters = 0;
  // 0: not in a word; 1: just after a letter or digit; 2: just after a joiner that followed one.
  let state = 0;
  for (let i = 0; i < body.length; i++) {
    let cp = body.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < body.length) {
      const low = body.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        cp = (cp - 0xd800) * 0x400 + (low - 0xdc00) + 0x10000;
        i++;
      }
    }
    if (cp !== 10 && cp !== 13) characters++;
    if (isWordChar(cp)) {
      if (state === 0) words++;
      state = 1;
    } else state = state === 1 && isJoiner(cp) ? 2 : 0;
  }
  return { words, characters, minutes: Math.round(words / WORDS_PER_MINUTE) };
}

export type ReadingTime = { kind: 'none' } | { kind: 'under' } | { kind: 'minutes'; minutes: number };

export function readingTime(words: number): ReadingTime {
  if (words <= 0) return { kind: 'none' };
  if (words < WORDS_PER_MINUTE) return { kind: 'under' };
  return { kind: 'minutes', minutes: Math.round(words / WORDS_PER_MINUTE) };
}
