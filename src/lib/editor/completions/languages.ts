// After a fence that starts a block: the languages CodeMirror knows, by name and by alias. The list comes from
// the same lazy chunk the code language picker uses, fetched the first time a fence is typed.
import type { Completion } from '@codemirror/autocomplete';
import type { Result } from './env';
import type { Trigger } from './trigger';

interface Word {
  word: string;
  name: string;
}
let words: Promise<Word[]> | null = null;

/** The word written after the fence for a language's name: lower case, spaces as hyphens. */
export const fenceWord = (name: string): string => name.toLowerCase().replace(/\s+/g, '-');

function loadWords(): Promise<Word[]> {
  words ??= import('@codemirror/language-data').then(({ languages }) => {
    const seen = new Set<string>();
    const out: Word[] = [];
    for (const l of languages) {
      for (const word of [fenceWord(l.name), ...l.alias.map((a) => a.toLowerCase())]) {
        if (!word || seen.has(word)) continue;
        seen.add(word);
        out.push({ word, name: l.name });
      }
    }
    return out.sort((a, b) => a.word.localeCompare(b.word));
  });
  return words;
}

export async function languageResult(tr: Extract<Trigger, { kind: 'language' }>, aborted: () => boolean): Promise<Result> {
  const all = await loadWords();
  if (aborted()) return null;
  const typed = tr.typed.toLowerCase();
  const options: Completion[] = all
    .filter((w) => w.word.startsWith(typed))
    .map((w) => ({ label: w.word, detail: fenceWord(w.name) === w.word ? undefined : w.name, type: 'language', sortText: w.word }));
  return { from: tr.from, options, validFor: /^[\w+#.-]*$/ };
}
