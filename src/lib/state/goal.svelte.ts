// The word goal of a document: kept by path in the settings, and for the session only while it has no file.
import type { Doc } from './documents.svelte';
import { settings, update } from './settings.svelte';

export const GOAL_MAX = 1_000_000;
const untitled: Record<string, number> = $state({});

export const goalOf = (doc: Pick<Doc, 'id' | 'path'>): number => (doc.path === null ? untitled[doc.id] : settings.writing.goals[doc.path]) ?? 0;

/** Set the goal in words; 0 removes it. */
export async function setGoal(doc: Pick<Doc, 'id' | 'path'>, words: number): Promise<void> {
  const n = Math.min(GOAL_MAX, Math.max(0, Math.round(words) || 0));
  if (doc.path === null) untitled[doc.id] = n;
  else await update({ writing: { goals: { [doc.path]: n || null } } });
}

/** An untitled document was saved: its goal goes with it. */
export function goalFollows(doc: Pick<Doc, 'id' | 'path'>): void {
  const n = untitled[doc.id];
  delete untitled[doc.id];
  if (n && doc.path !== null) void setGoal(doc, n);
}
