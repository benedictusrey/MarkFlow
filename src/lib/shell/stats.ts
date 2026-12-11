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
/** A run of letters or digits, joined by inner apostrophes, dots, hyphens and underscores (it's, 3.5, well-known). */
const WORD = /[\p{L}\p{N}]+(?:['’._-][\p{L}\p{N}]+)*/gu;

export function stripFrontMatter(text: string): string {
  const m = FRONT_MATTER.exec(text);
  return m ? text.slice(m[0].length) : text;
}

export function docStats(text: string): DocStats {
  const body = stripFrontMatter(text);
  let words = 0;
  WORD.lastIndex = 0;
  while (WORD.exec(body) !== null) words++;
  let characters = 0;
  for (const ch of body) if (ch !== '\n' && ch !== '\r') characters++;
  return { words, characters, minutes: Math.round(words / WORDS_PER_MINUTE) };
}

export type ReadingTime = { kind: 'none' } | { kind: 'under' } | { kind: 'minutes'; minutes: number };

export function readingTime(words: number): ReadingTime {
  if (words <= 0) return { kind: 'none' };
  if (words < WORDS_PER_MINUTE) return { kind: 'under' };
  return { kind: 'minutes', minutes: Math.round(words / WORDS_PER_MINUTE) };
}
