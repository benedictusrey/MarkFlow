// The ribbon's one tooltip: a name and its shortcut, shown after the pointer has rested on a button for half a
// second. Keyboard focus never shows it (the name is on the button itself).

/** How long the pointer rests on a button before its tooltip appears. */
export const TOOLTIP_DELAY_MS = 500;

export const tooltip = $state({ shown: false, title: '', keys: '', x: 0, y: 0 });

interface Params {
  title: string;
  keys?: string;
}

/** Svelte action: `use:tip={{ title, keys }}`. */
export function tip(node: HTMLElement, initial: Params) {
  let params = initial;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const hide = () => {
    clearTimeout(timer);
    timer = undefined;
    if (tooltip.shown && tooltip.title === params.title) tooltip.shown = false;
  };
  const enter = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      const r = node.getBoundingClientRect();
      tooltip.title = params.title;
      tooltip.keys = params.keys ?? '';
      tooltip.x = r.left + r.width / 2;
      tooltip.y = r.bottom + 6;
      tooltip.shown = true;
    }, TOOLTIP_DELAY_MS);
  };
  node.addEventListener('pointerenter', enter);
  node.addEventListener('pointerleave', hide);
  node.addEventListener('pointerdown', hide);
  node.addEventListener('keydown', hide);
  return {
    update(next: Params) {
      params = next;
    },
    destroy() {
      hide();
      node.removeEventListener('pointerenter', enter);
      node.removeEventListener('pointerleave', hide);
      node.removeEventListener('pointerdown', hide);
      node.removeEventListener('keydown', hide);
    },
  };
}
