// The built-in Markdown hygiene source: trailing spaces and syntax GitHub does not render. Line based, so a block
// is checked without a parse; code, HTML blocks and front matter are skipped.
import type { Text } from '@codemirror/state';
import { t } from '../i18n/t';
import { registerNativeSources } from './native';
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
const QUOTE = /^ {0,3}>/;
const THEMATIC = /^ {0,3}([-*_])(?: *\1){2,} *$/;
const SETEXT = /^ {0,3}(?:=+|-+) *$/;
/** Only an item with content, and an ordered one only when it starts at 1, can interrupt a paragraph (CommonMark 5.2). */
const INTERRUPTING_ITEM = /^ {0,3}(?:[-*+]|1[.)])[ \t]+\S/;
const ANY_ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const TABLE_DELIM = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
/** A fence that can interrupt: a backtick fence may not have a backtick in its info string. */
const OPENING_FENCE = /^ {0,3}(?:`{3,}[^`]*|~{3,}.*)$/;

const HTML_BLOCK_NAMES =
  'address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul';
/** HTML blocks that end at a marker (types 1 to 5): how they start, and how they end. */
const HTML_UNTIL: Array<[RegExp, RegExp]> = [
  [/^ {0,3}<(?:script|pre|style|textarea)(?:[ \t>]|$)/i, /<\/(?:script|pre|style|textarea)>/i],
  [/^ {0,3}<!--/, /-->/],
  [/^ {0,3}<\?/, /\?>/],
  [/^ {0,3}<!\[CDATA\[/, /\]\]>/],
  [/^ {0,3}<![A-Za-z]/, />/],
];
const HTML_TYPE_6 = new RegExp(`^ {0,3}</?(?:${HTML_BLOCK_NAMES})(?:[ \\t]|/?>|$)`, 'i');
const HTML_TYPE_7 = /^ {0,3}(?:<[A-Za-z][A-Za-z0-9-]*(?:[ \t][^>]*)?\/?>|<\/[A-Za-z][A-Za-z0-9-]*[ \t]*>)[ \t]*$/;

interface HtmlBlock {
  /** The marker that ends the block, or null: it ends at the next blank line. */
  until: RegExp | null;
}

/** The HTML block that starts on this line, if one does (type 7 cannot interrupt a paragraph). */
function htmlStart(line: string, afterBlank: boolean): HtmlBlock | null {
  // Indexed, not `for (const [start, end] of …)`: this runs for every line, and until the loop is optimised each
  // destructuring makes an iterator and its result objects.
  for (let i = 0; i < HTML_UNTIL.length; i++) if (HTML_UNTIL[i]![0].test(line)) return { until: HTML_UNTIL[i]![1] };
  if (HTML_TYPE_6.test(line)) return { until: null };
  if (afterBlank && HTML_TYPE_7.test(line)) return { until: null };
  return null;
}

const cellCount = (row: string): number => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).length;

/**
 * Does `next` (with `after` below it) start something that ends the paragraph above? Only what CommonMark lets
 * interrupt a paragraph counts: anything else is a continuation, and two trailing spaces before it are a hard
 * break that must stay.
 */
function interrupts(next: string, after: string | null): boolean {
  if (HEADING.test(next) || QUOTE.test(next) || THEMATIC.test(next) || SETEXT.test(next) || OPENING_FENCE.test(next) || INTERRUPTING_ITEM.test(next)) return true;
  if (HTML_UNTIL.some(([start]) => start.test(next)) || HTML_TYPE_6.test(next)) return true;
  // A table takes the paragraph's last line as its header only when the delimiter row follows and the cells agree.
  return next.includes('|') && after !== null && after.includes('|') && TABLE_DELIM.test(after) && cellCount(next) === cellCount(after);
}

/** A line that can hold a hard line break at all: paragraph text, not a heading or a rule. */
const isParagraphText = (line: string): boolean => !HEADING.test(line) && !THEMATIC.test(line) && !SETEXT.test(line);

/** The same-length text with inline code and math blanked out, so the patterns do not see into them. */
function maskInline(line: string): string {
  return line.replace(/(`+)[^`]*?\1|\$\$[^$]*\$\$|\$[^$\n]+\$/g, (m) => ' '.repeat(m.length));
}

/** An inline code span or a math span that was opened and not yet closed. */
type Span = { ch: string; len: number } | null;

/**
 * Which span is still open after `text`, given the one open before it. Whitespace inside a code or math span is
 * part of the span (it can run over a line end), so it is never trailing whitespace. Deliberately cautious: a
 * backtick or dollar run with no closer counts as open until the paragraph ends, which only means a miss.
 */
function scanSpans(text: string, carry: Span): Span {
  let open = carry;
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (c === '\\' && (open === null || open.ch === '$')) {
      i += 2;
      continue;
    }
    if (c === '`' || c === '$') {
      let j = i;
      while (text[j] === c) j++;
      if (open === null) open = { ch: c, len: j - i };
      else if (open.ch === c && open.len === j - i) open = null;
      i = j;
      continue;
    }
    i++;
  }
  return open;
}

function lineDiagnostics(text: string, start: number, following: string | null, afterFollowing: string | null, inSpan: boolean, out: Diagnostic[]): void {
  // Inside a quote the next lines are judged without their marker: `> a  ` then `> b` is one paragraph.
  const quoted = QUOTE.test(text);
  const unquote = (l: string | null) => (l !== null && quoted && QUOTE.test(l) ? l.replace(/^ {0,3}> ?/, '') : l);
  const nextLine = unquote(following);
  const after = unquote(afterFollowing);
  const trimmed = text.replace(/[ \t]+$/, '');
  const trail = text.slice(trimmed.length);
  // Flag only whitespace whose removal leaves the rendered page as it was. Two or more spaces at the end, with more
  // of the paragraph below, are a hard line break (CommonMark). A backslash before the whitespace would turn into a
  // hard break once the whitespace is gone. Anything else (a single space, tabs, before a blank line, a block that
  // really interrupts, the end of the document) is trailing whitespace the renderer drops.
  const hardBreak =
    / {2,}$/.test(trail) && trimmed.length > 0 && isParagraphText(text) && nextLine !== null && nextLine.trim() !== '' && !interrupts(nextLine, after);
  if (trail.length > 0 && !hardBreak && !inSpan && !trimmed.endsWith('\\')) {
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
  const lineText = (n: number): string | null => (n <= doc.lines ? doc.line(n).text : null);
  const out: Diagnostic[] = [];
  let fence: { ch: string; len: number } | null = null;
  let frontMatter = doc.lines > 0 && doc.line(1).text.trimEnd() === '---';
  let prevBlank = true;
  let inCode = false; // inside an indented code block
  let inList = false; // an indented line after a blank is then list content, not code
  let html: HtmlBlock | null = null; // inside an HTML block: its text goes out as written
  let span: Span = null; // a code or math span left open by the lines above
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
    if (html) {
      const blank = text.trim() === '';
      if (html.until === null ? blank : html.until.test(text)) html = null;
      prevBlank = blank;
      span = null;
      continue;
    }
    if (open) {
      span = null;
      fence = { ch: open[1]![0]!, len: open[1]!.length };
      prevBlank = false;
      inCode = false;
      continue;
    }
    if (text.trim() === '') {
      // A whitespace-only line is trailing whitespace too, except inside indented code.
      if (!inCode && text.length > 0 && wanted(line.from, line.to)) lineDiagnostics(text, line.from, null, null, false, out);
      span = null;
      prevBlank = true;
      continue;
    }
    const indented = /^(?: {4}|\t)/.test(text);
    if (!indented || (!inCode && !prevBlank)) {
      const opens = htmlStart(text, prevBlank);
      if (opens) {
        prevBlank = false;
        inCode = false;
        html = opens.until && opens.until.test(text) ? null : opens;
        span = null;
        continue;
      }
    }
    if (indented && !inList && (prevBlank || inCode)) {
      inCode = true;
      prevBlank = false;
      span = null;
      continue;
    }
    inCode = false;
    if (ANY_ITEM.test(text)) inList = true;
    else if (!indented && prevBlank) inList = false;
    prevBlank = false;
    span = scanSpans(text.replace(/[ \t]+$/, ''), span);
    if (wanted(line.from, line.to)) lineDiagnostics(text, line.from, lineText(n + 1), lineText(n + 2), span !== null, out);
  }
  return out;
}

export const hygieneSource: DiagnosticSource = {
  id: 'hygiene',
  kind: 'hygiene',
  run: (doc, changed) => checkHygiene(doc, changed),
};

/** Put the built-in sources to work (the editor's own hygiene rules and the checks that run in Rust); the returned function takes them away again. */
export function registerBuiltinSources(): () => void {
  const offs = [registerDiagnosticSource(hygieneSource), registerNativeSources()];
  return () => offs.forEach((off) => off());
}
