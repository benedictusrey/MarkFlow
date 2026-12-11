// Find and replace: CodeMirror's search panel with the app's words. Its look is in the editor theme.
import { closeSearchPanel, search } from '@codemirror/search';
import { EditorState, type Extension } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { t } from '../i18n/t';

export const searchExtension = (): Extension => [
  search({ top: true }),
  // Only Escape of CodeMirror's search keys: the others (Mod-f, Mod-d) are commands of the app.
  keymap.of([{ key: 'Escape', run: closeSearchPanel, scope: 'editor search-panel' }]),
  EditorState.phrases.of({
    Find: t('search.find'),
    Replace: t('search.replace'),
    next: t('search.next'),
    previous: t('search.previous'),
    all: t('search.all'),
    'match case': t('search.matchCase'),
    regexp: t('search.regexp'),
    'by word': t('search.byWord'),
    replace: t('search.replaceOne'),
    'replace all': t('search.replaceAll'),
    close: t('search.close'),
  }),
];
