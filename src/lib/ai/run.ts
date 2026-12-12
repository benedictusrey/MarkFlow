// One AI request from the page: starts it, streams the text so far to the caller, and stops it on demand.
// Two things the backend does not do for us: `ai_cancel` gives no word back, and chunks can still arrive after it,
// so every run has its own channel and a flag; whatever reaches a run that was cancelled or finished is dropped.
import { Channel, invoke } from '@tauri-apps/api/core';
import type { AiChunk } from './api';

/** The words of `ai_run`: one per prompt in `src-tauri/src/ai/prompts.rs`. */
export type AiAction =
  | 'ghost' | 'improve' | 'shorten' | 'expand' | 'fixGrammar' | 'toneFormal' | 'toneFriendly' | 'toneConcise' | 'toneConfident'
  | 'continue' | 'summarise' | 'outline' | 'titles' | 'translate' | 'ask';

/** Mirrors the Rust `Payload`. */
export interface AiPayload {
  text: string;
  headingPath: string[];
  before: string;
  language: string;
  question: string;
}

export type FailureKind = 'unauthorized' | 'rateLimited' | 'timeout' | 'refused' | 'network' | 'neverSend' | 'setup' | 'changed' | 'empty' | 'ackFailed' | 'other';
export interface AiFailure {
  kind: FailureKind;
  message: string;
  /** Seconds, for a provider that is limiting requests. */
  retryAfter?: number;
}

/** What the backend checks again before it sends: the document it is for and the provider origin agreed to. */
export interface RunGuard {
  /** The file of the document (null for an untitled one: the page's own check is then the only one). */
  docPath: string | null;
  /** `scheme://host[:port]` the user agreed to send text to. */
  origin: string;
}

export interface RunHandlers {
  /** The text so far (all of it, not the new piece). */
  onText(full: string): void;
  onDone(full: string): void;
  /** The request failed or the model refused. Any text that came before is not to be used. */
  onError(failure: AiFailure): void;
}

export interface AiRun {
  /** Stop it. Nothing is delivered after this. */
  cancel(): void;
  readonly active: boolean;
}

const KINDS: Record<string, FailureKind> = {
  Unauthorized: 'unauthorized',
  NoKey: 'unauthorized',
  RateLimited: 'rateLimited',
  Timeout: 'timeout',
  Refused: 'refused',
  Network: 'network',
  Http: 'network',
  Malformed: 'network',
  NeverSend: 'neverSend',
  Invalid: 'setup',
  NotFound: 'setup',
  Settings: 'setup',
  Keychain: 'setup',
  Unacknowledged: 'changed',
  OriginChanged: 'changed',
};

/** A failure as the card says it. `Cancelled` is null: the user asked for that, it is not news. */
export function toFailure(e: unknown): AiFailure | null {
  const o = e && typeof e === 'object' ? (e as { kind?: unknown; message?: unknown; retryAfter?: unknown }) : {};
  const kind = typeof o.kind === 'string' ? o.kind : '';
  if (kind === 'Cancelled') return null;
  const message = typeof o.message === 'string' ? o.message : typeof e === 'string' ? e : e instanceof Error ? e.message : '';
  return { kind: KINDS[kind] ?? 'other', message, retryAfter: typeof o.retryAfter === 'number' ? o.retryAfter : undefined };
}

export function startRun(profileId: string, action: AiAction, payload: AiPayload, handlers: RunHandlers, guard: RunGuard): AiRun {
  let alive = true;
  let cancelled = false;
  let requestId: string | null = null;
  let text = '';
  const stop = () => {
    if (requestId !== null) void invoke('ai_cancel', { requestId }).catch(() => {});
  };
  const channel = new Channel<AiChunk>();
  channel.onmessage = (chunk) => {
    if (!alive) return;
    if (chunk.type === 'text') {
      text += chunk.text;
      handlers.onText(text);
    } else if (chunk.type === 'done') {
      alive = false;
      // A refusal can end a stream as a normal stop: the text before it is not an answer.
      if (chunk.usage.stopReason === 'refusal') handlers.onError({ kind: 'refused', message: '' });
      else handlers.onDone(text);
    } else {
      alive = false;
      const failure = toFailure(chunk.error);
      if (failure) handlers.onError(failure);
    }
  };
  invoke<string>('ai_run', { profileId, action, payload, docPath: guard.docPath, expectedOrigin: guard.origin, channel })
    .then((id) => {
      requestId = id;
      if (cancelled) stop();
    })
    .catch((e: unknown) => {
      if (!alive) return;
      alive = false;
      const failure = toFailure(e);
      if (failure) handlers.onError(failure);
    });
  return {
    cancel() {
      if (!alive) return;
      alive = false;
      cancelled = true;
      stop();
    },
    get active() {
      return alive;
    },
  };
}
