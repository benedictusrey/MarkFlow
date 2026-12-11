// The Markdown guide's examples. Titles and hints are i18n keys (`guide.<id>.title`, `guide.<id>.hint`); the
// example is Markdown itself and stays as it is. Loaded only when the guide opens.
export interface GuideEntry {
  id: string;
  example: string;
}

export const GUIDE: readonly GuideEntry[] = [
  { id: 'heading', example: '# Heading 1\n\n## Heading 2\n\n### Heading 3' },
  { id: 'bold', example: '**bold text**' },
  { id: 'italic', example: '*italic text*' },
  { id: 'strike', example: '~~struck text~~' },
  { id: 'code', example: '`inline code`' },
  { id: 'bullets', example: '- first\n- second\n- third' },
  { id: 'numbers', example: '1. first\n2. second\n3. third' },
  { id: 'tasks', example: '- [ ] to do\n- [x] done' },
  { id: 'quote', example: '> A quoted line' },
  { id: 'link', example: '[link text](https://example.com)' },
  { id: 'image', example: '![alt text](path/to/image.png)' },
  { id: 'codeBlock', example: '```js\nconsole.log("hello");\n```' },
  { id: 'table', example: '| Name | Role |\n| ---- | ---- |\n| Ada  | Dev  |' },
  { id: 'rule', example: '---' },
  { id: 'footnote', example: 'A claim.[^1]\n\n[^1]: The source.' },
  { id: 'alert', example: '> [!NOTE]\n> Useful information.' },
  { id: 'details', example: '<details>\n<summary>Summary</summary>\n\nHidden text.\n\n</details>' },
  { id: 'math', example: '$E = mc^2$\n\n$$\n\\int_0^1 x^2\\,dx\n$$' },
  { id: 'mermaid', example: '```mermaid\nflowchart LR\n  A --> B\n```' },
  { id: 'escape', example: '\\*not italic\\*' },
  { id: 'comment', example: '<!-- a note that is not shown -->' },
];
