// Print and the exports to HTML, PDF and Word (Task 23). Each export asks where to save in the native dialog, which
// the backend opens; the modules that build the file are fetched the first time one runs.
import { t } from '../../i18n/t';
import { openBackstage } from '../../shell/backstage/backstageState.svelte';
import type { Command } from '../registry';
import { registerAll } from './util';

const run = (kind: 'html' | 'pdf' | 'docx') => async () => void (await (await import('../../export/exportDoc')).exportDocument(kind));

export function exportCommands(): Command[] {
  return [
    // The Print page shows the preview on paper with its settings; its button prints.
    { id: 'file.print', title: t('file.print'), icon: 'printer', keys: ['Mod-Alt-p'], run: () => openBackstage('print') },
    { id: 'export.html', title: t('export.html'), icon: 'file-code', run: run('html') },
    { id: 'export.pdf', title: t('export.pdf'), icon: 'file-text', run: run('pdf') },
    { id: 'export.docx', title: t('export.docx'), icon: 'file-type', run: run('docx') },
    {
      id: 'export.showInFolder',
      title: t('export.showInFolder'),
      icon: 'folder-open',
      run: async () => (await import('../../export/exportDoc')).showLastExport(),
    },
  ];
}

export const registerExportCommands = (): (() => void) => registerAll(exportCommands());
