// Preview code blocks use the editor's Lezer parsers (no second grammar engine), loaded per language on demand.
import { LanguageDescription } from '@codemirror/language';
import type { Parser } from '@lezer/common';
import { classHighlighter, highlightCode } from '@lezer/highlight';

/** Past this size a block is shown plain: parsing it would cost more than it is worth. */
const MAX_HIGHLIGHT = 200_000;

let catalogue: Promise<readonly LanguageDescription[]> | null = null;
const parsers = new Map<string, Promise<Parser | null>>();

function parserFor(name: string): Promise<Parser | null> {
  catalogue ??= import('@codemirror/language-data').then((m) => m.languages);
  let p = parsers.get(name);
  if (!p) {
    p = catalogue
      .then(async (languages) => {
        const desc = LanguageDescription.matchLanguageName(languages, name, true);
        return desc ? (await desc.load()).language.parser : null;
      })
      .catch(() => null);
    parsers.set(name, p);
  }
  return p;
}

/** `code` as DOM with `tok-*` spans, or null when the language is unknown (or the block too large). */
export async function highlightToFragment(code: string, lang: string): Promise<DocumentFragment | null> {
  if (!lang || code.length > MAX_HIGHLIGHT) return null;
  const parser = await parserFor(lang);
  if (!parser) return null;
  const frag = document.createDocumentFragment();
  highlightCode(
    code,
    parser.parse(code),
    classHighlighter,
    (text, classes) => {
      if (!classes) return void frag.append(text);
      const span = document.createElement('span');
      span.className = classes;
      span.textContent = text;
      frag.append(span);
    },
    () => frag.append('\n'),
  );
  return frag;
}
