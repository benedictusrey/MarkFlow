// The writing actions of the Assist tab (A6, A8): rewrite, continue, summarise, outline and titles. One result card at
// a time, placed under the text it works on (editor/aiCard.ts). Nothing here changes the document until the user
// accepts, and nothing is sent until the profile is set up, the origin is agreed to and "Never send" is off.
import { untrack } from 'svelte';
import { activeEditor, editorEditable } from '../editor/active';
import { cardField, cardHooks, closeCardEffect, openCardEffect, restoreSelection } from '../editor/aiCard';
import { t } from '../i18n/t';
import { documents } from '../state/documents.svelte';
import { acknowledge, hostOf, isAcknowledged, neverSendOn, originOf, pathFor, profileFor, refreshProfiles, sendCheck } from './gate';
import { continueTarget, docTarget, headingPathAt, payloadOf, rewriteTarget, sendPreview } from './payload';
import { stopAsk } from './ask.svelte';
import { ignores } from '../suggest/engine.svelte';
import { blockedBar, calm, showSetupCard } from './setupCard';
import { startRun, type AiAction, type AiFailure, type AiPayload, type AiRun } from './run';

/** How the result goes into the document: over the text it came from, at the caret, or under the text. */
export type CardMode = 'replace' | 'insertAt' | 'below';
export type CardStatus = 'preview' | 'waiting' | 'streaming' | 'done' | 'error' | 'stale';

export interface CardModel {
  id: number;
  docId: string;
  /** The command's title key: what the card says it is doing. */
  titleKey: string;
  titleArgs?: Record<string, string>;
  action: AiAction;
  mode: CardMode;
  status: CardStatus;
  /** The text the card replaces (replace mode). */
  original: string;
  payload: AiPayload;
  profileId: string;
  origin: string;
  host: string;
  /** The exact text a first send shows. */
  preview: string;
  /** The reply so far; empty after a failure (a partial reply is never kept). */
  text: string;
  failure: AiFailure | null;
  /** Focus went to the card once already: a card that is drawn again does not take it back. */
  focused?: boolean;
}

export interface ActionDef {
  titleKey: string;
  titleArgs?: Record<string, string>;
  action: AiAction;
  mode: CardMode;
  /** The target language of a translation, by its English name. */
  language?: string;
}

export { showSetupCard };

export const card = $state<{ current: CardModel | null }>({ current: null });

let nextId = 1;
let run: AiRun | null = null;
let runToken = 0;

// ---- Where the card is ----------------------------------------------------------------------------------------

/** The editor, when it shows the document the card belongs to. */
function viewFor(m: CardModel | null) {
  const ed = activeEditor();
  return m && ed && ed.docId === m.docId ? ed.view : null;
}

function anchorOf(m: CardModel) {
  const v = viewFor(m);
  const f = v?.state.field(cardField, false);
  return v && f && f.id === m.id ? { v, f } : null;
}

/** Cut the reply loose from what is around it: a reply for a selection keeps the white space the selection had. */
function fitTo(original: string, reply: string): string {
  const lead = /^\s*/.exec(original)![0];
  const tail = /\s*$/.exec(original)![0];
  return lead + reply.trim() + (original.trim() === '' ? '' : tail);
}

// ---- Starting ---------------------------------------------------------------------------------------------------

function start(m: CardModel): void {
  run?.cancel();
  // The last look before anything leaves: the flag may have been turned on since the card opened.
  if (neverSendOn(m.docId)) {
    discardCard(false);
    return blockedBar('never');
  }
  const id = m.id;
  const token = ++runToken;
  const mine = () => token === runToken && card.current?.id === id;
  m.status = 'waiting';
  m.text = '';
  m.failure = null;
  run = startRun(m.profileId, m.action, m.payload, {
    onText: (full) => {
      if (!mine()) return;
      m.text = full;
      m.status = 'streaming';
    },
    onDone: (full) => {
      if (!mine()) return;
      if (full.trim() === '') {
        m.failure = { kind: 'empty', message: '' };
        m.status = 'error';
        return;
      }
      m.text = full;
      m.status = 'done';
    },
    onError: (failure) => {
      if (!mine()) return;
      // Whatever arrived before the failure is thrown away: half an answer is not an answer.
      m.text = '';
      m.failure = failure;
      m.status = 'error';
    },
  }, { docPath: pathFor(m.docId), origin: m.origin });
}

/** Still the same document on screen, still editable, still allowed to send: what every wait must come back to. */
const stillHere = (docId: string): boolean => activeEditor()?.docId === docId && editorEditable() && !neverSendOn(docId);

/** Run an Assist action: open the card under the text, and ask (after the first-use preview, once per provider). */
export async function runAction(def: ActionDef): Promise<void> {
  const first = activeEditor();
  if (!first || !editorEditable()) return;
  const docId = first.docId;
  const check = await sendCheck(docId);
  if (check !== 'ok') return blockedBar(check);
  await refreshProfiles();
  // A tab switch, a lock or the flag turning on during the waits: quietly nothing.
  if (!stillHere(docId)) return;
  const ed = activeEditor()!;
  const profile = profileFor('quality');
  if (!profile) return showSetupCard();
  const state = ed.view.state;
  const sel = state.selection.main;
  let from: number;
  let to: number;
  let payload: AiPayload;
  let original = '';
  if (def.mode === 'replace') {
    const target = rewriteTarget(state);
    if (!target || target.text.trim() === '') return void calm(t('assist.nothingSelected'));
    ({ from, to } = target);
    original = target.text;
    payload = payloadOf({ text: target.text, headingPath: target.headingPath, language: def.language ?? '' });
  } else if (def.mode === 'insertAt') {
    const c = continueTarget(state);
    if (c.before.trim() === '') return void calm(t('assist.nothingToContinue'));
    from = to = c.at;
    payload = payloadOf({ text: c.text, before: c.before, headingPath: c.headingPath });
  } else {
    const d = docTarget(state);
    if (d.capped) return void calm(t(sel.empty ? 'assist.tooLong' : 'assist.selectionTooLong'));
    if (d.text.trim() === '') return void calm(t('assist.nothingSelected'));
    from = sel.from;
    to = sel.to;
    payload = payloadOf({ text: d.text });
  }
  discardCard(false);
  const origin = originOf(profile);
  const id = nextId++;
  card.current = {
    id,
    docId: ed.docId,
    titleKey: def.titleKey,
    titleArgs: def.titleArgs,
    action: def.action,
    mode: def.mode,
    status: 'waiting',
    original,
    payload,
    profileId: profile.id,
    origin,
    host: hostOf(origin),
    preview: sendPreview(def.action, payload),
    text: '',
    failure: null,
  };
  const m = card.current;
  // The card is in the model before the editor draws its place, so the widget finds it.
  ed.view.dispatch({ effects: openCardEffect.of({ id, from, to, anchor: sel.anchor, head: sel.head }) });
  if (!isAcknowledged(origin)) m.status = 'preview';
  else start(m);
}

/** Send, in the first-use preview: the user agreed to this provider receiving text. */
export async function sendCard(): Promise<void> {
  const m = card.current;
  if (!m || m.status !== 'preview') return;
  try {
    await acknowledge(m.origin);
  } catch {
    m.failure = { kind: 'ackFailed', message: '' };
    m.status = 'error';
    return;
  }
  // The dialog may have turned "Never send" on while the preview was open: it is asked again, not assumed.
  const cur = card.current;
  if (!cur || cur.id !== m.id || !stillHere(cur.docId)) return;
  start(cur);
}

/** Ask again: the text is read again from where the card is, so a changed range is asked about as it now stands. */
export async function retryCard(): Promise<void> {
  const m = card.current;
  if (!m) return;
  const docId = m.docId;
  const check = await sendCheck(docId);
  if (check !== 'ok') {
    discardCard();
    return blockedBar(check);
  }
  await refreshProfiles();
  if (card.current?.id !== m.id || !stillHere(docId)) return;
  const profile = profileFor('quality');
  if (!profile) {
    discardCard();
    return showSetupCard();
  }
  const cur = card.current;
  cur.profileId = profile.id;
  const a = anchorOf(cur);
  if (cur.mode === 'replace' && a) {
    const now = a.v.state.doc.sliceString(a.f.from, a.f.to);
    cur.original = now;
    // The text may now sit under another heading.
    cur.payload = { ...cur.payload, text: now, headingPath: headingPathAt(a.v.state, a.f.from) };
    cur.preview = sendPreview(cur.action, cur.payload);
  }
  cur.origin = originOf(profile);
  cur.host = hostOf(cur.origin);
  if (!isAcknowledged(cur.origin)) {
    run?.cancel();
    cur.status = 'preview';
    return;
  }
  start(cur);
}

// ---- Finishing --------------------------------------------------------------------------------------------------

function close(m: CardModel, restore: boolean): void {
  run?.cancel();
  run = null;
  runToken++;
  const a = anchorOf(m);
  card.current = null;
  if (!a) return;
  a.v.dispatch({ effects: closeCardEffect.of(m.id), ...(restore ? { selection: restoreSelection(a.f, a.v.state.doc.length), scrollIntoView: true } : {}) });
  if (restore) activeEditor()?.focus();
}

/** Put the card away: the request stops, the document is untouched, and the keys go back to the writing. */
export function discardCard(restore = true): void {
  const m = card.current;
  if (m) close(m, restore);
}

/** Take the result into the document: one transaction, so one undo step. False when it could not (the text changed). */
export function acceptCard(): boolean {
  const m = card.current;
  if (!m || m.status !== 'done') return false;
  if (!editorEditable()) {
    calm(t('assist.card.readOnly'));
    return false;
  }
  const a = anchorOf(m);
  if (!a) return false;
  const { v, f } = a;
  const doc = v.state.doc;
  let change: { from: number; to: number; insert: string };
  if (m.mode === 'replace') {
    // The text must still be what the request was made for; if the user changed it, the result no longer fits.
    if (doc.sliceString(f.from, f.to) !== m.original) {
      m.status = 'stale';
      return false;
    }
    change = { from: f.from, to: f.to, insert: fitTo(m.original, m.text) };
  } else if (m.mode === 'insertAt') {
    const reply = m.text.replace(/\s+$/, '');
    const before = doc.sliceString(Math.max(0, f.from - 1), f.from);
    const space = before !== '' && !/\s/.test(before) && !/^[\s.,;:!?)\]]/.test(reply) ? ' ' : '';
    change = { from: f.from, to: f.from, insert: space + reply };
  } else {
    const line = doc.lineAt(f.to);
    const next = line.number < doc.lines && doc.line(line.number + 1).text.trim() !== '' ? '\n\n' : '';
    change = { from: line.to, to: line.to, insert: `\n\n${m.text.trim()}${next}` };
  }
  card.current = null;
  run = null;
  runToken++;
  v.dispatch({
    changes: change,
    selection: { anchor: change.from + change.insert.length },
    effects: closeCardEffect.of(m.id),
    userEvent: 'input.ai',
    scrollIntoView: true,
  });
  activeEditor()?.focus();
  return true;
}

/** Copy the result and leave the card where it is. */
export async function copyCard(): Promise<void> {
  const m = card.current;
  if (!m || m.status !== 'done') return;
  try {
    const { writeText } = await import('@tauri-apps/plugin-clipboard-manager');
    await writeText(m.text.trim());
  } catch {
    await navigator.clipboard?.writeText(m.text.trim()).catch(() => {});
  }
}

/** Another document came to the front: the request stops and the card goes (the editor keeps what is typed). */
export function cancelForSwitch(): void {
  const m = card.current;
  if (!m) return;
  run?.cancel();
  run = null;
  runToken++;
  card.current = null;
}

// "Never send" turned on, from the ribbon, the dialog or anywhere else: a card that is up for that document goes at once,
// a request that is streaming is cancelled, and a first-use preview cannot be sent.
ignores.subscribe(() => {
  const m = card.current;
  if (m && ignores.neverSend(m.docId)) discardCard(false);
});

cardHooks.live = (id) => card.current?.id === id;
cardHooks.discard = () => discardCard();

/** Start watching the tabs: a switch cancels the request. Returns the function that stops it. */
export function startAssist(): () => void {
  void refreshProfiles();
  return $effect.root(() => {
    let first = true;
    $effect(() => {
      void documents.activeId;
      if (first) {
        first = false;
        return;
      }
      untrack(() => {
        cancelForSwitch();
        stopAsk();
      });
    });
  });
}
