// The checks that run in Rust as diagnostic sources (A7): Markdown hygiene beyond the editor's own two rules, spelling
// and style. The three share one request per scan (the changed, visible blocks and the outline of the document go out;
// diagnostics per block come back with positions from the start of the block), and each source reports its own kind.
import { t } from '../i18n/t';
import { suggestCheck, type NativeDiag } from '../ipc/suggest';
import { settings } from '../state/settings.svelte';
import { scanDocument, type Block } from './blocks';
import { docPath, suggestionEnabled } from './engine.svelte';
import { registerDiagnosticSource } from './sources';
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

/** What was found for each block that was sent, per document: the same block is not sent twice. */
interface Checked {
  /** Everything but the text that the answers depend on; when it changes, nothing here holds. */
  key: string;
  found: Map<string, NativeDiag[]>;
}
const checked = new Map<string, Checked>();
/** Bumped when something Rust knows changes without the editor noticing (a word added to the dictionary). */
let epoch = 0;
/** Blocks remembered per document before the memory is dropped. */
const REMEMBER_MAX = 4000;

/** Forget what was found, for one document or all: the next scan sends every block again. */
export function forgetChecked(docId?: string): void {
  if (docId === undefined) {
    checked.clear();
    epoch++;
  } else checked.delete(docId);
}

function hashOf(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** Does what Rust says about this block depend on the rest of the document (its outline and anchors)? */
const usesOutline = (b: Block) => /Heading$|^LinkReference$/.test(b.kind) || b.text.includes('(#') || b.text.includes('(<#');

async function ask(doc: unknown, changed: TextRange[], ctx: SourceContext): Promise<Diagnostic[]> {
  void doc;
  const families = { lint: suggestionEnabled('hygiene'), spelling: suggestionEnabled('spelling'), style: suggestionEnabled('style') };
  if (!families.lint && !families.spelling && !families.style) return [];
  const scan = scanDocument(ctx.state, changed, ctx.visible);
  const blocks = scan.blocks;
  if (blocks.length === 0) return [];
  const s = settings.suggestions;
  const path = docPath(ctx.docId);
  const key = [s.intensity, s.spellingLanguage, families.lint, families.spelling, families.style, path, epoch].join('|');
  let memory = checked.get(ctx.docId);
  if (!memory || memory.key !== key) {
    memory = { key, found: new Map() };
    checked.set(ctx.docId, memory);
  }
  const outlineKey = hashOf(scan.outline.map((h) => `${h.level}\u0001${h.slug}\u0001${h.text}`).join('\u0002') + '\u0003' + scan.anchors.join('\u0002'));
  const ordinal = new Map(scan.outline.map((h, i) => [h.block, i]));
  const keyOf = (b: Block) => `${b.kind}\u0000${b.text}${usesOutline(b) ? `\u0000${outlineKey}\u0000${ordinal.get(b.id) ?? -1}` : ''}`;
  const keys = new Map(blocks.map((b) => [b.id, keyOf(b)]));
  const fresh = blocks.filter((b) => !memory.found.has(keys.get(b.id)!));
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
    if (Array.isArray(answer)) {
      const sent = new Set(fresh.map((b) => b.id));
      for (const r of answer) {
        if (!sent.has(r.id)) continue;
        got.set(r.id, r.diags);
        // What was judged against an outline that was not whole is not kept.
        const b = blocks.find((x) => x.id === r.id)!;
        if (scan.complete || !usesOutline(b)) {
          if (memory.found.size >= REMEMBER_MAX) memory.found.clear();
          memory.found.set(keys.get(r.id)!, r.diags);
        }
      }
    }
  }
  const out: Diagnostic[] = [];
  for (const block of blocks) {
    for (const d of got.get(block.id) ?? memory.found.get(keys.get(block.id)!) ?? []) {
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
  return () => offs.forEach((off) => off());
}
