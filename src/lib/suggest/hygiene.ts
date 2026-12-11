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
const NON_PORTABLE: RegExp[] = [
  /(?<![=\\])==(?=\S)([^=\n]+?)(?<=\S)==(?!=)/g,
  /(?<![\\[^])\^([^\s^[\]]+)\^/g,
  /(?<![~\\])~([^\s~]+)~(?!~)/g,
];

const HEADING = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const LIST_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const QUOTE = /^ {0,3}>/;
const THEMATIC = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const SETEXT = /^ {0,3}(?:=+|-+) *$/;
const TABLE = /^ {0,3}\|/;
const TABLE_DELIM = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*$/;

/** A line that starts a block of its own, so a paragraph does not run on into it. */
const startsBlock = (line: string): boolean =>
  HEADING.test(line) ||
  LIST_ITEM.test(line) ||
  FENCE.test(line) ||
  QUOTE.test(line) ||
  THEMATIC.test(line) ||
  SETEXT.test(line) ||
  TABLE.test(line) ||
  TABLE_DELIM.test(line);

/** A line that can hold a hard line break at all: paragraph text, not a heading, a rule or a table row. */
const isParagraphText = (line: string): boolean =>
  !HEADING.test(line) && !THEMATIC.test(line) && !SETEXT.test(line) && !TABLE.test(line) && !TABLE_DELIM.test(line);

/** The same-length text with inline code and math blanked out, so the patterns do not see into them. */
function maskInline(line: string): string {
  return line.replace(/(`+)[^`]*?\1|\$\$[^$]*\$\$|\$[^$\n]+\$/g, (m) => ' '.repeat(m.length));
}

function lineDiagnostics(text: string, start: number, following: string | null, out: Diagnostic[]): void {
  // Inside a quote the next line is judged without its marker: `> a  ` then `> b` is one paragraph.
  const nextLine = following !== null && QUOTE.test(text) && QUOTE.test(following) ? following.replace(/^ {0,3}> ?/, '') : following;
  const trimmed = text.replace(/[ \t]+$/, '');
  const trail = text.slice(trimmed.length);
  // Two or more spaces after text, with more of the same paragraph below, are a hard line break (CommonMark).
  // Only spaces count: a tab, or a single space, is never one. Before a blank line, a block start or the end of
  // the document it is just trailing whitespace.
  const hardBreak =
    trail.length >= 2 &&
    /^ +$/.test(trail) &&
    trimmed.length > 0 &&
    isParagraphText(text) &&
    nextLine !== null &&
    nextLine.trim() !== '' &&
    !startsBlock(nextLine);
  if (trail.length > 0 && !hardBreak) {
    const from = start + trimmed.length;
    out.push({
      from,
      to: start + text.length,
      kind: 'hygiene',
      rule: RULE_TRAILING,
      message: t('suggest.trailingSpaces'),
      // Lossless: the rendered document is the same without them, so fix-all may apply it.
      fixes: [{ label: t('suggest.fix.removeTrailing'), safe: true, changes: [{ from, to: start + text.length, insert: '' }] }],
    });
  }
  if (!/[=^~]/.test(text)) return;
  const masked = maskInline(text);
  for (const re of NON_PORTABLE) {
    re.lastIndex = 0;
    for (let m = re.exec(masked); m; m = re.exec(masked)) {
      // A hint only: removing the marks changes what the author meant, so there is nothing to fix automatically.
      out.push({
        from: start + m.index,
        to: start + m.index + m[0].length,
        kind: 'hygiene',
        rule: RULE_NON_PORTABLE,
        message: t('hint.nonPortable'),
        fixes: [],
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
  let prevBlank = true;
  let inCode = false; // inside an indented code block
  let inList = false; // an indented line after a blank is then list content, not code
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
      prevBlank = false;
      inCode = false;
      continue;
    }
    if (text.trim() === '') {
      // A whitespace-only line is trailing whitespace too, except inside indented code.
      if (!inCode && text.length > 0 && wanted(line.from, line.to)) lineDiagnostics(text, line.from, null, out);
      prevBlank = true;
      continue;
    }
    const indented = /^(?: {4}|\t)/.test(text);
    if (indented && !inList && (prevBlank || inCode)) {
      inCode = true;
      prevBlank = false;
      continue;
    }
    inCode = false;
    if (LIST_ITEM.test(text)) inList = true;
    else if (!indented && prevBlank) inList = false;
    prevBlank = false;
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
