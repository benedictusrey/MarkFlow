// Export the active document as HTML, PDF or Word. The page prepares what the file is made from; the backend opens
// the save dialog, checks the name, writes the file and remembers it for Show in folder (R133).
import { t } from '../i18n/t';
import { exportDocx, exportHtml, exportPdf, exportReveal, type ExportInput, type ExportOptions, type ExportResult } from '../ipc/api';
import { documents } from '../state/documents.svelte';
import { themeDefById } from '../theme/select';
import { themeState } from '../theme/sync.svelte';
import { buildExportBody } from './build';
import { exportPrefs } from './prefs.svelte';

export type ExportKind = 'html' | 'pdf' | 'docx';

/** How long the "Exported" bar with its Show in folder button stays up. */
const DONE_MS = 8000;

const baseName = (path: string): string => path.split(/[\\/]/).pop() ?? path;

function message(code: string, kind: ExportKind, name: string): string {
  switch (code) {
    case 'bad-extension':
      return t('export.badExtension', { ext: kind });
    case 'same-file':
      return t('export.sameDocument');
    case 'pdf-timeout':
      return t('export.pdfTimeout');
    case 'too-large':
      return t('export.tooLarge', { name });
    case 'io':
      return t('export.ioFailed');
    case 'not-granted':
      return t('export.notGranted');
    default:
      return t('export.kindFailed', { name });
  }
}

function options(kind: ExportKind): ExportOptions {
  const { theme, keepRemote, pageSize, margins, headerFooter } = exportPrefs;
  // A PDF is paper: it is printed in the clean look, as Print is.
  return { theme: kind === 'pdf' ? 'clean' : theme, keepRemote: kind === 'pdf' ? false : keepRemote, pageSize, margins, headerFooter };
}

/** Export the active document. True when a file was written. */
export async function exportDocument(kind: ExportKind): Promise<boolean> {
  documents.beforeRead?.();
  const doc = documents.active;
  let result: ExportResult;
  try {
    if (kind === 'docx') {
      const title = doc.name.replace(/\.[^.\\/]+$/, '') || doc.name;
      result = await exportDocx(doc.text, title, doc.path);
    } else {
      const body = await buildExportBody(doc.text, doc.name);
      const input: ExportInput = { html: body.html, title: body.title, docPath: doc.path, theme: themeDefById(themeState.id) ?? null, diagramCss: body.diagramCss };
      result = await (kind === 'pdf' ? exportPdf : exportHtml)(input, options(kind));
    }
  } catch (e) {
    documents.bar = { tone: 'error', message: message(typeof e === 'string' ? e : '', kind, doc.name) };
    return false;
  }
  if (result.status !== 'saved') return false;
  documents.bar = { tone: 'info', message: t('export.done', { name: baseName(result.path) }), action: { label: t('export.showInFolder'), command: 'export.showInFolder' } };
  const shown = documents.bar;
  setTimeout(() => {
    if (documents.bar === shown) documents.bar = null;
  }, DONE_MS);
  return true;
}

/** Show the file the last export wrote, in Explorer. */
export async function showLastExport(): Promise<void> {
  try {
    await exportReveal();
  } catch {
    documents.bar = { tone: 'error', message: t('export.showFailed') };
  }
}
