// The checks that run in Rust as diagnostic sources (A7): Markdown hygiene beyond the editor's own two rules, spelling
// and style. The three share one request per scan (the changed, visible blocks and the outline of the document go out;
// diagnostics per block come back with positions from the start of the block), and each source reports its own kind.
import { t } from '../i18n/t';
import { suggestCheck, type NativeDiag } from '../ipc/suggest';
import { settings } from '../state/settings.svelte';
import { forgetAnchors, scanDocument, type Block } from './blocks';
import { docPath, suggestionEnabled } from './engine.svelte';
import { documents } from '../state/documents.svelte';
import { watcherEvents, workspace } from '../state/workspace.svelte';
import { notifySourcesChanged, registerDiagnosticSource } from './sources';
import type { DiagKind, Diagnostic, DiagnosticSource, Fix, SourceContext, TextRange } from './types';

/** The wording of a finding: the rule's string with its parameters. */
const messageOf = (d: NativeDiag): string => t(`suggest.rule.${d.rule}`, d.params);

function toDiagnostic(d: NativeDiag, block: Block): Diagnostic | null {
  const len = block.to - block.from;
  const inside = (n: number) => Number.isInteger(n) && n >= 0 && n <= len;
  if (!inside(d.from) || !inside(d.to) || d.to <= d.from) return null;
  const fixes: Fix[] = [];
  for (const f of d.fixes) {
    if (!f.changes.every((c) => inside(c.from) && inside(c.to) && c.from <= c.to)) continue;
    fixes.push({ label: t(f.key, f.params), safe: f.safe, changes: f.changes.map((c) => ({ from: block.from + c.from, to: block.from + c.to, insert: c.insert })) });
  }
  return { from: block.from + d.from, to: block.from + d.to, kind: d.kind, rule: d.rule, message: messageOf(d), fixes };
}

/** What was found for one block that was sent. */
interface Found {
  diags: NativeDiag[];
  /** The answer depends on what is on the disk (a link or a reference): it is not trusted for long. */
  disk: boolean;
  at: number;
}
/** What was found for each block that was sent, per document: the same block is not sent twice. */
interface Checked {
  /** Everything but the text that the answers depend on; when it changes, nothing here holds. */
  key: string;
  /** The generation of the spell checker the entries were made with. */
  spell: number | null;
  found: Map<string, Found>;
  /** The characters in the keys of `found`. */
  chars: number;
}
const checked = new Map<string, Checked>();
/** Bumped when something Rust knows changes without the editor noticing (a word added to the dictionary). */
let epoch = 0;
/** Blocks remembered per document before the memory is dropped. */
const REMEMBER_MAX = 4000;
/** Characters of the keys remembered per document (about 2 MB) before the memory is dropped. */
const REMEMBER_CHARS = 2_000_000;
/** How long what depends on the disk is trusted. */
const DISK_TTL_MS = 30_000;

/** Forget what was found, for one document or all: the next scan sends every block again. */
export function forgetChecked(docId?: string): void {
  if (docId === undefined) {
    checked.clear();
    epoch++;
    forgetAnchors();
  } else {
    checked.delete(docId);
    forgetAnchors(docId);
  }
}

/** Bumped by every refresh of what depends on the disk; an answer asked for before one is not kept for those blocks. */
let diskEpoch = 0;

/** Forget what depends on the disk, and have the editors that hold such blocks look at their documents again. */
export function refreshDiskChecks(): void {
  diskEpoch++;
  const holders = new Set<string>();
  for (const [docId, m] of checked) {
    for (const [k, f] of m.found) {
      if (f.disk) {
        holders.add(docId);
        m.found.delete(k);
        m.chars -= k.length;
      }
    }
  }
  if (holders.size > 0) notifySourcesChanged(holders);
}

/** Events come in bursts (a save, a build, a sync): one refresh follows when they have stopped. */
const REFRESH_DELAY_MS = 750;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleDiskRefresh(): void {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(refreshDiskChecks, REFRESH_DELAY_MS);
}

const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const parentOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
/** The last save: its echo from the file watcher (the file, or its folder) is not news. */
let lastSave: { at: number; path: string | null } = { at: 0, path: null };
const ECHO_MS = 2000;

function onSaved(path: string | null): void {
  lastSave = { at: Date.now(), path: path === null ? null : norm(path) };
  scheduleDiskRefresh();
}

function onWatched(paths: string[] | null): void {
  if (paths) {
    const root = workspace.root === null ? null : norm(workspace.root);
    const inside = paths.map(norm).filter((p) => root === null || p === root || p.startsWith(`${root}/`));
    if (inside.length === 0) return;
    const echo = lastSave.path !== null && Date.now() - lastSave.at < ECHO_MS && inside.every((p) => p === lastSave.path || p === parentOf(lastSave.path!));
    if (echo) return;
  }
  scheduleDiskRefresh();
}

function hashOf(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** Does what Rust says about this block depend on the rest of the document (its outline and anchors)? */
const usesOutline = (b: Block) => /Heading$|^LinkReference$/.test(b.kind) || b.text.includes('(#') || b.text.includes('(<#');
/** Does it depend on the disk (a file that may come or go)? */
const usesDisk = (b: Block) => b.kind === 'LinkReference' || b.text.includes('](');

async function ask(doc: unknown, changed: TextRange[], ctx: SourceContext): Promise<Diagnostic[]> {
  void doc;
  const families = { lint: suggestionEnabled('hygiene'), spelling: suggestionEnabled('spelling'), style: suggestionEnabled('style') };
  if (!families.lint && !families.spelling && !families.style) return [];
  const scan = scanDocument(ctx.state, ctx.docId, changed, ctx.visible);
  const blocks = scan.blocks;
  if (blocks.length === 0) return [];
  const s = settings.suggestions;
  const path = docPath(ctx.docId);
  const key = [s.intensity, s.spellingLanguage, families.lint, families.spelling, families.style, path, epoch].join('|');
  let memory = checked.get(ctx.docId);
  if (!memory || memory.key !== key) {
    memory = { key, spell: null, found: new Map(), chars: 0 };
    checked.set(ctx.docId, memory);
  }
  const outlineKey = hashOf(scan.outline.map((h) => `${h.level}\u0001${h.slug}\u0001${h.text}`).join('\u0002') + '\u0003' + scan.anchors.join('\u0002'));
  const ordinal = new Map(scan.outline.map((h, i) => [h.block, i]));
  const keyOf = (b: Block) => `${b.kind}\u0000${b.text}${usesOutline(b) ? `\u0000${outlineKey}\u0000${ordinal.get(b.id) ?? -1}` : ''}`;
  const keys = new Map(blocks.map((b) => [b.id, keyOf(b)]));
  const now = Date.now();
  const known = (b: Block): Found | undefined => {
    const f = memory.found.get(keys.get(b.id)!);
    if (f && f.disk && now - f.at > DISK_TTL_MS) return undefined;
    return f;
  };
  // What is remembered now is what these blocks show, whatever the answer does to the memory afterwards.
  const remembered = new Map(blocks.map((b) => [b.id, known(b)?.diags]));
  const fresh = blocks.filter((b) => remembered.get(b.id) === undefined);
  const asked = diskEpoch;
  const got = new Map<number, NativeDiag[]>();
  if (fresh.length > 0) {
    const answer = await suggestCheck({
      docId: ctx.docId,
      blocks: fresh.map(({ id, kind, text }) => ({ id, kind, text })),
      level: s.intensity,
      outline: scan.outline,
      anchors: scan.anchors,
      outlineComplete: scan.complete,
      docPath: path,
      language: s.spellingLanguage,
      families,
    });
    if (answer && Array.isArray(answer.blocks)) {
      // The spell checker moved on (a word was added, it went away or came back): what was found before is stale.
      const moved = memory.spell !== null && memory.spell !== answer.spell.generation;
      if (moved) {
        memory.found.clear();
        memory.chars = 0;
        // The blocks that were remembered are shown as they were; the next scan sends them with the new generation.
        queueMicrotask(() => notifySourcesChanged(new Set([ctx.docId])));
      }
      memory.spell = answer.spell.generation;
      // An answer made without the checker, or against an outline that was not whole, is used once and not kept.
      const keepSpelling = !families.spelling || answer.spell.available;
      const sent = new Set(fresh.map((b) => b.id));
      for (const r of answer.blocks) {
        if (!sent.has(r.id)) continue;
        got.set(r.id, r.diags);
        const b = blocks.find((x) => x.id === r.id)!;
        if (!keepSpelling || (!scan.complete && usesOutline(b)) || (usesDisk(b) && asked !== diskEpoch)) continue;
        const k = keys.get(r.id)!;
        if (memory.found.size >= REMEMBER_MAX || memory.chars + k.length > REMEMBER_CHARS) {
          memory.found.clear();
          memory.chars = 0;
        }
        if (!memory.found.has(k)) memory.chars += k.length;
        memory.found.set(k, { diags: r.diags, disk: usesDisk(b), at: now });
      }
    }
  }
  const out: Diagnostic[] = [];
  for (const block of blocks) {
    for (const d of got.get(block.id) ?? remembered.get(block.id) ?? []) {
      const diag = toDiagnostic(d, block);
      if (diag) out.push(diag);
    }
  }
  return out;
}

/** One request per scan: the sources of one scan are handed the same `changed` array, and share its answer. */
const shared = new WeakMap<TextRange[], Promise<Diagnostic[]>>();

function source(id: string, kind: DiagKind): DiagnosticSource {
  return {
    id,
    kind,
    async run(doc, changed, ctx) {
      if (!ctx || !suggestionEnabled(kind)) return [];
      let all = shared.get(changed);
      if (!all) {
        all = ask(doc, changed, ctx);
        shared.set(changed, all);
      }
      return (await all).filter((d) => d.kind === kind);
    },
  };
}

/** Heading jumps and repeats, images without alt text, broken links and anchors, unclosed fences, bare URLs, mixed markers. */
export const lintSource = source('lint', 'hygiene');
/** Misspellings (the system's checker) and repeated words. */
export const spellingSource = source('spelling', 'spelling');
/** Long sentences, filler words and passive voice (Helpful, English). */
export const styleSource = source('style', 'style');

/** Put the three sources to work; the returned function takes them away again. */
export function registerNativeSources(): () => void {
  const offs = [registerDiagnosticSource(lintSource), registerDiagnosticSource(spellingSource), registerDiagnosticSource(styleSource)];
  // What looked at the disk is looked at again when the window comes back, a document was saved, or the files under
  // the folder (or the folder itself) changed.
  window.addEventListener('focus', scheduleDiskRefresh);
  documents.savedListeners.add(onSaved);
  watcherEvents.add(onWatched);
  return () => {
    offs.forEach((off) => off());
    clearTimeout(refreshTimer);
    lastSave = { at: 0, path: null };
    window.removeEventListener('focus', scheduleDiskRefresh);
    documents.savedListeners.delete(onSaved);
    watcherEvents.delete(onWatched);
  };
}
