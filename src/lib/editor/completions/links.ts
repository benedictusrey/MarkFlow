// Completions inside links: the destination after `](` (files beside the document), the anchor after `#`
// (headings of this document, or of another file), and the label after `[` (headings and files to link to).
import { pickedCompletion, type Completion } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import { t } from '../../i18n/t';
import { workspaceHeadings } from '../../ipc/workspace';
import { headingsOfState } from './headings';
import type { Result, SourceEnv } from './env';
import type { Trigger } from './trigger';
import { DOCUMENT, IMAGE, encodeName, listFolder, needsWrap, pathApply, resolveRelative } from './paths';

type Of<K extends Trigger['kind']> = Extract<Trigger, { kind: K }>;

/** Zero-padded rank, so the options keep the order they were listed in (folders first) when nothing is typed. */
export const rank = (i: number): string => String(i).padStart(5, '0');

/** The destination of a link: text in `<...>` when it has spaces or parentheses. */
export const destination = (path: string): string => {
  const written = encodeName(path);
  return needsWrap(written) ? `<${written}>` : written;
};
const escapeLabel = (text: string): string => text.replace(/([[\]\\])/g, '\\$1');

/** Replace from `start` to `to` with `text`, as one edit, the caret after it. */
function replaceWith(view: EditorView, completion: Completion, start: number, to: number, text: string): void {
  view.dispatch({ changes: { from: start, to, insert: text }, selection: { anchor: start + text.length }, userEvent: 'input.complete', annotations: pickedCompletion.of(completion) });
}

/** After `](`: what is in the folder named so far. */
export async function pathResult(tr: Of<'path'>, env: SourceEnv): Promise<Result> {
  if (!env.docPath) return null;
  const entries = await listFolder(env.docPath, tr.dir);
  if (env.aborted()) return null;
  const options: Completion[] = [];
  const add = (label: string, name: string, dir: boolean, extra: Partial<Completion> = {}) =>
    options.push({ label, type: dir ? 'folder' : 'file', sortText: rank(options.length), apply: pathApply(name, dir, tr.destStart), ...extra });
  for (const e of entries) {
    if (tr.image && !e.dir && !IMAGE.test(e.name)) continue;
    add(e.dir ? `${e.name}/` : e.name, e.name, e.dir);
  }
  // A new image: the pictures of `assets/` are offered from the start, next to the ones beside the document.
  if (tr.image && tr.dir === '') {
    const assets = entries.some((e) => e.dir && e.name === 'assets') ? await listFolder(env.docPath, 'assets/') : [];
    if (env.aborted()) return null;
    for (const e of assets) if (!e.dir && IMAGE.test(e.name)) add(`assets/${e.name}`, `assets/${e.name}`, false);
  }
  return { from: tr.from, options, validFor: /^[^\s)#/\\<>]*$/ };
}

/** After `#`: the slugs of the headings of this document, or of the file named before the `#`. */
export async function anchorResult(tr: Of<'anchor'>, env: SourceEnv): Promise<Result> {
  const here = env.docPath ? resolveRelative(env.docPath, tr.file).toLowerCase() === env.docPath.replace(/\\/g, '/').toLowerCase() : false;
  let items: Array<{ slug: string; text: string }>;
  if (tr.file === '' || here) {
    items = headingsOfState(env.state);
  } else {
    if (!env.docPath || !DOCUMENT.test(tr.file)) return null;
    try {
      items = await workspaceHeadings(resolveRelative(env.docPath, tr.file));
    } catch {
      return null;
    }
    if (env.aborted()) return null;
  }
  const options: Completion[] = items.map((h, i) => ({ label: h.slug, detail: h.text, type: 'heading', sortText: rank(i), apply: h.slug }));
  return { from: tr.from, options, validFor: /^[^\s)#/\\<>]*$/u };
}

/** After `[` and some text: a link to a heading of this document, or to a file beside it. */
export async function linkTextResult(tr: Of<'linkText'>, env: SourceEnv): Promise<Result> {
  const options: Completion[] = [];
  for (const h of headingsOfState(env.state)) {
    options.push({
      label: h.text,
      detail: t('completions.heading', { level: h.level }),
      type: 'heading',
      sortText: rank(options.length),
      apply: (view, c, _from, to) => replaceWith(view, c, tr.from - 1, to, `[${escapeLabel(h.text)}](#${h.slug})`),
    });
  }
  if (env.folderOpen && env.docPath) {
    const self = env.docPath.replace(/\\/g, '/').split('/').pop()?.toLowerCase();
    const entries = await listFolder(env.docPath, '');
    if (env.aborted()) return null;
    for (const e of entries) {
      if (e.dir || !DOCUMENT.test(e.name) || e.name.toLowerCase() === self) continue;
      const stem = e.name.replace(/\.[^.]+$/, '');
      options.push({
        label: stem,
        detail: e.name,
        type: 'file',
        sortText: rank(options.length),
        apply: (view, c, _from, to) => replaceWith(view, c, tr.from - 1, to, `[${escapeLabel(stem)}](${destination(e.name)})`),
      });
    }
  }
  return { from: tr.from, options, validFor: /^[^[\]\n]*$/ };
}
