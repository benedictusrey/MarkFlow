// Export as plain text: the document as the reader sees it, without its Markdown marks or front matter.
import { notify } from '../../commands/builtin/util';
import { t } from '../../i18n/t';
import { asDocError, dialogSave, docSave, renderMarkdown } from '../../ipc/api';
import { dirOf } from '../../editor/imageSrc';
import { documents, writeReason } from '../../state/documents.svelte';

const BLOCKS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE', 'UL', 'OL', 'TABLE', 'DIV', 'DETAILS', 'FIGURE', 'SECTION', 'ARTICLE', 'DL', 'HR', 'ASIDE']);
const SKIPPED = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'HEAD']);

/** The text of an inline run (a paragraph, a heading, a cell). */
function inline(node: Node): string {
  let out = '';
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) out += child.textContent ?? '';
    else if (child instanceof Element) {
      if (SKIPPED.has(child.tagName)) continue;
      if (child.tagName === 'BR') out += '\n';
      else if (child.tagName === 'IMG') out += child.getAttribute('alt') ?? '';
      else if (child instanceof HTMLInputElement && child.type === 'checkbox') out += child.checked ? '[x]' : '[ ]';
      else out += inline(child);
    }
  }
  return out;
}

function list(el: Element): string {
  const ordered = el.tagName === 'OL';
  let n = Number(el.getAttribute('start') ?? '1') || 1;
  const lines: string[] = [];
  for (const li of el.children) {
    if (li.tagName !== 'LI') continue;
    const nested = [...li.children].filter((c) => c.tagName === 'UL' || c.tagName === 'OL');
    const own = document.createElement('li');
    for (const c of li.childNodes) if (!nested.includes(c as Element)) own.append(c.cloneNode(true));
    const mark = ordered ? `${n++}. ` : '- ';
    lines.push(mark + inline(own).trim().replace(/^(\[[ x]\])(?=\S)/, '$1 '));
    for (const sub of nested) lines.push(...list(sub).split('\n').map((l) => `  ${l}`));
  }
  return lines.join('\n');
}

function table(el: Element): string {
  return [...el.querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => inline(c).trim().replace(/\n/g, ' ')).join('\t')).join('\n');
}

/** The blocks under `parent`, as paragraphs of text. */
function blocks(parent: Node): string[] {
  const out: string[] = [];
  let run = '';
  const flush = () => {
    if (run.trim()) out.push(run.trim());
    run = '';
  };
  for (const child of parent.childNodes) {
    if (!(child instanceof Element)) {
      run += child.textContent ?? '';
      continue;
    }
    if (SKIPPED.has(child.tagName)) continue;
    if (!BLOCKS.has(child.tagName)) {
      run += inline(child);
      continue;
    }
    flush();
    switch (child.tagName) {
      case 'HR':
        break;
      case 'UL':
      case 'OL':
        out.push(list(child));
        break;
      case 'TABLE':
        out.push(table(child));
        break;
      case 'PRE':
        out.push((child.textContent ?? '').replace(/\n$/, ''));
        break;
      case 'P':
      case 'H1':
      case 'H2':
      case 'H3':
      case 'H4':
      case 'H5':
      case 'H6':
        out.push(inline(child).trim());
        break;
      default:
        out.push(...blocks(child));
    }
  }
  flush();
  return out.filter((b) => b !== '');
}

/** Rendered HTML as plain text: blocks separated by a blank line, list items and table rows one to a line. */
export function htmlToText(html: string): string {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const text = blocks(tpl.content).join('\n\n');
  return text === '' ? '' : `${text}\n`;
}

/** The plain text of a Markdown document (its front matter is not part of the rendered page). */
export async function markdownToText(markdown: string): Promise<string> {
  const out = await renderMarkdown(markdown, { sourcepos: false });
  return htmlToText(out.html);
}

const same = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

/** Ask where to save, then write the active document as plain text (UTF-8, LF). True when the file was written. */
export async function exportPlainText(): Promise<boolean> {
  documents.beforeRead?.();
  const doc = documents.active;
  const stem = doc.name.replace(/\.[^.\\/]+$/, '') || doc.name;
  let text: string;
  try {
    text = await markdownToText(doc.text);
  } catch {
    documents.bar = { tone: 'error', message: t('export.failed', { name: doc.name }) };
    return false;
  }
  const path = await dialogSave(`${stem}.txt`, dirOf(doc.path) ?? documents.folder);
  if (!path) return false;
  if (doc.path && same(doc.path, path)) {
    documents.bar = { tone: 'error', message: t('export.sameFile', { name: doc.name }) };
    return false;
  }
  try {
    await docSave(path, text, 'utf-8', false, 'lf');
  } catch (e) {
    const err = asDocError(e);
    documents.bar = { tone: 'error', message: t('export.writeFailed', { name: path.split(/[\\/]/).pop() ?? path, reason: writeReason(err) }) };
    return false;
  }
  notify(t('export.done', { name: path.split(/[\\/]/).pop() ?? path }));
  return true;
}
