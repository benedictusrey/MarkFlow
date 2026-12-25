// The Review tab. Intensity and Spelling are real switches (they write settings); the suggestion commands walk,
// fix and list what the suggestion pipeline found (A7).
import { t } from '../../i18n/t';
import { settings, update, type Intensity } from '../../state/settings.svelte';
import { ui } from '../../state/ui.svelte';
import { activeEditor, editorEditable, editorShown } from '../../editor/active';
import { requestCompletions } from '../../editor/completions';
import { canOpenQuickFix, diagnosticAt, revealDiagnostic, walkDiagnostics } from '../../editor/diagnostics';
import { addWordToDictionary, fixAllOfKind, setKindEnabled } from '../../suggest/actions';
import { wordAt } from '../../suggest/policy';
import { openQuickFixAt } from '../../suggest/quickfix.svelte';
import { showPanel, togglePanel } from '../../state/sidebar.svelte';
import type { Command } from '../registry';
import { documents } from '../../state/documents.svelte';
import { openBackstage } from '../../shell/backstage/backstageState.svelte';
import { refreshReview, review, suggestionsOff } from '../../suggest/review.svelte';
import { notify, registerAll } from './util';

const intensity = (id: string, key: string, level: Intensity, icon: string): Command => ({
  id,
  title: t(key),
  icon,
  checked: () => settings.suggestions.intensity === level,
  run: () => update({ suggestions: { intensity: level } }),
});

function walk(dir: 1 | -1): void {
  const ed = activeEditor();
  if (!ed) return;
  walkDiagnostics(ed.view, dir);
  // The caret moved onto it: the keys stay in the editor (the menu does not open by itself).
  ed.focus();
}

/** Ctrl+.: the fix menu of the diagnostic under the caret, opened by the user (never during IME composition). */
function openQuickFix(): void {
  const ed = activeEditor();
  if (!ed || !canOpenQuickFix(ed.view)) return;
  const d = diagnosticAt(ed.view.state, ed.view.state.selection.main.head);
  if (d) openQuickFixAt(ed.view, d.id, null);
  else notify(t('suggest.menu.none'));
}

/** The word the caret is in (or the misspelling it is on) goes into MarkFlow's own dictionary. */
async function addCaretWord(): Promise<void> {
  const ed = activeEditor();
  if (!ed) return;
  const { state } = ed.view;
  const head = state.selection.main.head;
  const d = diagnosticAt(state, head);
  const line = state.doc.lineAt(head);
  const at = wordAt(line.text, head - line.from);
  const word = d && d.rule === 'spelling.misspelled' ? state.doc.sliceString(d.from, d.to) : at ? line.text.slice(at.from, at.to) : '';
  if (!word) {
    notify(t('review.addToDictionary.none'));
    return;
  }
  await addWordToDictionary(word);
  notify(t('review.addToDictionary.done', { word }));
}

/** Show what the Markdown checks found for some rules: the Review pane, with the first one selected; a note when there is none. */
function showProblems(rules: string[], none: string): void {
  // The checks are switched off: the Review pane says so.
  if (suggestionsOff() || !settings.suggestions.kinds.hygiene) {
    if (suggestionsOff()) showPanel('review');
    else notify(t('review.checksOff'));
    return;
  }
  const ed = activeEditor();
  if (!ed) return;
  refreshReview();
  const first = review.items.find((d) => rules.includes(d.rule));
  if (!first) {
    notify(none);
    return;
  }
  showPanel('review', false);
  revealDiagnostic(ed.view, first);
  ed.focus();
}

export function reviewCommands(): Command[] {
  return [
    {
      id: 'review.spelling',
      title: t('review.spelling'),
      icon: 'spell-check',
      checked: () => settings.suggestions.spelling && settings.suggestions.kinds.spelling,
      run: () => setKindEnabled('spelling', !(settings.suggestions.spelling && settings.suggestions.kinds.spelling)),
    },
    {
      id: 'review.language',
      title: t('review.language'),
      icon: 'languages',
      checked: () => ui.statusMenu === 'language',
      // The list of languages the system can check opens from the status bar's suggestions item.
      run: () => {
        ui.statusMenu = ui.statusMenu === 'language' ? null : 'language';
      },
    },
    {
      id: 'review.addToDictionary',
      title: t('review.addToDictionary'),
      icon: 'book-plus',
      enabled: editorShown,
      run: addCaretWord,
    },
    {
      id: 'review.pane',
      title: t('review.pane'),
      icon: 'panel-right',
      keys: ['Mod-Shift-r'],
      checked: () => settings.ui.sidebar.open && settings.ui.sidebar.panel === 'review',
      run: () => togglePanel('review'),
    },
    intensity('review.intensityOff', 'review.intensityOff', 'off', 'eye-off'),
    intensity('review.intensityQuiet', 'review.intensityQuiet', 'quiet', 'volume-1'),
    intensity('review.intensityHelpful', 'review.intensityHelpful', 'helpful', 'lightbulb'),
    { id: 'review.next', title: t('review.next'), icon: 'chevron-down', keys: ['F8'], enabled: editorShown, run: () => walk(1) },
    { id: 'review.previous', title: t('review.previous'), icon: 'chevron-up', keys: ['Shift-F8'], enabled: editorShown, run: () => walk(-1) },
    {
      id: 'review.quickFix',
      title: t('review.quickFix'),
      icon: 'lightbulb',
      keys: ['Mod-.'],
      enabled: editorEditable,
      run: openQuickFix,
    },
    {
      id: 'review.completions',
      title: t('review.completions'),
      icon: 'text-cursor-input',
      // Ctrl+Space is Clear formatting; the editor binds this chord itself, the entry lists it and runs it from the palette.
      keys: ['Mod-Shift-Space'],
      enabled: editorEditable,
      run: () => {
        const ed = activeEditor();
        if (ed) {
          ed.focus();
          requestCompletions(ed.view);
        }
      },
    },
    {
      id: 'review.fixAll',
      title: t('review.fixAll'),
      icon: 'wand-sparkles',
      enabled: editorEditable,
      run: () => {
        // The Markdown issues: every hygiene diagnostic that has a fix, as one undo step.
        if (fixAllOfKind('hygiene') === 0) notify(t('suggest.menu.none'));
      },
    },
    {
      id: 'review.wordCount',
      title: t('review.wordCount'),
      icon: 'bar-chart',
      enabled: editorShown,
      checked: () => ui.statusMenu === 'stats',
      // The status bar's stats popover already has the word count and the reading time.
      run: () => {
        ui.statusMenu = ui.statusMenu === 'stats' ? null : 'stats';
      },
    },
    // Reading ease and grade are part of the document statistics.
    { id: 'review.readability', title: t('review.readability'), icon: 'glasses', enabled: editorShown, run: () => void (ui.statusMenu = 'stats') },
    {
      id: 'review.outlineCheck',
      title: t('review.outlineCheck'),
      icon: 'list-checks',
      enabled: editorShown,
      run: () => showProblems(['hygiene.heading-jump', 'hygiene.duplicate-heading'], t('review.outlineCheck.none')),
    },
    {
      id: 'review.linkChecker',
      title: t('review.linkChecker'),
      icon: 'link-2',
      enabled: editorShown,
      run: () => showProblems(['hygiene.broken-link', 'hygiene.broken-anchor'], t('review.linkChecker.none')),
    },
    {
      id: 'review.compareSaved',
      title: t('review.compareSaved'),
      icon: 'git-compare',
      enabled: () => documents.active.path !== null && documents.isDirty(documents.active.id),
      disabledReason: () => t('review.compareSaved.same'),
      run: () => documents.compareWithSaved(documents.active.id),
    },
    { id: 'review.compareSnapshot', title: t('review.compareSnapshot'), icon: 'history', enabled: () => documents.active.path !== null, run: () => openBackstage('history') },
  ];
}

export const registerReviewCommands = (): (() => void) => registerAll(reviewCommands());
