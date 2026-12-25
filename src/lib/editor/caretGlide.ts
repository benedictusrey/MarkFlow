// The caret glides to its next place instead of jumping there, as it does in Word. CodeMirror still puts the caret
// where it belongs at once (`left` and `top`); this only plays a short transform from the old place to the new one,
// which the compositor runs without laying anything out.
import type { Extension } from '@codemirror/state';
import { ViewPlugin, type EditorView } from '@codemirror/view';

export const GLIDE_MS = 80;
/** Further than this many line heights up or down is a jump, not a step. */
const MAX_LINES = 2.5;

export const caretGlide = (): Extension =>
  ViewPlugin.fromClass(
    class {
      observer: MutationObserver;
      at: { x: number; y: number } | null = null;
      /** The glide under way: how far it started from the caret's place, and when. */
      from = { x: 0, y: 0, t: -Infinity };

      constructor(view: EditorView) {
        // Only the layer the carets are drawn in (drawSelection made it): watching the text too would cost every keystroke.
        const layer = view.scrollDOM.querySelector('.cm-cursorLayer') ?? view.scrollDOM;
        this.observer = new MutationObserver(() => this.moved(layer));
        this.observer.observe(layer, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
      }

      moved(layer: Element) {
        const caret = layer.querySelector<HTMLElement>('.cm-cursor-primary');
        if (!caret) {
          this.at = null;
          return;
        }
        const x = parseFloat(caret.style.left);
        const y = parseFloat(caret.style.top);
        const last = this.at;
        if (last && last.x === x && last.y === y) return;
        this.at = { x, y };
        if (!last || !caret.animate || Math.abs(y - last.y) > parseFloat(caret.style.height) * MAX_LINES) return;
        if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
        // What is left of the last glide (its easing is 1 - (1 - t)³), so a key pressed during it carries on from there.
        const now = performance.now();
        const left = Math.max(0, 1 - (now - this.from.t) / GLIDE_MS) ** 3;
        this.from = { x: last.x - x + this.from.x * left, y: last.y - y + this.from.y * left, t: now };
        caret.animate([{ transform: `translate(${this.from.x}px, ${this.from.y}px)` }, { transform: 'none' }], { duration: GLIDE_MS, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' });
      }

      destroy() {
        this.observer.disconnect();
      }
    },
  );
