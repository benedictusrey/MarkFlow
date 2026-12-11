// The built-in Markdown hygiene source: trailing spaces and syntax GitHub does not render. Line based, so a block
// is checked without a parse; code and front matter are skipped.
import type { Text } from '@codemirror/state';
import { t } from '../i18n/t';
import { registerDiagnosticSource } from './sources';
import type { Diagnostic, DiagnosticSource, TextRange } from './types';

export const RULE_TRAILING = 'hygiene.trailing-spaces';
export const RULE_NON_PORTABLE = 'hygiene.non-portable';

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** ==highlight==, ^super^ and ~sub~: not rendered on GitHub. Footnote marks ([^1]) and ~~strike~~ are not these. */
const NON_PORTABLE: Array<{ re: RegExp; inner: number }> = [
  { re: /(?<![=\\])==(?=\S)([^=\n]+?)(?<=\S)==(?!=)/g, inner: 1 },
  { re: /(?<![\\[^])\^([^\s^[\]]+)\^/g, inner: 1 },
  { re: /(?<![~\\])~([^\s~]+)~(?!~)/g, inner: 1 },
];

/** The same-length text with inline code and math blanked out, so the patterns do not see into them. */
function maskInline(line: string): string {
  return line.replace(/(`+)[^`]*?\1|\$\$[^$]*\$\$|\$[^$\n]+\$/g, (m) => ' '.repeat(m.length));
}

function lineDiagnostics(text: string, start: number, nextLine: string | null, out: Diagnostic[]): void {
  const trimmed = text.replace(/[ \t]+$/, '');
  const trail = text.length - trimmed.length;
  // Two spaces after text and more of the paragraph below: a hard line break.
  const hardBreak = trail === 2 && text.endsWith('  ') && trimmed.length > 0 && nextLine !== null && nextLine.trim() !== '';
  if (trail > 0 && !hardBreak) {
    const from = start + trimmed.length;
    out.push({
      from,
      to: start + text.length,
      kind: 'hygiene',
      rule: RULE_TRAILING,
      message: t('suggest.trailingSpaces'),
      fixes: [{ label: t('suggest.fix.removeTrailing'), changes: [{ from, to: start + text.length, insert: '' }] }],
    });
  }
  if (!/[=^~]/.test(text)) return;
  const masked = maskInline(text);
  for (const { re, inner } of NON_PORTABLE) {
    re.lastIndex = 0;
    for (let m = re.exec(masked); m; m = re.exec(masked)) {
      out.push({
        from: start + m.index,
        to: start + m.index + m[0].length,
        kind: 'hygiene',
        rule: RULE_NON_PORTABLE,
        message: t('hint.nonPortable'),
        fixes: [{ label: t('suggest.fix.removeMarks'), changes: [{ from: start + m.index, to: start + m.index + m[0].length, insert: m[inner]! }] }],
      });
    }
  }
}

export function checkHygiene(doc: Text, ranges: TextRange[]): Diagnostic[] {
  if (ranges.length === 0) return [];
  const last = Math.min(doc.length, Math.max(...ranges.map((r) => r.to)));
  const lastLine = doc.lineAt(last).number;
  const wanted = (from: number, to: number) => ranges.some((r) => r.from <= to && from <= r.to);
  const out: Diagnostic[] = [];
  let fence: { ch: string; len: number } | null = null;
  let frontMatter = doc.lines > 0 && doc.line(1).text.trimEnd() === '---';
  for (let n = 1; n <= lastLine; n++) {
    const line = doc.line(n);
    const text = line.text;
    if (n === 1 && frontMatter) continue;
    if (frontMatter) {
      if (/^(---|\.\.\.)\s*$/.test(text)) frontMatter = false;
      continue;
    }
    const open = FENCE.exec(text);
    if (fence) {
      if (open && open[1]![0] === fence.ch && open[1]!.length >= fence.len && text.trim() === open[1]) fence = null;
      continue;
    }
    if (open) {
      fence = { ch: open[1]![0]!, len: open[1]!.length };
      continue;
    }
    if (wanted(line.from, line.to)) lineDiagnostics(text, line.from, n < doc.lines ? doc.line(n + 1).text : null, out);
  }
  return out;
}

export const hygieneSource: DiagnosticSource = {
  id: 'hygiene',
  kind: 'hygiene',
  run: (doc, changed) => checkHygiene(doc, changed),
};

/** Put the built-in hygiene source to work; the returned function takes it away again. */
export const registerBuiltinSources = (): (() => void) => registerDiagnosticSource(hygieneSource);
