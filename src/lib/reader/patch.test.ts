import { describe, expect, it } from 'vitest';
import { contentKey, patchPreview } from './patch';

function box(html: string): HTMLElement {
  const el = document.createElement('div');
  el.innerHTML = html;
  document.body.append(el);
  return el;
}

const frag = (html: string): DocumentFragment => {
  const t = document.createElement('template');
  t.innerHTML = html;
  return t.content;
};

describe('patchPreview', () => {
  it('puts prepared nodes into a fresh page as they are, without parsing the HTML a second time', () => {
    const el = box('');
    const f = frag('<h2>Title</h2><p>body</p>');
    const h2 = f.firstElementChild;
    patchPreview(el, f);
    expect(el.firstElementChild).toBe(h2);
    expect(el.innerHTML).toBe('<h2>Title</h2><p>body</p>');
  });

  it('morphs from prepared nodes as it does from HTML, keeping what did not change', () => {
    const el = box('<p id="a">one</p><p>two</p>');
    const first = el.firstElementChild;
    patchPreview(el, frag('<p id="a">one</p><p>three</p>'));
    expect(el.firstElementChild).toBe(first);
    expect(el.lastElementChild!.textContent).toBe('three');
  });

  it('keeps an expanded <details> open when the HTML is patched', () => {
    const el = box('<details><summary>More</summary><p>a</p></details><p>tail</p>');
    const details = el.querySelector('details')!;
    details.open = true;
    patchPreview(el, '<details><summary>More</summary><p>a</p></details><p>tail changed</p>');
    expect(el.querySelector('details')).toBe(details);
    expect(details.open).toBe(true);
    expect(el.lastElementChild!.textContent).toBe('tail changed');
  });

  it('keeps a collapsed <details> closed even though the new HTML says open', () => {
    const el = box('<details open><summary>More</summary>a</details>');
    const details = el.querySelector('details')!;
    details.open = false;
    patchPreview(el, '<details open><summary>More</summary>b</details>');
    expect(details.open).toBe(false);
    expect(details.textContent).toContain('b');
  });

  it('reuses unchanged nodes and updates only what changed', () => {
    const el = box('<p id="a">one</p><p>two</p>');
    const first = el.firstElementChild;
    patchPreview(el, '<p id="a">one</p><p>three</p>');
    expect(el.firstElementChild).toBe(first);
    expect(el.lastElementChild!.textContent).toBe('three');
  });

  it('leaves an already rendered node alone when its source did not change, but follows its source position', () => {
    const el = box('<span data-math-style="inline" data-sourcepos="1:1-1:5">x^2</span>');
    const span = el.querySelector('span')!;
    span.dataset.mfKey = contentKey(span)!;
    span.innerHTML = '<span class="katex">rendered</span>';
    // contentKey reads the source text, so recompute it from the pristine form.
    const pristine = document.createElement('span');
    pristine.dataset.mathStyle = 'inline';
    pristine.textContent = 'x^2';
    span.dataset.mfKey = contentKey(pristine)!;
    patchPreview(el, '<span data-math-style="inline" data-sourcepos="4:1-4:5">x^2</span>');
    expect(span.querySelector('.katex')).not.toBeNull();
    expect(span.getAttribute('data-sourcepos')).toBe('4:1-4:5');
  });

  it('re-morphs a rendered node when its source changed', () => {
    const el = box('<span data-math-style="inline">x^2</span>');
    const span = el.querySelector('span')!;
    const pristine = span.cloneNode(true) as HTMLElement;
    span.dataset.mfKey = contentKey(pristine)!;
    span.innerHTML = '<span class="katex">rendered</span>';
    patchPreview(el, '<span data-math-style="inline">x^3</span>');
    expect(el.querySelector('.katex')).toBeNull();
    expect(el.textContent).toBe('x^3');
  });
});

describe('contentKey', () => {
  it('keys math spans and code blocks by their content and ignores other nodes', () => {
    const mk = (html: string) => {
      const d = document.createElement('div');
      d.innerHTML = html;
      return d.firstElementChild!;
    };
    expect(contentKey(mk('<p>x</p>'))).toBeNull();
    const a = contentKey(mk('<span data-math-style="inline">a</span>'));
    expect(a).not.toBeNull();
    expect(contentKey(mk('<span data-math-style="inline">a</span>'))).toBe(a);
    expect(contentKey(mk('<span data-math-style="display">a</span>'))).not.toBe(a);
    const c = contentKey(mk('<pre><code class="language-js">let a</code></pre>'));
    expect(c).not.toBeNull();
    expect(contentKey(mk('<pre><code class="language-ts">let a</code></pre>'))).not.toBe(c);
    expect(contentKey(mk('<pre><code class="language-js">let b</code></pre>'))).not.toBe(c);
  });
});
