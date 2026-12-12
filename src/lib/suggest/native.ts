// The checks that run in Rust as diagnostic sources (A7): Markdown hygiene beyond the editor's own two rules, spelling
// and style. The three share one request per scan (the changed, visible blocks and the outline of the document go out;
// diagnostics per block come back with positions from the start of the block), and each source reports its own kind.
import { t } from '../i18n/t';
import { suggestCheck, type NativeDiag } from '../ipc/suggest';
import { settings } from '../state/settings.svelte';
import { collectBlocks, outlineOf, type Block } from './blocks';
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

async function ask(doc: unknown, changed: TextRange[], ctx: SourceContext): Promise<Diagnostic[]> {
  void doc;
  const families = { lint: suggestionEnabled('hygiene'), spelling: suggestionEnabled('spelling'), style: suggestionEnabled('style') };
  if (!families.lint && !families.spelling && !families.style) return [];
  const blocks = collectBlocks(ctx.state, changed, ctx.visible);
  if (blocks.length === 0) return [];
  const s = settings.suggestions;
  const answer = await suggestCheck({
    docId: ctx.docId,
    blocks: blocks.map(({ id, kind, text }) => ({ id, kind, text })),
    level: s.intensity,
    outline: outlineOf(ctx.state),
    docPath: docPath(ctx.docId),
    language: s.spellingLanguage,
    families,
  });
  if (!Array.isArray(answer)) return [];
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const out: Diagnostic[] = [];
  for (const r of answer) {
    const block = byId.get(r.id);
    if (!block) continue;
    for (const d of r.diags) {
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
