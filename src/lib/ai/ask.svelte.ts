// Ask about this document (A6): one question and one answer at a time, in the sidebar. Nothing is kept: the answer goes
// when the panel is cleared, another question is asked, or the tab changes. The request follows the same rules as a
// result card: the Quality profile, the first-use preview, and never a send while "Never send" is on.
import { activeEditor } from '../editor/active';
import { headingsOfState } from '../editor/completions/headings';
import { t } from '../i18n/t';
import { documents } from '../state/documents.svelte';
import { acknowledge, hostOf, isAcknowledged, neverSendOn, originOf, profileFor, refreshProfiles } from './gate';
import { DOC_CAP, docTarget, payloadOf, sendPreview } from './payload';
import { showSetupCard } from './setupCard';
import { startRun, type AiFailure, type AiPayload, type AiRun } from './run';

export type AskStatus = 'idle' | 'preview' | 'waiting' | 'streaming' | 'done' | 'error';

export const ask = $state({
  question: '',
  status: 'idle' as AskStatus,
  answer: '',
  failure: null as AiFailure | null,
  /** Something to say calmly instead of asking (too long, never send, nothing asked). */
  notice: '',
  preview: '',
  host: '',
  origin: '',
});

let run: AiRun | null = null;
let token = 0;
let pending: { profileId: string; payload: AiPayload } | null = null;

function stop(): void {
  token++;
  run?.cancel();
  run = null;
}

/** The headings of the document on screen, for the answer's citations. */
export function currentHeadings(): Array<{ text: string; slug: string; from: number }> {
  const ed = activeEditor();
  return ed ? headingsOfState(ed.view.state) : [];
}

function begin(profileId: string, payload: AiPayload): void {
  stop();
  const mine = ++token;
  ask.status = 'waiting';
  ask.answer = '';
  ask.failure = null;
  run = startRun(profileId, 'ask', payload, {
    onText: (full) => {
      if (mine !== token) return;
      ask.answer = full;
      ask.status = 'streaming';
    },
    onDone: (full) => {
      if (mine !== token) return;
      if (full.trim() === '') {
        ask.failure = { kind: 'other', message: t('assist.empty') };
        ask.status = 'error';
        return;
      }
      ask.answer = full;
      ask.status = 'done';
    },
    onError: (failure) => {
      if (mine !== token) return;
      // A half answer is not shown.
      ask.answer = '';
      ask.failure = failure;
      ask.status = 'error';
    },
  });
}

/** Ask `question` about the selection or, without one, the whole document. */
export async function submitAsk(question: string): Promise<void> {
  const q = question.trim();
  stop();
  pending = null;
  ask.answer = '';
  ask.failure = null;
  ask.notice = '';
  ask.status = 'idle';
  ask.question = question;
  if (q === '') return void (ask.notice = t('assist.ask.noQuestion'));
  if (neverSendOn(documents.active.id)) return void (ask.notice = t('assist.neverSendBar'));
  await refreshProfiles();
  const profile = profileFor('quality');
  if (!profile) return showSetupCard();
  documents.beforeRead?.();
  const ed = activeEditor();
  let text: string;
  if (ed) {
    const d = docTarget(ed.view.state);
    if (d.capped) return void (ask.notice = t('assist.tooLong'));
    text = d.text;
  } else {
    text = documents.active.text;
    if (text.length > DOC_CAP) return void (ask.notice = t('assist.tooLong'));
  }
  const payload = payloadOf({ text, question: q });
  const origin = originOf(profile);
  if (!isAcknowledged(origin)) {
    pending = { profileId: profile.id, payload };
    ask.origin = origin;
    ask.host = hostOf(origin);
    ask.preview = sendPreview('ask', payload);
    ask.status = 'preview';
    return;
  }
  begin(profile.id, payload);
}

/** Send, in the first-use preview. */
export async function sendAsk(): Promise<void> {
  const p = pending;
  if (!p || ask.status !== 'preview') return;
  try {
    await acknowledge(ask.origin);
  } catch {
    ask.failure = { kind: 'other', message: t('assist.ackFailed') };
    ask.status = 'error';
    return;
  }
  pending = null;
  begin(p.profileId, p.payload);
}

/** Stop a running request, or turn the preview down. */
export function stopAsk(): void {
  stop();
  pending = null;
  if (ask.status === 'waiting' || ask.status === 'streaming' || ask.status === 'preview') {
    ask.answer = '';
    ask.status = 'idle';
  }
}

/** Forget the question and the answer. */
export function clearAsk(): void {
  stop();
  pending = null;
  ask.question = '';
  ask.answer = '';
  ask.failure = null;
  ask.notice = '';
  ask.preview = '';
  ask.status = 'idle';
}

/** Put the caret at a heading of the document and give the editor the keys. */
export function jumpToHeading(slug: string): void {
  const ed = activeEditor();
  const h = currentHeadings().find((x) => x.slug === slug);
  if (!ed || !h) return;
  ed.view.dispatch({ selection: { anchor: h.from }, scrollIntoView: true, userEvent: 'select' });
  ed.focus();
}
