// `![` and some text: the pictures of `assets/` and beside the document. Picking one writes the whole image.
// (`![alt](` is a path completion that lists the same pictures; see links.ts.)
import { pickedCompletion, type Completion } from '@codemirror/autocomplete';
import type { Result, SourceEnv } from './env';
import { destination, rank } from './links';
import { IMAGE, listFolder } from './paths';
import type { Trigger } from './trigger';

export async function imageAltResult(tr: Extract<Trigger, { kind: 'imageAlt' }>, env: SourceEnv): Promise<Result> {
  if (!env.docPath) return null;
  const beside = await listFolder(env.docPath, '');
  const assets = beside.some((e) => e.dir && e.name === 'assets') ? await listFolder(env.docPath, 'assets/') : [];
  if (env.aborted()) return null;
  const options: Completion[] = [];
  const add = (path: string, name: string) => {
    const stem = name.replace(/\.[^.]+$/, '');
    options.push({
      label: stem,
      detail: path,
      type: 'file',
      sortText: rank(options.length),
      apply: (view, c, _from, to) => {
        const text = `![${stem.replace(/([[\]\\])/g, '\\$1')}](${destination(path)})`;
        view.dispatch({ changes: { from: tr.from - 2, to, insert: text }, selection: { anchor: tr.from - 2 + text.length }, userEvent: 'input.complete', annotations: pickedCompletion.of(c) });
      },
    });
  };
  for (const e of beside) if (!e.dir && IMAGE.test(e.name)) add(e.name, e.name);
  for (const e of assets) if (!e.dir && IMAGE.test(e.name)) add(`assets/${e.name}`, e.name);
  return { from: tr.from, options, validFor: /^[^[\]\n]*$/ };
}
