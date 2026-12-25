import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { caretGlide, GLIDE_MS } from './caretGlide';
import { EditorView } from '@codemirror/view';

type Frames = Array<{ transform: string }>;
let calls: Array<{ frames: Frames; duration: number }> = [];
let view: EditorView;
let now = 0;
let layer: HTMLElement;
let caret: HTMLElement;

const place = async (left: number, top: number) => {
  caret.style.left = `${left}px`;
  caret.style.top = `${top}px`;
  // Mutation observers report in a microtask.
  await Promise.resolve();
  await Promise.resolve();
};

beforeEach(async () => {
  calls = [];
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  Element.prototype.animate = function (frames: unknown, opts: unknown) {
    calls.push({ frames: frames as Frames, duration: (opts as { duration: number }).duration });
    return { cancel() {} } as Animation;
  } as typeof Element.prototype.animate;
  view = new EditorView({ parent: document.body, extensions: [caretGlide()] });
  layer = document.createElement('div');
  layer.className = 'cm-cursorLayer';
  caret = document.createElement('div');
  caret.className = 'cm-cursor cm-cursor-primary';
  caret.style.height = '20px';
  layer.append(caret);
  view.scrollDOM.append(layer);
  await place(100, 40);
  calls = [];
});
afterEach(() => {
  view.destroy();
  vi.restoreAllMocks();
  delete (Element.prototype as Partial<Element>).animate;
});

describe('caretGlide', () => {
  it('slides from where the caret was to where it is, with transform only', async () => {
    await place(110, 40);
    expect(calls).toEqual([{ frames: [{ transform: 'translate(-10px, 0px)' }, { transform: 'none' }], duration: GLIDE_MS }]);
  });

  it('a key during a glide starts from where the caret is on screen, so fast typing never jumps back', async () => {
    await place(110, 40);
    now += GLIDE_MS / 2;
    await place(120, 40);
    // Half way through the first glide an eighth of its 10 px is left.
    expect(calls[1]!.frames[0]!.transform).toBe('translate(-11.25px, 0px)');
  });

  it('a jump further than the next line or two is made at once', async () => {
    await place(100, 400);
    expect(calls).toEqual([]);
  });

  it('is still under reduced motion', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    await place(110, 40);
    expect(calls).toEqual([]);
    vi.unstubAllGlobals();
  });
});
