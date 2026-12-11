// The Review tab. Intensity and Spelling are real switches (they write settings); what they switch on arrives
// with the suggestion engine in later tasks.
import { t } from '../../i18n/t';
import { settings, update, type Intensity } from '../../state/settings.svelte';
import { ui } from '../../state/ui.svelte';
import { editorShown } from '../../editor/active';
import type { Command } from '../registry';
import { later, registerAll } from './util';

const intensity = (id: string, key: string, level: Intensity, icon: string): Command => ({
  id,
  title: t(key),
  icon,
  checked: () => settings.suggestions.intensity === level,
  run: () => update({ suggestions: { intensity: level } }),
});

export function reviewCommands(): Command[] {
  return [
    {
      id: 'review.spelling',
      title: t('review.spelling'),
      icon: 'spell-check',
      checked: () => settings.suggestions.spelling,
      run: () => update({ suggestions: { spelling: !settings.suggestions.spelling } }),
    },
    later('review.language', t('review.language'), 'languages'),
    later('review.addToDictionary', t('review.addToDictionary'), 'book-plus'),
    later('review.pane', t('review.pane'), 'panel-right', ['Mod-Shift-r']),
    intensity('review.intensityOff', 'review.intensityOff', 'off', 'eye-off'),
    intensity('review.intensityQuiet', 'review.intensityQuiet', 'quiet', 'volume-1'),
    intensity('review.intensityHelpful', 'review.intensityHelpful', 'helpful', 'lightbulb'),
    later('review.next', t('review.next'), 'chevron-down', ['F8']),
    later('review.previous', t('review.previous'), 'chevron-up', ['Shift-F8']),
    later('review.fixAll', t('review.fixAll'), 'wand-sparkles'),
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
    later('review.readability', t('review.readability'), 'glasses'),
    later('review.outlineCheck', t('review.outlineCheck'), 'list-checks'),
    later('review.linkChecker', t('review.linkChecker'), 'link-2'),
    later('review.compareSaved', t('review.compareSaved'), 'git-compare'),
    later('review.compareSnapshot', t('review.compareSnapshot'), 'history'),
  ];
}

export const registerReviewCommands = (): (() => void) => registerAll(reviewCommands());
