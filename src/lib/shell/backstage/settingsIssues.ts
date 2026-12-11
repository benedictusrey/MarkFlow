// What the Advanced page and the settings.json tab say about sections of the file that are not valid.
import { t } from '../../i18n/t';

/** A calm sentence naming the invalid sections (or the whole file) and saying the defaults are in use. */
export function describeIssues(issues: string[]): string {
  if (issues.includes('json')) return t('prefs.issueJson');
  return t(issues.length === 1 ? 'prefs.issueSection' : 'prefs.issueSections', { sections: issues.join(', ') });
}
