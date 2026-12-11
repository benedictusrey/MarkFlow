// Imported only when a document has math. The stylesheet (and its fonts) comes with it.
import katex from 'katex';
import 'katex/dist/katex.min.css';

/** Trusted-free, never throws: a bad formula renders as its source in red. */
export function renderMath(src: string, display: boolean): string {
  return katex.renderToString(src, { displayMode: display, throwOnError: false, trust: false, strict: 'ignore' });
}
