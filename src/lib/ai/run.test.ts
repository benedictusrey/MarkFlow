import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AiChunk } from './api';
import { startRun, type AiFailure } from './run';

type Channelish = { onmessage: (c: AiChunk) => void };
let calls: Array<[string, Record<string, unknown>]>;
let channels: Channelish[];
let ids: number;
let failRun: unknown;

beforeEach(() => {
  calls = [];
  channels = [];
  ids = 0;
  failRun = null;
  mockIPC((cmd, args) => {
    const a = (args ?? {}) as Record<string, unknown>;
    calls.push([cmd, a]);
    if (cmd === 'ai_run') {
      if (failRun) throw failRun;
      channels.push(a.channel as Channelish);
      return `r${++ids}`;
    }
    return null;
  });
});
afterEach(() => clearMocks());

const flush = () => new Promise((r) => setTimeout(r, 0));
const guard = { docPath: null, origin: 'https://x.test' };
const payload = { text: 'hi', headingPath: [], before: '', language: '', question: '' };

function record() {
  const got = { texts: [] as string[], done: null as string | null, error: null as AiFailure | null };
  return { got, handlers: { onText: (full: string) => got.texts.push(full), onDone: (full: string) => (got.done = full), onError: (e: AiFailure) => (got.error = e) } };
}

describe('a running AI request', () => {
  it('sends the profile, the action and the payload, and streams the text so far', async () => {
    const { got, handlers } = record();
    startRun('p1', 'improve', payload, handlers, { docPath: 'C:/a.md', origin: 'https://x.test' });
    await flush();
    expect(calls[0]![0]).toBe('ai_run');
    expect(calls[0]![1]).toMatchObject({ profileId: 'p1', action: 'improve', payload, docPath: 'C:/a.md', expectedOrigin: 'https://x.test' });
    channels[0]!.onmessage({ type: 'text', text: 'Hel' });
    channels[0]!.onmessage({ type: 'text', text: 'lo' });
    channels[0]!.onmessage({ type: 'done', usage: { inputTokens: 1, outputTokens: 2, stopReason: 'end_turn' } });
    expect(got.texts).toEqual(['Hel', 'Hello']);
    expect(got.done).toBe('Hello');
  });

  it('cancel stops the request by its id and ignores what still arrives', async () => {
    const { got, handlers } = record();
    const run = startRun('p1', 'improve', payload, handlers, guard);
    await flush();
    channels[0]!.onmessage({ type: 'text', text: 'one' });
    run.cancel();
    await flush();
    expect(calls.filter(([c]) => c === 'ai_cancel')).toEqual([['ai_cancel', { requestId: 'r1' }]]);
    channels[0]!.onmessage({ type: 'text', text: ' two' });
    channels[0]!.onmessage({ type: 'done', usage: { inputTokens: 0, outputTokens: 0, stopReason: null } });
    expect(got.texts).toEqual(['one']);
    expect(got.done).toBeNull();
  });

  it('cancelled before the id came back still cancels it when the id arrives', async () => {
    const { handlers } = record();
    const run = startRun('p1', 'improve', payload, handlers, guard);
    run.cancel();
    await flush();
    await flush();
    expect(calls.filter(([c]) => c === 'ai_cancel')).toEqual([['ai_cancel', { requestId: 'r1' }]]);
  });

  it('a refusal after some text reports the error and no partial text as a result', async () => {
    const { got, handlers } = record();
    startRun('p1', 'improve', payload, handlers, guard);
    await flush();
    channels[0]!.onmessage({ type: 'text', text: 'Some of it' });
    channels[0]!.onmessage({ type: 'error', error: { kind: 'Refused', message: 'The model declined this request.' } });
    expect(got.error).toEqual({ kind: 'refused', message: 'The model declined this request.', retryAfter: undefined });
    expect(got.done).toBeNull();
  });

  it('a done that says the model refused is an error too', async () => {
    const { got, handlers } = record();
    startRun('p1', 'improve', payload, handlers, guard);
    await flush();
    channels[0]!.onmessage({ type: 'text', text: 'x' });
    channels[0]!.onmessage({ type: 'done', usage: { inputTokens: 1, outputTokens: 1, stopReason: 'refusal' } });
    expect(got.error?.kind).toBe('refused');
    expect(got.done).toBeNull();
  });

  it('names the kinds of failure in plain categories, with the retry time', async () => {
    const kinds: Array<[string, string]> = [['Unauthorized', 'unauthorized'], ['NoKey', 'unauthorized'], ['RateLimited', 'rateLimited'], ['Timeout', 'timeout'], ['Network', 'network'], ['Http', 'network'], ['Malformed', 'network'], ['Invalid', 'setup'], ['Whatever', 'other']];
    for (const [kind, expected] of kinds) {
      const { got, handlers } = record();
      startRun('p1', 'improve', payload, handlers, guard);
      await flush();
      channels.at(-1)!.onmessage({ type: 'error', error: { kind, message: 'm', retryAfter: 7 } });
      expect(got.error?.kind, kind).toBe(expected);
      expect(got.error?.retryAfter).toBe(7);
    }
  });

  it('an error from the cancel itself is not shown', async () => {
    const { got, handlers } = record();
    startRun('p1', 'improve', payload, handlers, guard);
    await flush();
    channels[0]!.onmessage({ type: 'error', error: { kind: 'Cancelled', message: 'The request was cancelled.' } });
    expect(got.error).toBeNull();
  });

  it('a request the backend refuses to start is an error', async () => {
    failRun = { kind: 'NoKey', message: 'No key is saved.' };
    const { got, handlers } = record();
    startRun('p1', 'improve', payload, handlers, guard);
    await flush();
    expect(got.error?.kind).toBe('unauthorized');
  });

  it('a second run does not hear the first run\'s chunks', async () => {
    const a = record();
    const b = record();
    const first = startRun('p1', 'improve', payload, a.handlers, guard);
    await flush();
    first.cancel();
    startRun('p1', 'improve', payload, b.handlers, guard);
    await flush();
    channels[0]!.onmessage({ type: 'text', text: 'stale' });
    channels[1]!.onmessage({ type: 'text', text: 'fresh' });
    expect(a.got.texts).toEqual([]);
    expect(b.got.texts).toEqual(['fresh']);
  });
});

describe('what the backend refusing says', () => {
  it('maps never send, an unacknowledged provider and a changed address', async () => {
    const kinds: Array<[string, string]> = [['NeverSend', 'neverSend'], ['Unacknowledged', 'changed'], ['OriginChanged', 'changed']];
    for (const [kind, want] of kinds) {
      failRun = { kind, message: 'raw backend words' };
      const { got, handlers } = record();
      startRun('p1', 'improve', payload, handlers, guard);
      await flush();
      expect(got.error?.kind).toBe(want);
    }
  });
});

describe('setup problems', () => {
  it('map to their own kind, never to the backend words', async () => {
    for (const kind of ['Invalid', 'NotFound', 'Settings', 'Keychain']) {
      failRun = { kind, message: 'raw backend words' };
      const { got, handlers } = record();
      startRun('p1', 'improve', payload, handlers, guard);
      await flush();
      expect(got.error?.kind, kind).toBe('setup');
    }
  });
});
