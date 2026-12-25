// The YAML block at the top of a document, as a Markdown block of its own: to plain CommonMark `title: A` above `---`
// is a heading. The backend splits the same block off before it renders (`split_front_matter`).
import type { Input } from '@lezer/common';
import type { MarkdownConfig } from '@lezer/markdown';

const OPEN = /^---[ \t]*$/;
const CLOSE = /^(?:---|\.\.\.)[ \t]*$/m;
/** How far the closing line is looked for. */
const REACH = 20_000;

export const frontMatter: MarkdownConfig = {
  defineNodes: [{ name: 'FrontMatter', block: true }],
  parseBlock: [
    {
      name: 'FrontMatter',
      before: 'HorizontalRule',
      parse(cx, line) {
        if (cx.lineStart !== 0 || !OPEN.test(line.text)) return false;
        const from = line.text.length + 1;
        // The parser reads line by line and cannot go back, so the end is looked for in its input first.
        const input = (cx as unknown as { input: Input }).input;
        const close = CLOSE.exec(input.read(from, Math.min(input.length, from + REACH)));
        if (!close) return false;
        const end = from + close.index;
        while (cx.lineStart < end && cx.nextLine());
        const to = cx.lineStart + line.text.length;
        cx.nextLine();
        cx.addElement(cx.elt('FrontMatter', 0, to));
        return true;
      },
    },
  ],
};
