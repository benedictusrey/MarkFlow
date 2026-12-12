// What a failed request says, in plain words (A8): the same sentences in the result card and the Ask panel.
import { t } from '../i18n/t';
import type { AiFailure } from './run';

export function failureText(f: AiFailure): string {
  switch (f.kind) {
    case 'unauthorized':
      return t('assist.err.unauthorized');
    case 'rateLimited':
      return f.retryAfter !== undefined ? t('assist.err.rateLimitedIn', { seconds: String(f.retryAfter) }) : t('assist.err.rateLimited');
    case 'timeout':
      return t('assist.err.timeout');
    case 'refused':
      return t('assist.err.refused');
    case 'network':
      return t('assist.err.network');
    case 'neverSend':
      return t('assist.neverSendBar');
    case 'setup':
      return t('assist.err.setup');
    case 'changed':
      return t('assist.err.changed');
    case 'empty':
      return t('assist.empty');
    case 'ackFailed':
      return t('assist.ackFailed');
    default:
      // Never the backend's own words: they are for logs, not for a writer.
      return t('assist.err.other');
  }
}
