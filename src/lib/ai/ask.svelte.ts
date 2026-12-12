// Ask about this document (A6): one question and one answer at a time, in the sidebar. Nothing is kept: the answer goes
// when the panel is cleared, another question is asked, or the tab changes. The request follows the same rules as a
// result card: the Quality profile, the first-use preview, and never a send while "Never send" is on.
import { activeEditor } from '../editor/active';
import { headingsOfState } from '../editor/completions/headings';
import { t } from '../i18n/t';
import { documents } from '../state/documents.svelte';
import { ignores } from '../suggest/engine.svelte';
import { acknowledge, hostOf, isAcknowledged, neverSendOn, originOf, pathFor, profileFor, refreshProfiles, sendCheck } from './gate';
import { DOC_CAP, docTarget, payloadOf, sendPreview } from './payload';
import { blockedText, showSetupCard } from './setupCard';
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
let pending: { profileId: string; payload: AiPayload; docId: string; origin: string } | null = null;
/** The document the question is about; leaving it, or marking it never send, ends the question. */
let askDoc = '';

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

function begin(profileId: string, payload: AiPayload, docId: string, origin: string): void {
  stop();
  // The last look before anything leaves.
  if (neverSendOn(docId)) {
    ask.status = 'idle';
    ask.notice = blockedText('never');
    return;
  }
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
        ask.failure = { kind: 'empty', message: '' };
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
  }, { docPath: pathFor(docId), origin });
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
  const first = activeEditor();
  const docId = first?.docId ?? documents.active.id;
  const check = await sendCheck(docId);
  if (check !== 'ok') return void (ask.notice = blockedText(check));
  await refreshProfiles();
  // A tab switch, a lock or the flag turning on while the profiles were read: quietly nothing.
  const here = activeEditor();
  if ((here?.docId ?? documents.active.id) !== docId || neverSendOn(docId)) return;
  const profile = profileFor('quality');
  if (!profile) return showSetupCard();
  documents.beforeRead?.();
  const ed = here;
  let text: string;
  if (ed) {
    const d = docTarget(ed.view.state);
    if (d.capped) return void (ask.notice = t(ed.view.state.selection.main.empty ? 'assist.tooLong' : 'assist.selectionTooLong'));
    text = d.text;
  } else {
    text = documents.active.text;
    if (text.length > DOC_CAP) return void (ask.notice = t('assist.tooLong'));
  }
  const payload = payloadOf({ text, question: q });
  const origin = originOf(profile);
  askDoc = docId;
  if (!isAcknowledged(origin)) {
    pending = { profileId: profile.id, payload, docId, origin };
    ask.origin = origin;
    ask.host = hostOf(origin);
    ask.preview = sendPreview('ask', payload);
    ask.status = 'preview';
    return;
  }
  begin(profile.id, payload, docId, origin);
}

/** Send, in the first-use preview. */
export async function sendAsk(): Promise<void> {
  const p = pending;
  if (!p || ask.status !== 'preview') return;
  try {
    await acknowledge(p.origin);
  } catch {
    ask.failure = { kind: 'ackFailed', message: '' };
    ask.status = 'error';
    return;
  }
  // The dialog may have turned "Never send" on while the preview was open, or the tab may have changed.
  if (pending !== p || ask.status !== 'preview') return;
  pending = null;
  if (activeEditor()?.docId !== p.docId && activeEditor()) return void stopAsk();
  begin(p.profileId, p.payload, p.docId, p.origin);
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

// "Never send" turned on for the document the question is about: the request stops and a waiting preview goes.
ignores.subscribe(() => {
  if (askDoc !== '' && ignores.neverSend(askDoc) && ask.status !== 'idle') stopAsk();
});
