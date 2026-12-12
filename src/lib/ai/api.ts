// The AI provider commands (src-tauri/src/ai/commands.rs). A key is sent once, by `aiProfileSave`; nothing here
// ever returns one.
import { invoke } from '@tauri-apps/api/core';

export type Wire = 'anthropicMessages' | 'openAiChat';
export type Auth = { kind: 'default' } | { kind: 'none' } | { kind: 'header'; name: string };

export interface Profile {
  /** Empty for a profile that has not been saved yet. */
  id: string;
  name: string;
  preset: string;
  wire: Wire;
  baseUrl: string;
  model: string;
  auth: Auth;
  keyRef: string | null;
  /** Custom only. */
  extraHeaders: Record<string, string>;
  /** Custom only. */
  extraBody: Record<string, unknown> | null;
  /** Anthropic only. */
  fallbacks: boolean;
}

export interface ProfileView extends Profile {
  hasKey: boolean;
}

export interface Preset {
  id: string;
  name: string;
  wire: Wire;
  baseUrl: string;
  auth: 'default' | 'none';
  defaultModel: string;
  local: boolean;
  custom: boolean;
}

export interface ModelInfo {
  id: string;
  name: string;
}

export interface TestReport {
  latencyMs: number;
  reply: string;
  model: string;
  modelCount: number;
  models: ModelInfo[];
  modelsError: string | null;
}

/** What the backend streams for a request (Task 20 consumes it). */
export type AiChunk =
  | { type: 'text'; text: string }
  | { type: 'done'; usage: { inputTokens: number; outputTokens: number; stopReason: string | null } }
  | { type: 'error'; error: { kind: string; message: string; retryAfter?: number } };

export const aiPresets = () => invoke<Preset[]>('ai_presets');
export const aiProfilesList = () => invoke<ProfileView[]>('ai_profiles_list');
/** `key` goes to the keychain and is not stored or returned. Omit it to keep the saved key. */
export const aiProfileSave = (profile: Profile, key?: string | null) => invoke<ProfileView>('ai_profile_save', { profile, key: key ?? null });
export const aiProfileDelete = (profileId: string) => invoke<void>('ai_profile_delete', { profileId });
export const aiKeyClear = (profileId: string) => invoke<ProfileView>('ai_key_clear', { profileId });
export const aiTest = (profileId: string) => invoke<TestReport>('ai_test', { profileId });
export const aiModels = (profileId: string) => invoke<ModelInfo[]>('ai_models', { profileId });

/** The words of a failed command: the backend's `{ kind, message }`, a string, or an Error. */
export function aiErrorMessage(e: unknown): string {
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
  return typeof e === 'string' ? e : String(e);
}

/** Models that accept `fallbacks: "default"` (mirrors `model_accepts_fallbacks` in profiles.rs). */
export function acceptsFallbacks(model: string): boolean {
  return model.startsWith('claude-fable-5') || model.startsWith('claude-mythos-5') || ['claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5'].includes(model);
}

/** Request body keys the extra JSON may not set (mirrors `PROTECTED_BODY_KEYS`). */
export const PROTECTED_BODY_KEYS = ['model', 'messages', 'system', 'stream', 'max_tokens', 'max_completion_tokens'];
const PROTECTED_HEADERS = ['x-api-key', 'authorization', 'proxy-authorization', 'host', 'content-length'];
/** Words in a header name that mean it carries a credential (mirrors CREDENTIAL_WORDS in profiles.rs). */
const CREDENTIAL_WORDS = ['token', 'key', 'secret', 'auth', 'password', 'cookie'];

export type JsonCheck = { ok: true; value: Record<string, unknown> | null } | { ok: false; message: string };

/** Checks the extra-headers box. Empty is fine and means none. */
export function checkExtraHeaders(text: string, authHeader: string | null, messages: { notObject: string; notText: string; replaces: (name: string) => string; credential: (name: string) => string; invalid: (reason: string) => string }): { ok: true; value: Record<string, string> } | { ok: false; message: string } {
  if (text.trim() === '') return { ok: true, value: {} };
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    return { ok: false, message: messages.invalid(e instanceof Error ? e.message : String(e)) };
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return { ok: false, message: messages.notObject };
  const blocked = [...PROTECTED_HEADERS, ...(authHeader ? [authHeader.toLowerCase()] : [])];
  for (const [k, val] of Object.entries(v)) {
    if (typeof val !== 'string') return { ok: false, message: messages.notText };
    if (blocked.includes(k.toLowerCase())) return { ok: false, message: messages.replaces(k) };
    if (CREDENTIAL_WORDS.some((w) => k.toLowerCase().includes(w))) return { ok: false, message: messages.credential(k) };
  }
  return { ok: true, value: v as Record<string, string> };
}

/** Checks the extra-body box. Empty is fine and means none. */
export function checkExtraBody(text: string, messages: { notObject: string; replaces: (name: string) => string; invalid: (reason: string) => string }): JsonCheck {
  if (text.trim() === '') return { ok: true, value: null };
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch (e) {
    return { ok: false, message: messages.invalid(e instanceof Error ? e.message : String(e)) };
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return { ok: false, message: messages.notObject };
  for (const k of PROTECTED_BODY_KEYS) if (k in v) return { ok: false, message: messages.replaces(k) };
  return { ok: true, value: v as Record<string, unknown> };
}
