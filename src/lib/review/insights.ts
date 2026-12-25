// Readability: the Flesch reading ease and the Flesch-Kincaid grade of a document's prose.
import { stripFrontMatter } from '../shell/stats';

export interface Readability {
  sentences: number;
  /** 0 to 100 in ordinary text; higher is easier. */
  ease: number;
  /** US school grade. */
  grade: number;
}

/** What is read as sentences: no code, tables, headings, images, addresses or Markdown marks. */
function prose(text: string): string {
  return stripFrontMatter(text)
    .replace(/^ {0,3}(`{3,}|~{3,})[\s\S]*?(?:^ {0,3}\1[`~]*[ \t]*$|$(?![\s\S]))/gm, '')
    .replace(/<!--[\s\S]*?-->|<[^>\n]+>/g, '')
    .replace(/^ {0,3}(?:#{1,6}[ \t].*|\|.*|\[[^\]]+\]:.*)$/gm, '')
    .replace(/!\[[^\]]*\]\([^)]*\)|`[^`\n]*`/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[ \t]*(?:>[ \t]?)*(?:[-*+]|\d+[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '\n')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_~=>]+/g, '');
}

/** shortcut: vowel groups, right for most English words; a pronunciation dictionary if the figure must be exact. */
function syllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length <= 3) return 1;
  const groups = w.replace(/(?:[^laeiouy]es|[^laeiouytd]ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups?.length ?? 1);
}

/** Null when there is no English prose to measure. */
export function readability(text: string): Readability | null {
  let words = 0;
  let sentences = 0;
  let sounds = 0;
  for (const s of prose(text).split(/[.!?]+(?=\s|$)|\n\s*\n/)) {
    const found = s.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g);
    if (!found) continue;
    sentences++;
    words += found.length;
    for (const w of found) sounds += syllables(w);
  }
  if (words === 0) return null;
  const perSentence = words / sentences;
  const perWord = sounds / words;
  return { sentences, ease: 206.835 - 1.015 * perSentence - 84.6 * perWord, grade: 0.39 * perSentence + 11.8 * perWord - 15.59 };
}
