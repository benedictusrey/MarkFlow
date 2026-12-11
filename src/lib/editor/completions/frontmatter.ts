// A key position inside the front matter: the usual keys, then the ones the other documents of the folder use.
import { pickedCompletion, type Completion } from '@codemirror/autocomplete';
import { t } from '../../i18n/t';
import type { Result, SourceEnv } from './env';
import { rank } from './links';
import { listKeys } from './paths';
import { frontMatterRange, type Trigger } from './trigger';

export const STATIC_KEYS = ['title', 'date', 'tags', 'description', 'author', 'draft'] as const;

export async function keyResult(tr: Extract<Trigger, { kind: 'key' }>, env: SourceEnv): Promise<Result> {
  const doc = env.state.doc;
  const fm = frontMatterRange(doc);
  // Keys the block already has are not offered again.
  const present = new Set<string>();
  if (fm) for (const m of doc.sliceString(0, fm.to).matchAll(/^([A-Za-z_][\w-]*)\s*:/gm)) present.add(m[1]!);
  const others = env.docPath ? await listKeys(env.docPath) : [];
  if (env.aborted()) return null;
  const options: Completion[] = [];
  const add = (key: string, detail?: string) => {
    if (present.has(key) || options.some((o) => o.label === key)) return;
    options.push({
      label: key,
      detail,
      type: 'property',
      sortText: rank(options.length),
      apply: (view, c, from, to) => {
        // The line is the key and a colon: `key: ` with the caret after it.
        const text = `${key}: `;
        view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length }, userEvent: 'input.complete', annotations: pickedCompletion.of(c) });
      },
    });
  };
  for (const k of STATIC_KEYS) add(k);
  for (const k of others) add(k, t('completions.usedBeside'));
  return { from: tr.from, options, validFor: /^[\w-]*$/ };
}
