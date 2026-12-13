// F1: WebView2's own context menu offers Refresh (which drops every open document) and Print (which prints the app
// window). It is kept only where it does editing work, in text fields and the editor (Cut, Copy, Paste); everywhere
// else the page's own menus (the Explorer's) or nothing at all answer a right click.

/** True for a place where the browser menu is the editing menu: a text box, a text area or editable content. */
function editable(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image'].includes(target.type);
  return target.closest('[contenteditable]:not([contenteditable="false"])') !== null;
}

/** Stop the browser's context menu outside editable places; returns a function that undoes it. */
export function blockBrowserMenu(target: Window): () => void {
  const onMenu = (e: MouseEvent) => {
    if (!editable(e.target)) e.preventDefault();
  };
  target.addEventListener('contextmenu', onMenu);
  return () => target.removeEventListener('contextmenu', onMenu);
}
